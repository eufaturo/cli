import { EufaturoError } from "../core/errors.js";
import { apiUrl } from "../core/settings.js";

const TIMEOUT_MS = 30_000;

export async function request(input: Request): Promise<Response> {
  let response: Response;

  try {
    response = await fetch(input, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new EufaturoError(`Could not reach Eufaturo at \`${apiUrl()}\`.`, {
      code: "connection_failed",
      cause: error,
    });
  }

  if (response.status >= 300 && response.status < 400) {
    throw unreadable(response.status);
  }

  return response;
}

export async function jsonFrom(response: Response): Promise<unknown> {
  const body = await response.text();

  if (body.trim() === "") {
    return undefined;
  }

  try {
    return JSON.parse(body);
  } catch {
    if (!response.ok) {
      return undefined;
    }

    throw unreadable(response.status);
  }
}

export const unreadable = (status: number): EufaturoError =>
  new EufaturoError(
    `Eufaturo sent an answer the CLI could not read (HTTP ${status}).`,
    { code: "unreadable_response" },
  );
