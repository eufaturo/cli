import { readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { EufaturoError } from "./errors.js";
import { writePrivateFile } from "./private-file.js";

export const API_KEY_ENV_VAR = "EUFATURO_API_KEY";
export const API_URL_ENV_VAR = "EUFATURO_API_URL";
export const DEFAULT_API_URL = "https://api.eufaturo.pt";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const SettingsSchema = z.object({ host: z.string() });

export type Host = {
  url: string;
  source: "environment" | "config" | "default";
};

export function isLocalHost(hostname: string): boolean {
  return (
    LOCAL_HOSTS.has(hostname) ||
    hostname.endsWith(".test") ||
    hostname.endsWith(".localhost")
  );
}

export function isSafeUrl(value: string): boolean {
  if (!URL.canParse(value)) {
    return false;
  }

  const { protocol, hostname } = new URL(value);

  return (
    protocol === "https:" || (protocol === "http:" && isLocalHost(hostname))
  );
}

export const configDirectory = (): string =>
  join(homedir(), ".config", "eufaturo");

const settingsPath = (): string => join(configDirectory(), "settings.json");

/** The address somebody typed, with or without `https://`. Null unless it is only a safe host. */
export function hostUrl(value: string): string | null {
  const typed = value.trim();
  const url = /^[a-z]+:\/\//i.test(typed) ? typed : `https://${typed}`;

  if (!isSafeUrl(url)) {
    return null;
  }

  const { origin, href } = new URL(url);

  // Anything more, such as a path or a password, would be dropped without a word.
  return href === `${origin}/` ? origin : null;
}

/** Where requests go: `EUFATURO_API_URL`, then the host that was chosen, then production. */
export function currentHost(): Host {
  const fromEnvironment = process.env[API_URL_ENV_VAR]?.trim();

  if (fromEnvironment) {
    const url = hostUrl(fromEnvironment);

    if (url === null) {
      throw new EufaturoError(
        `\`${API_URL_ENV_VAR}\` must be an https address, or a local one, with no path.`,
        { code: "invalid_host" },
      );
    }

    return { url, source: "environment" };
  }

  const chosen = chosenHost();

  return chosen === null
    ? { url: DEFAULT_API_URL, source: "default" }
    : { url: chosen, source: "config" };
}

export const apiUrl = (): string => currentHost().url;

function chosenHost(): string | null {
  let contents: string;

  try {
    contents = readFileSync(settingsPath(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }

    throw error;
  }

  let host: string | null = null;

  try {
    host = hostUrl(SettingsSchema.parse(JSON.parse(contents)).host);
  } catch {
    // Said below, as for a host that is not safe.
  }

  if (host === null) {
    throw new EufaturoError(
      `Could not read the host in \`${settingsPath()}\`. Run \`eufaturo config:host --reset\` to go back to \`${DEFAULT_API_URL}\`.`,
      { code: "invalid_host" },
    );
  }

  return host;
}

/** Null goes back to production. */
export function chooseHost(url: string | null): void {
  if (url === null || url === DEFAULT_API_URL) {
    rmSync(settingsPath(), { force: true });

    return;
  }

  writePrivateFile(settingsPath(), { host: url });
}

export function apiKeyFromEnvironment(): string | null {
  return process.env[API_KEY_ENV_VAR]?.trim() || null;
}
