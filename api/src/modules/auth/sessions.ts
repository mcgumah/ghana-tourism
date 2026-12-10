import type { Session, User } from "../../generated/prisma/client.js";
import { randomToken, sha256 } from "../../lib/crypto.js";
import type { Db } from "../../lib/prisma.js";

export const SESSION_COOKIE = "gt_session";

/** Record lastSeenAt at most this often, to avoid a write on every request. */
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

export interface ResolvedSession {
  session: Session;
  user: User;
}

/**
 * Server-side sessions. The browser holds a random token in an HTTP-only cookie;
 * the database holds only its SHA-256 hash, so a database leak exposes no usable tokens.
 * A session lasts SESSION_TTL_DAYS from sign-in, matching the cookie's lifetime.
 */
export class SessionService {
  constructor(
    private readonly db: Db,
    private readonly ttlDays: number,
  ) {}

  get ttlSeconds(): number {
    return this.ttlDays * 24 * 60 * 60;
  }

  private expiryFrom(now: Date): Date {
    return new Date(now.getTime() + this.ttlSeconds * 1000);
  }

  /** Creates a session and returns the token for the cookie. The token is not stored. */
  async create(userId: string, options: { mfaVerified?: boolean } = {}): Promise<string> {
    const token = randomToken();
    await this.db.session.create({
      data: {
        userId,
        tokenHash: sha256(token),
        mfaVerified: options.mfaVerified ?? false,
        expiresAt: this.expiryFrom(new Date()),
      },
    });
    return token;
  }

  /** Finds the live session for a token. Expired sessions are deleted. */
  async resolve(token: string): Promise<ResolvedSession | null> {
    const found = await this.db.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: true },
    });
    if (!found) return null;

    const now = new Date();
    if (found.expiresAt <= now) {
      await this.db.session.deleteMany({ where: { id: found.id } });
      return null;
    }

    const { user, ...session } = found;
    if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      const touched = await this.db.session.update({
        where: { id: session.id },
        data: { lastSeenAt: now },
      });
      return { session: touched, user };
    }
    return { session, user };
  }

  async markMfaVerified(sessionId: string): Promise<void> {
    await this.db.session.update({ where: { id: sessionId }, data: { mfaVerified: true } });
  }

  async revoke(sessionId: string): Promise<void> {
    await this.db.session.deleteMany({ where: { id: sessionId } });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.db.session.deleteMany({ where: { userId } });
  }
}
