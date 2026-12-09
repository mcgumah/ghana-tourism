import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";

/** An error we expect and can explain to the caller. */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: unknown;
  };
}

function body(
  request: FastifyRequest,
  code: string,
  message: string,
  details?: unknown,
): ErrorBody {
  return {
    error: {
      code,
      message,
      requestId: request.id,
      ...(details === undefined ? {} : { details }),
    },
  };
}

/**
 * Central error handler. Known errors keep their status and message.
 * Anything unexpected is logged in full and returned as a generic 500,
 * so internal details never reach the caller.
 */
export function errorHandler(
  error: FastifyError | AppError | ZodError | Error,
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  if (error instanceof AppError) {
    return reply
      .status(error.statusCode)
      .send(body(request, error.code, error.message, error.details));
  }

  if (error instanceof ZodError) {
    const issues = error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
    return reply
      .status(400)
      .send(body(request, "validation_failed", "The request is not valid.", issues));
  }

  const statusCode =
    "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;

  if (statusCode < 500) {
    const code =
      "code" in error && typeof error.code === "string" ? error.code.toLowerCase() : "bad_request";
    return reply.status(statusCode).send(body(request, code, error.message));
  }

  request.log.error({ err: error }, "Unhandled error");
  return reply
    .status(500)
    .send(body(request, "internal_error", "Something went wrong. Please try again."));
}

export function notFoundHandler(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  return reply
    .status(404)
    .send(body(request, "not_found", `Route ${request.method} ${request.url} not found.`));
}
