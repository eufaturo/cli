import { readFileSync, writeFileSync } from "node:fs";
import openapiTS, { astToString, COMMENT_HEADER } from "openapi-typescript";
import { pullSpec, recentSpec } from "./api-spec.mjs";

const target = new URL("../src/api/schema.ts", import.meta.url);

const typesOf = async (spec) =>
  `${COMMENT_HEADER}${astToString(await openapiTS(spec, { defaultNonNullable: false }))}`;

if (process.argv.includes("--check")) {
  await check();
} else {
  writeFileSync(target, await typesOf(await pullSpec(process.argv[2])));
  console.log("Wrote src/api/schema.ts.");
}

/** Never fails: the API moving on is worth knowing, not a fault in the change being checked. */
async function check() {
  const { spec, problem } = await recentSpec();

  if (problem !== null) {
    console.warn(`Could not pull the API spec: ${problem}`);
  }

  if (spec === null) {
    console.warn("The API types were not checked.");
  } else if ((await typesOf(spec)) === readFileSync(target, "utf8")) {
    console.log("The API types are up to date.");
  } else {
    console.warn(
      "The API types differ from the spec. Run `pnpm api:generate` to update them.",
    );
  }
}
