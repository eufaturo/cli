import { readFileSync } from "node:fs";

const {
  name,
  version,
  private: isPrivate,
} = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
const tag = process.argv[2];

if (isPrivate) {
  console.error(`${name} is still private in package.json.`);
  process.exit(1);
}

if (tag !== `v${version}`) {
  console.error(
    `The release is ${tag}, but package.json has version ${version}.`,
  );
  process.exit(1);
}

console.log(`Releasing ${name} ${version}.`);
