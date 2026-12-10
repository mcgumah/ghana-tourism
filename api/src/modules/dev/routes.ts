import type { FastifyInstance } from "fastify";
import { AppError } from "../../lib/errors.js";
import type { FakeSmsSender } from "../../lib/sms.js";

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/**
 * Development outbox: shows the texts the fake SMS sender would have sent, so you can sign in
 * locally without a real SMS. Registered only when NODE_ENV=development with the fake sender,
 * and answers only requests from this machine. Codes are held in memory and never logged.
 */
export async function devRoutes(app: FastifyInstance, sms: FakeSmsSender): Promise<void> {
  app.get("/dev/outbox", { config: { access: "public" } }, async (request) => {
    // The socket address, not request.ip: X-Forwarded-For can be forged.
    if (!LOOPBACK.has(request.socket.remoteAddress ?? "")) {
      throw new AppError(404, "not_found", "Not found.");
    }
    return { messages: sms.messages() };
  });
}
