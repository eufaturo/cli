import { hostname } from "node:os";
import { z } from "zod";
import type { Account } from "../core/config-store.js";
import { EufaturoError } from "../core/errors.js";
import { apiUrl, isSafeUrl } from "../core/settings.js";
import { ApiError } from "./errors.js";
import { jsonFrom, request, unreadable } from "./http.js";

const safeUrl = z.string().refine(isSafeUrl);

const DeviceCodeSchema = z.object({
  device_code: z.string().min(1),
  user_code: z.string().min(1),
  verification_uri: safeUrl,
  verification_uri_complete: safeUrl,
  expires_in: z.number().positive(),
  interval: z.number().positive().default(5),
});

const GrantedKeySchema = z.object({
  api_key: z.string().min(1),
  expires_at: z.string().nullable(),
  company: z.object({ id: z.string().min(1), name: z.string() }),
  environment: z.enum(["live", "test"]),
});

const PendingSchema = z.object({
  error: z.enum([
    "authorization_pending",
    "slow_down",
    "access_denied",
    "expired_token",
  ]),
});

export type DeviceCode = z.infer<typeof DeviceCodeSchema>;

const SLOW_DOWN_SECONDS = 5;

const wait = (seconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, seconds * 1000));

export async function startSignIn(): Promise<DeviceCode> {
  const response = await post("/cli/device-codes", {
    client_name: hostname(),
  });
  const body = await jsonFrom(response);

  if (response.status === 404) {
    throw new EufaturoError(
      `Browser sign-in is not available at \`${apiUrl()}\`.`,
      { code: "sign_in_unavailable" },
    );
  }

  if (!response.ok) {
    throw new ApiError(response.status, body);
  }

  return read(DeviceCodeSchema, body, response.status);
}

export async function waitForApproval(
  code: DeviceCode,
  clock: { now: () => number; wait: typeof wait } = { now: Date.now, wait },
): Promise<Account> {
  const deadline = clock.now() + code.expires_in * 1000;
  let interval = code.interval;

  while (clock.now() + interval * 1000 < deadline) {
    await clock.wait(interval);

    const answer = await poll(code.device_code);

    if (typeof answer !== "string") {
      return answer;
    }

    if (answer === "access_denied") {
      throw new EufaturoError("The sign-in was refused in the browser.", {
        code: "sign_in_denied",
      });
    }

    if (answer === "expired_token") {
      break;
    }

    if (answer === "slow_down") {
      interval += SLOW_DOWN_SECONDS;
    }
  }

  throw new EufaturoError(
    "The sign-in code expired before it was approved. Run `eufaturo auth` again.",
    { code: "sign_in_expired" },
  );
}

export async function revokeKey(apiKey: string): Promise<boolean> {
  try {
    const response = await request(
      new Request(`${apiUrl()}/cli/api-key`, {
        method: "DELETE",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
      }),
    );

    return response.ok || response.status === 401;
  } catch {
    return false;
  }
}

async function poll(
  deviceCode: string,
): Promise<Account | z.infer<typeof PendingSchema>["error"]> {
  let response: Response;

  try {
    response = await post("/cli/device-codes/token", {
      device_code: deviceCode,
    });
  } catch (error) {
    if (error instanceof EufaturoError && error.code === "connection_failed") {
      return "authorization_pending";
    }

    throw error;
  }

  if (response.status === 429) {
    return "slow_down";
  }

  if (response.status >= 500) {
    return "authorization_pending";
  }

  const body = await jsonFrom(response);

  if (response.ok) {
    return read(GrantedKeySchema, body, response.status);
  }

  const pending = PendingSchema.safeParse(body);

  if (pending.success) {
    return pending.data.error;
  }

  throw new ApiError(response.status, body);
}

function post(path: string, body: Record<string, string>): Promise<Response> {
  return request(
    new Request(`${apiUrl()}${path}`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }),
  );
}

function read<T>(schema: z.ZodType<T>, body: unknown, status: number): T {
  const result = schema.safeParse(body);

  if (!result.success) {
    throw unreadable(status);
  }

  return result.data;
}
