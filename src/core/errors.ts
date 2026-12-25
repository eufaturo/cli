import { CliError, EXIT_CODES } from "@laravel/baton/core";

export type ErrorCode =
  | "auth_required"
  | "sign_in_denied"
  | "sign_in_expired"
  | "sign_in_unavailable"
  | "company_not_found"
  | "resource_not_found"
  | "resource_ambiguous"
  | "invalid_input"
  | "invalid_host"
  | "download_not_ready"
  | "validation_failed"
  | "unreadable_response"
  | "connection_failed"
  | "outcome_unknown"
  | "rate_limited"
  | "update_unavailable"
  | "update_failed";

export class EufaturoError extends CliError<ErrorCode> {
  override name = "EufaturoError";
}

export const authRequired = (message: string): EufaturoError =>
  new EufaturoError(message, {
    code: "auth_required",
    exitCode: EXIT_CODES.authRequired,
  });
