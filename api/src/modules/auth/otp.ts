import type { Redis } from "ioredis";
import { AppError } from "../../lib/errors.js";
import { hmac, randomDigits } from "../../lib/crypto.js";
import { countHit } from "../../lib/rate-limit.js";

export const OTP_TTL_SECONDS = 5 * 60;
export const OTP_MAX_ATTEMPTS = 5;
const WINDOW_SECONDS = 15 * 60;
const MAX_REQUESTS_PER_PHONE = 3;
const MAX_REQUESTS_PER_IP = 10;
const MAX_VERIFIES_PER_IP = 30;

// Deletes the stored hash only if it matches, so a code can be used once even under concurrency.
const CONSUME_IF_MATCH = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  redis.call("DEL", KEYS[1], KEYS[2])
  return 1
end
return 0`;

function tooMany(message: string): AppError {
  return new AppError(429, "rate_limited", message);
}

/**
 * One-time sign-in codes, held in Redis.
 * Only a keyed hash of each code is stored, under a key derived from a keyed hash of the phone
 * number, so Redis never holds a code or a phone number in clear.
 */
export class OtpService {
  constructor(
    private readonly redis: Redis,
    private readonly secret: string,
  ) {}

  /**
   * A stable, keyed reference to a phone number. Safe to store (Redis keys, audit log):
   * without OTP_SECRET it cannot be turned back into the number.
   */
  phoneRef(phone: string): string {
    return hmac(this.secret, `phone:${phone}`);
  }

  private phoneKey(phone: string): string {
    return this.phoneRef(phone);
  }

  private codeHash(phone: string, code: string): string {
    return hmac(this.secret, `code:${phone}:${code}`);
  }

  private hit(key: string, windowSeconds: number): Promise<number> {
    return countHit(this.redis, key, windowSeconds);
  }

  /** Creates a code for a phone number and returns it, for sending by SMS only. */
  async issue(phone: string, ip: string): Promise<string> {
    const id = this.phoneKey(phone);
    if ((await this.hit(`otp:req:ip:${ip}`, WINDOW_SECONDS)) > MAX_REQUESTS_PER_IP) {
      throw tooMany("Too many codes requested. Try again in 15 minutes.");
    }
    if ((await this.hit(`otp:req:phone:${id}`, WINDOW_SECONDS)) > MAX_REQUESTS_PER_PHONE) {
      throw tooMany("Too many codes requested for this number. Try again in 15 minutes.");
    }

    const code = randomDigits(6);
    await this.redis
      .multi()
      .set(`otp:code:${id}`, this.codeHash(phone, code), "EX", OTP_TTL_SECONDS)
      .del(`otp:attempts:${id}`)
      .exec();
    return code;
  }

  /**
   * Checks a code. True once per issued code. After OTP_MAX_ATTEMPTS wrong tries
   * the code is destroyed and a new one must be requested.
   */
  async verify(phone: string, code: string, ip: string): Promise<boolean> {
    if ((await this.hit(`otp:verify:ip:${ip}`, WINDOW_SECONDS)) > MAX_VERIFIES_PER_IP) {
      throw tooMany("Too many attempts. Try again in 15 minutes.");
    }

    const id = this.phoneKey(phone);
    const codeKey = `otp:code:${id}`;
    const attemptsKey = `otp:attempts:${id}`;

    const attempts = await this.hit(attemptsKey, OTP_TTL_SECONDS);
    if (attempts > OTP_MAX_ATTEMPTS) {
      await this.redis.del(codeKey);
      throw tooMany("Too many wrong codes. Request a new code.");
    }

    const consumed = await this.redis.eval(
      CONSUME_IF_MATCH,
      2,
      codeKey,
      attemptsKey,
      this.codeHash(phone, code),
    );
    return consumed === 1;
  }
}
