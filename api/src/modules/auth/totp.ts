import { generateSecret, generateURI, verify } from "otplib";
import type { Role } from "../../generated/prisma/client.js";

/** Roles that must pass an authenticator-app check before using a session. */
export const MFA_ROLES: readonly Role[] = ["admin", "agency_editor"];

export function roleRequiresMfa(role: Role): boolean {
  return MFA_ROLES.includes(role);
}

export function newTotpSecret(): string {
  return generateSecret();
}

export function totpUri(secret: string, issuer: string, label: string): string {
  return generateURI({ issuer, label, secret });
}

/**
 * Checks an authenticator code, allowing one 30-second step of clock drift either way.
 * Returns the matched time step, or null. Codes at or before lastTimeStep are refused,
 * so each code works only once.
 */
export async function checkTotp(
  secret: string,
  code: string,
  lastTimeStep: number | null,
): Promise<number | null> {
  const result = await verify({
    secret,
    token: code,
    epochTolerance: 30,
    ...(lastTimeStep === null ? {} : { afterTimeStep: lastTimeStep }),
  });
  return result.valid && "timeStep" in result ? result.timeStep : null;
}
