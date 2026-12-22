import { readFileSync, writeFileSync } from "node:fs";
import openapiTS, { astToString, COMMENT_HEADER } from "openapi-typescript";

const target = new URL("../src/api/schema.ts", import.meta.url);

const ast = await openapiTS(
  new URL("../openapi/eufaturo-api.json", import.meta.url),
  { defaultNonNullable: false },
);

const schema = `${COMMENT_HEADER}${astToString(ast)}`;

if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8") !== schema) {
    console.error(
      "src/api/schema.ts is out of date. Run `pnpm api:generate` and commit the result.",
    );
    process.exit(1);
  }
} else {
  writeFileSync(target, schema);
  console.log("Wrote src/api/schema.ts.");
}
