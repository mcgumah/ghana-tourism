import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decrypt,
  encrypt,
  hmac,
  randomDigits,
  randomToken,
  safeEqual,
  sha256,
} from "../src/lib/crypto.js";

const key = randomBytes(32).toString("base64");

describe("encrypt / decrypt", () => {
  it("round-trips a value", () => {
    expect(decrypt(key, encrypt(key, "JBSWY3DPEHPK3PXP"))).toBe("JBSWY3DPEHPK3PXP");
  });

  it("produces a different ciphertext each time", () => {
    expect(encrypt(key, "same")).not.toBe(encrypt(key, "same"));
  });

  it("does not contain the plaintext", () => {
    expect(encrypt(key, "JBSWY3DPEHPK3PXP")).not.toContain("JBSWY3DPEHPK3PXP");
  });

  it("fails with the wrong key", () => {
    const other = randomBytes(32).toString("base64");
    expect(() => decrypt(other, encrypt(key, "secret"))).toThrow();
  });

  it("fails when the ciphertext is tampered with", () => {
    const parts = encrypt(key, "secret").split(".");
    const ciphertext = Buffer.from(parts[3]!, "base64url");
    ciphertext[0] = ciphertext[0]! ^ 1;
    parts[3] = ciphertext.toString("base64url");
    expect(() => decrypt(key, parts.join("."))).toThrow();
  });
});

describe("random values", () => {
  it("makes 6-digit codes, keeping leading zeros", () => {
    for (let i = 0; i < 200; i++) expect(randomDigits(6)).toMatch(/^\d{6}$/);
  });

  it("makes long, URL-safe, unique tokens", () => {
    const a = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(a);
  });
});

describe("hashing", () => {
  it("keys the HMAC, so the same code hashes differently under another key", () => {
    expect(hmac("key-one", "123456")).not.toBe(hmac("key-two", "123456"));
    expect(hmac("key-one", "123456")).toBe(hmac("key-one", "123456"));
  });

  it("hashes with SHA-256", () => {
    expect(sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("compares safely", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});
