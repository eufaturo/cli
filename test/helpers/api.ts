import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import type { Command } from "@oclif/core";
import type { Account } from "../../src/core/config-store.js";
import { COMMANDS } from "../../src/index.js";

export type Answer = {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** Hangs up without answering, once the request has arrived. */
  drop?: boolean;
};

export type Received = {
  route: string;
  query: Record<string, string>;
  body: unknown;
  authorization: string | undefined;
  idempotencyKey: string | undefined;
};

export type FakeApi = { url: string; received: Received[] };

export async function fakeApi(
  t: TestContext,
  routes: Record<string, Answer | Answer[]>,
): Promise<FakeApi> {
  const home = mkdtempSync(join(tmpdir(), "eufaturo-cli-"));
  const received: Received[] = [];
  const asked: Record<string, number> = {};

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const route = `${request.method} ${url.pathname}`;
    const answers = [routes[route] ?? { status: 404 }].flat();
    const count = asked[route] ?? 0;
    const answer = answers[Math.min(count, answers.length - 1)] ?? {};

    asked[route] = count + 1;
    received.push({
      route,
      query: Object.fromEntries(url.searchParams),
      body: await bodyOf(request),
      authorization: request.headers.authorization,
      idempotencyKey: request.headers["idempotency-key"]?.toString(),
    });

    if (answer.drop === true) {
      request.socket.destroy();

      return;
    }

    response.writeHead(answer.status ?? 200, {
      "Content-Type": "application/json",
      ...answer.headers,
    });
    response.end(
      typeof answer.body === "string"
        ? answer.body
        : JSON.stringify(answer.body),
    );
  });

  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );

  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const before = { ...process.env };

  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.EUFATURO_API_URL = url;
  process.env.EUFATURO_CACHE_DIR = join(home, "cache");
  // Nothing answers here, so no test looks for a newer version on the real npm.
  process.env.EUFATURO_NPM_REGISTRY = "http://127.0.0.1:9";
  delete process.env.EUFATURO_API_KEY;

  t.after(() => {
    // In place: `homedir()` reads the real environment, which a new object would leave behind.
    for (const key of Object.keys(process.env)) {
      if (!(key in before)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, before);
    server.closeAllConnections();
    server.close();
    rmSync(home, { recursive: true, force: true });
  });

  return { url, received };
}

export const account = (id: string, name: string): Account => ({
  api_key: `ek_live_${id}`,
  expires_at: null,
  company: { id, name },
  environment: "live",
});

export const deviceCode = {
  device_code: "device-secret",
  user_code: "WDJB-MJHT",
  verification_uri: "https://app.eufaturo.pt/cli/sign-in",
  verification_uri_complete:
    "https://app.eufaturo.pt/cli/sign-in?code=WDJB-MJHT",
  expires_in: 60,
  interval: 0.01,
};

async function bodyOf(request: IncomingMessage): Promise<unknown> {
  let body = "";

  for await (const chunk of request) {
    body += chunk;
  }

  return body === "" ? undefined : JSON.parse(body);
}

export function command(id: string): Command.Class {
  const found = COMMANDS[id];

  if (found === undefined) {
    throw new Error(`There is no \`${id}\` command.`);
  }

  return found;
}

/** A page of a list, as the API sends one. */
export const page = (...data: unknown[]): Answer => ({
  body: {
    data,
    meta: { page: { currentPage: 1, lastPage: 1, total: data.length } },
  },
});
