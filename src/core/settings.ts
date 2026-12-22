export const API_KEY_ENV_VAR = "EUFATURO_API_KEY";
export const API_URL_ENV_VAR = "EUFATURO_API_URL";
export const DEFAULT_API_URL = "https://api.eufaturo.pt";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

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

export function apiUrl(): string {
  const configured = process.env[API_URL_ENV_VAR]?.trim();

  if (!configured) {
    return DEFAULT_API_URL;
  }

  const url = /^[a-z]+:\/\//i.test(configured)
    ? configured
    : `https://${configured}`;

  if (!isSafeUrl(url)) {
    throw new Error(
      `${API_URL_ENV_VAR} must be an https address, or a local one.`,
    );
  }

  return url.replace(/\/+$/, "");
}

export function apiKeyFromEnvironment(): string | null {
  return process.env[API_KEY_ENV_VAR]?.trim() || null;
}
