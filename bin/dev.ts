#!/usr/bin/env -S node --import tsx
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { execute, type Interfaces } from "@oclif/core";

process.env.NODE_ENV = "development";

const pjson = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  (_key, value: unknown) =>
    value === "./dist/index.js" ? "./src/index.ts" : value,
) as Interfaces.PJSON;

await execute({
  development: true,
  loadOptions: {
    root: fileURLToPath(new URL("..", import.meta.url)),
    pjson,
    ignoreManifest: true,
  },
});
