import { EXIT_CODES } from "@laravel/baton/core";
import { type ErrorCode, EufaturoError } from "../core/errors.js";

type JsonApiError = {
  title?: unknown;
  detail?: unknown;
  source?: { pointer?: unknown };
};

const CODES: Record<number, ErrorCode> = {
  401: "auth_required",
  404: "resource_not_found",
  422: "validation_failed",
  429: "rate_limited",
};

const EXITS: Record<number, number> = {
  401: EXIT_CODES.authRequired,
  422: EXIT_CODES.validation,
};

export class ApiError extends EufaturoError {
  override name = "ApiError";

  constructor(
    readonly status: number,
    body: unknown,
  ) {
    const errors = errorsIn(body);
    const code = CODES[status];
    const fields = fieldsIn(errors);

    super(messageFor(status, errors), {
      exitCode: EXITS[status] ?? EXIT_CODES.failure,
      rejected: status === 422,
      ...(code === undefined ? {} : { code }),
      ...(fields === undefined ? {} : { fields }),
    });
  }
}

function errorsIn(body: unknown): JsonApiError[] {
  const errors = (body as { errors?: unknown } | null | undefined)?.errors;

  return Array.isArray(errors)
    ? errors.filter((error) => typeof error === "object" && error !== null)
    : [];
}

function textOf({ detail, title }: JsonApiError): string | undefined {
  return [detail, title].find(
    (text): text is string => typeof text === "string" && text !== "",
  );
}

function messageFor(status: number, errors: JsonApiError[]): string {
  if (status === 429) {
    return "Too many requests in the last minute. Wait a moment and try again.";
  }

  const message = errors[0] === undefined ? undefined : textOf(errors[0]);

  return message ?? `Eufaturo answered with HTTP ${status}.`;
}

function fieldsIn(
  errors: JsonApiError[],
): Record<string, string[]> | undefined {
  const fields: Record<string, string[]> = {};

  for (const error of errors) {
    const pointer = error.source?.pointer;
    const message = textOf(error);

    if (typeof pointer !== "string" || message === undefined) {
      continue;
    }

    const field = pointer.replace(/^\//, "").replaceAll("/", ".");

    if (field !== "") {
      fields[field] = [...(fields[field] ?? []), message];
    }
  }

  return Object.keys(fields).length > 0 ? fields : undefined;
}
