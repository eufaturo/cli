import {
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";

const URL_OF_SPEC = "https://api.eufaturo.pt/openapi.json";
const TIMEOUT_MS = 10_000;
const DAY_MS = 24 * 60 * 60 * 1_000;

const folder = new URL("../.cache/", import.meta.url);
const cached = new URL("openapi.json", folder);

/** Pulls the spec and caches it. A failed pull leaves the last copy as it was. */
export async function pullSpec(url = URL_OF_SPEC) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`${url} answered HTTP ${response.status}.`);
  }

  const body = await response.text();
  const spec = parse(body);

  // A maintenance or sign-in page can answer 200 too.
  if (spec?.openapi === undefined || spec.paths === undefined) {
    throw new Error(`${url} is not an OpenAPI spec.`);
  }

  const partial = new URL("openapi.json.part", folder);

  mkdirSync(folder, { recursive: true });
  writeFileSync(partial, body);
  renameSync(partial, cached);

  return spec;
}

/** The cached spec, pulled again when it is more than a day old. */
export async function recentSpec() {
  const age = ageOfCache();

  if (age !== null && age < DAY_MS) {
    return { spec: parse(readFileSync(cached, "utf8")), problem: null };
  }

  try {
    return { spec: await pullSpec(), problem: null };
  } catch (error) {
    return {
      spec: age === null ? null : parse(readFileSync(cached, "utf8")),
      problem: error.cause?.message ?? error.message,
    };
  }
}

function ageOfCache() {
  try {
    return Date.now() - statSync(cached).mtimeMs;
  } catch {
    return null;
  }
}

function parse(body) {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}
