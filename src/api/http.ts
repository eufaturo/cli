import { setTimeout as sleep } from "node:timers/promises";
import { EufaturoError } from "../core/errors.js";
import { apiUrl } from "../core/settings.js";

const TIMEOUT_MS = 30_000;

/** How long to wait before each new try of a change that got no answer. */
const RETRY_AFTER_MS = [500, 1_500];

/** How long to wait for an earlier try that Eufaturo is still working on. */
const STILL_RUNNING_MS = 30_000;

/** How often to wait out the limit on requests a minute, and the longest it is worth waiting. */
const LIMIT_WAITS = 2;
const LONGEST_LIMIT_WAIT_S = 60;

export const IDEMPOTENCY_HEADER = "Idempotency-Key";

/**
 * A change whose connection broke may have gone through. It is sent again with the same key, which
 * Eufaturo answers with the first result instead of making the change twice.
 */
export async function request(input: Request): Promise<Response> {
  const repeatable = input.headers.has(IDEMPOTENCY_HEADER);
  let failures = 0;
  let waitUntil = 0;
  let limitWaits = 0;

  for (;;) {
    let response: Response;

    try {
      response = await send(input.clone());

      if (repeatable && LOST_BY_GATEWAY.has(response.status)) {
        throw new GatewayError(`HTTP ${response.status}`);
      }
    } catch (error) {
      if (failures === 0 && !(repeatable && mayHaveArrived(error))) {
        throw new EufaturoError(
          isUntrusted(error)
            ? `Could not trust the certificate of \`${apiUrl()}\`. If this computer trusts it, set \`NODE_USE_SYSTEM_CA=1\` so the CLI does too.`
            : `Could not reach Eufaturo at \`${apiUrl()}\`.`,
          {
            code: "connection_failed",
            cause: error,
          },
        );
      }

      const wait = RETRY_AFTER_MS[failures];

      if (wait === undefined) {
        throw outcomeUnknown(error);
      }

      failures += 1;
      await sleep(wait);

      continue;
    }

    // Turned away before anything was done, so any request can be sent again.
    const limited = limitWaitOf(response);

    if (limited !== null && limitWaits < LIMIT_WAITS) {
      limitWaits += 1;
      await sleep(limited * 1_000);

      continue;
    }

    // Too many requests says nothing about the try before it.
    if (failures > 0 && response.status === 429) {
      throw outcomeUnknown();
    }

    if (failures > 0 && isStillRunning(response)) {
      waitUntil ||= Date.now() + STILL_RUNNING_MS;

      if (Date.now() >= waitUntil) {
        throw outcomeUnknown();
      }

      await sleep(1_000);

      continue;
    }

    if (response.status >= 300 && response.status < 400) {
      throw unreadable(response.status);
    }

    return response;
  }
}

/** Reads the whole answer, so that one cut short counts as no answer. */
async function send(input: Request): Promise<Response> {
  const response = await fetch(input, {
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await response.arrayBuffer();

  return new Response(body.byteLength === 0 ? null : body, {
    status: response.status,
    headers: response.headers,
  });
}

/** The server in front gave up waiting, whatever became of the request behind it. */
const LOST_BY_GATEWAY = new Set([502, 504]);

class GatewayError extends Error {}

/** A certificate from an issuer Node does not know, as a server of one's own often has. */
const UNTRUSTED_CERTIFICATE = new Set([
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
]);

const BROKEN_CONNECTION = new Set([
  "ECONNRESET",
  "EPIPE",
  "ETIMEDOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_SOCKET",
]);

const causeOf = (error: unknown): string =>
  ((error as Error).cause as { code?: string } | undefined)?.code ?? "";

const isUntrusted = (error: unknown): boolean =>
  UNTRUSTED_CERTIFICATE.has(causeOf(error));

function mayHaveArrived(error: unknown): boolean {
  return (
    error instanceof GatewayError ||
    (error as Error).name === "TimeoutError" ||
    BROKEN_CONNECTION.has(causeOf(error))
  );
}

function limitWaitOf(response: Response): number | null {
  const seconds = Number(response.headers.get("Retry-After") ?? Number.NaN);

  return response.status === 429 &&
    seconds >= 0 &&
    seconds <= LONGEST_LIMIT_WAIT_S
    ? seconds
    : null;
}

const isStillRunning = (response: Response): boolean =>
  response.status === 409 && response.headers.has("Retry-After");

const outcomeUnknown = (cause?: unknown): EufaturoError =>
  new EufaturoError(
    "Eufaturo stopped answering, so this may or may not have gone through. Check before you try again.",
    { code: "outcome_unknown", cause },
  );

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
