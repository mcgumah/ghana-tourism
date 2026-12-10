import type { FastifyInstance } from "fastify";

/** A dependency check: resolves when the dependency is reachable, rejects otherwise. */
export type HealthCheck = () => Promise<unknown>;

export interface HealthOptions {
  checks: Record<string, HealthCheck>;
  version: string;
  timeoutMs?: number;
}

type CheckResult = "ok" | "error";

function withTimeout(check: HealthCheck, timeoutMs: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out")), timeoutMs);
    check().then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export async function healthRoutes(app: FastifyInstance, options: HealthOptions): Promise<void> {
  const timeoutMs = options.timeoutMs ?? 2000;

  // Liveness: the process is up. Used by Docker and load balancers.
  app.get("/health/live", { config: { access: "public" } }, async () => ({ status: "ok" }));

  // Readiness: the process can reach every dependency it needs.
  app.get("/health", { config: { access: "public" } }, async (request, reply) => {
    const names = Object.keys(options.checks);
    const outcomes = await Promise.allSettled(
      names.map((name) => withTimeout(options.checks[name]!, timeoutMs)),
    );

    const checks: Record<string, CheckResult> = {};
    outcomes.forEach((outcome, index) => {
      const name = names[index]!;
      checks[name] = outcome.status === "fulfilled" ? "ok" : "error";
      if (outcome.status === "rejected") {
        request.log.warn({ check: name, err: outcome.reason }, "Health check failed");
      }
    });

    const healthy = Object.values(checks).every((result) => result === "ok");
    return reply.status(healthy ? 200 : 503).send({
      status: healthy ? "ok" : "degraded",
      version: options.version,
      uptimeSeconds: Math.round(process.uptime()),
      checks,
    });
  });
}
