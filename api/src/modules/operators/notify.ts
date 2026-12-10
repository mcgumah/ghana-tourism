import type { FastifyBaseLogger } from "fastify";
import type { OperatorDecision } from "../../generated/prisma/client.js";
import type { Db } from "../../lib/prisma.js";
import { SmsDeliveryError, type SmsSender } from "../../lib/sms.js";

const MESSAGES: Record<OperatorDecision, string> = {
  approve: "your business is verified. You can now publish listings.",
  reject: "your operator application was not approved.",
  request_info: "we need more information about your operator application.",
  suspend: "your operator account is suspended. Your listings are hidden.",
  reinstate: "your operator account is active again.",
};

/** The text sent after a decision. The reason is not included: staff read it after signing in. */
export function decisionMessage(appName: string, decision: OperatorDecision): string {
  return `${appName}: ${MESSAGES[decision]} Sign in to see the details.`;
}

/**
 * Texts every staff member of the operator. A failed text never undoes the decision; it is
 * logged by status only, and the decision is still on the operator's dashboard.
 */
export async function notifyStaff(
  deps: { db: Db; sms: SmsSender; appName: string; log: FastifyBaseLogger },
  operatorId: string,
  decision: OperatorDecision,
): Promise<void> {
  const staff = await deps.db.user.findMany({
    where: { operatorId, phone: { not: null } },
    select: { id: true, phone: true },
  });
  const message = decisionMessage(deps.appName, decision);
  for (const member of staff) {
    try {
      await deps.sms.send(member.phone!, message);
    } catch (error) {
      const status = error instanceof SmsDeliveryError ? error.status : null;
      deps.log.warn({ userId: member.id, status }, "Decision text not sent");
    }
  }
}
