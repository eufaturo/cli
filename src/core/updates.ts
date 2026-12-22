import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import type { Config } from "@oclif/core";
import { EufaturoError } from "./errors.js";

export type Installer = "npm" | "pnpm" | "bun" | "yarn";

/** Where newer versions come from, and what is running now. */
export type Release = {
  name: string;
  current: string;
  /** The address that answers with the latest version. */
  url: string;
};

const DEFAULT_REGISTRY = "https://registry.npmjs.org";

/**
 * Null while the package is private: until its name is ours on npm, whatever is published there
 * under it is somebody else's.
 */
export function releaseOf(config: Config): Release | null {
  const registry = config.scopedEnvVar("NPM_REGISTRY");

  if (registry === undefined && config.pjson.private === true) {
    return null;
  }

  return {
    name: config.name,
    current: config.version,
    url: `${(registry ?? DEFAULT_REGISTRY).replace(/\/+$/, "")}/${config.name.replace("/", "%2f")}/latest`,
  };
}

const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** What a registry sends is shown to people and passed to a command, so nothing else gets through. */
export const isVersion = (value: unknown): value is string =>
  typeof value === "string" && VERSION.test(value);

export function isNewer(version: string, than: string): boolean {
  const parts = (value: string) =>
    (value.split("-")[0] ?? "").split(".").map(Number);
  const [left, right] = [parts(version), parts(than)];

  for (let i = 0; i < 3; i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);

    if (difference !== 0) {
      return difference > 0;
    }
  }

  // 1.0.0 comes after 1.0.0-beta.1.
  return than.includes("-") && !version.includes("-");
}

export async function latestVersion({ url }: Release): Promise<string> {
  let response: Response;

  try {
    response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new EufaturoError(
      "Could not reach npm to look for a newer version. Check your connection and try again.",
      { code: "connection_failed" },
    );
  }

  const body = response.ok
    ? ((await response.json().catch(() => null)) as {
        version?: unknown;
      } | null)
    : null;

  if (!isVersion(body?.version)) {
    throw new EufaturoError(
      `Could not read the latest version from npm (HTTP ${response.status}).`,
      { code: "unreadable_response" },
    );
  }

  return body.version;
}

/** The script the CLI was started from, before and after following links. */
export function launchPaths(script = process.argv[1]): string[] {
  if (script === undefined) {
    return [];
  }

  try {
    return [script, realpathSync(script)];
  } catch {
    return [script];
  }
}

/**
 * Which package manager installed it for the whole computer. Null for anything else, such as npx,
 * Volta or a project's own copy: a global install would leave the one being run as it is.
 */
export function installerOf(
  paths: readonly string[],
  name: string,
): Installer | null {
  const all = paths.map((path) => path.replaceAll("\\", "/"));
  const any = (...parts: string[]) =>
    all.some((path) => parts.some((part) => path.includes(part)));

  if (any("/.volta/", "/_npx/")) {
    return null;
  }

  if (any("/pnpm/global/")) {
    return "pnpm";
  }

  if (any("/.bun/install/global/")) {
    return "bun";
  }

  if (any("/yarn/global/")) {
    return "yarn";
  }

  // A global install is in `lib/node_modules`, or `npm/node_modules` on Windows.
  return any(`/lib/node_modules/${name}/`, `/npm/node_modules/${name}/`)
    ? "npm"
    : null;
}

/** The version is spelled out, so an old answer kept by the package manager can't stand in for it. */
export function installCommand(
  installer: Installer,
  name: string,
  version: string,
): [string, ...string[]] {
  const target = `${name}@${version}`;

  switch (installer) {
    case "npm":
      return ["npm", "install", "--global", target];
    case "yarn":
      return ["yarn", "global", "add", target];
    default:
      return [installer, "add", "--global", target];
  }
}

export type Finished = { ok: boolean; stdout: string; output: string };

export const run = ([command, ...args]: readonly [
  string,
  ...string[],
]): Promise<Finished> =>
  new Promise((resolve) => {
    // On Windows these are `.cmd` files, which only a shell starts.
    const child = spawn(command, args, {
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let output = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.on("error", (error) =>
      resolve({ ok: false, stdout, output: error.message }),
    );
    child.on("close", (code) => resolve({ ok: code === 0, stdout, output }));
  });
