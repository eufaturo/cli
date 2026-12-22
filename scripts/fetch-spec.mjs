import { writeFileSync } from "node:fs";

const url = process.argv[2] ?? "https://api.eufaturo.pt/openapi.json";
const response = await fetch(url);

if (!response.ok) {
  throw new Error(`${url} answered HTTP ${response.status}.`);
}

const spec = await response.json();

if (spec.openapi === undefined || spec.paths === undefined) {
  throw new Error(`${url} is not an OpenAPI spec.`);
}

spec.servers = [{ url: "https://api.eufaturo.pt" }];

writeFileSync(
  new URL("../openapi/eufaturo-api.json", import.meta.url),
  `${JSON.stringify(spec, null, 2)}\n`,
);

console.log(`Saved ${Object.keys(spec.paths).length} paths from ${url}.`);
