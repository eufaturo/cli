import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { renderCommand, runCommand } from "@laravel/baton/testing";
import { ConfigStore } from "../src/core/config-store.js";
import { installCommand, installerOf, isNewer } from "../src/core/updates.js";
import { account, command, fakeApi, page } from "./helpers/api.js";

const NAME = "@eufaturo/cli";
const LATEST = "GET /@eufaturo%2fcli/latest";

async function registry(t: TestContext, version: string) {
  const api = await fakeApi(t, {
    [LATEST]: { body: { version } },
    "GET /v1/customers": page(),
  });

  process.env.EUFATURO_NPM_REGISTRY = api.url;
  process.env.EUFATURO_CACHE_DIR = join(homedir(), "cache");
  new ConfigStore().save(account("c1", "Padaria"));

  return api;
}

/** Stand-ins for npm and the CLI, on the PATH, that write down what they were asked. */
function installed(t: TestContext, { version = "9.0.0", npm = "exit 0" } = {}) {
  const bin = join(homedir(), "bin");
  const cli = join(homedir(), `lib/node_modules/${NAME}/bin/run.js`);
  const log = join(homedir(), "log");
  const script = process.argv[1] ?? "";

  mkdirSync(bin);
  mkdirSync(join(cli, ".."), { recursive: true });
  writeFileSync(cli, "");
  writeFileSync(
    join(bin, "npm"),
    `#!/bin/sh\necho "npm $*" >> "${log}"\n${npm}\n`,
  );
  writeFileSync(
    join(bin, "eufaturo"),
    `#!/bin/sh\necho "eufaturo $*" >> "${log}"\ncase "$1" in --version) echo "${NAME}/${version} node";; *) echo "[]";; esac\n`,
  );
  chmodSync(join(bin, "npm"), 0o755);
  chmodSync(join(bin, "eufaturo"), 0o755);

  process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
  process.argv[1] = cli;
  t.after(() => {
    process.argv[1] = script;
  });

  return () => readFileSync(log, "utf8").trim().split("\n");
}

test("updates with the installer it came from, then its agent skills", async (t) => {
  await registry(t, "9.0.0");

  const asked = installed(t);
  const { json } = await runCommand(command("self-update"));

  assert.deepEqual(json, {
    previous: "0.0.0",
    latest: "9.0.0",
    current: "9.0.0",
    updated: true,
    skills: [],
  });
  assert.deepEqual(asked(), [
    `npm install --global ${NAME}@9.0.0`,
    "eufaturo --version",
    "eufaturo skills:install --update --json",
  ]);

  const shown = await renderCommand(command("self-update"));

  assert.match(shown.output, /Eufaturo CLI `9\.0\.0` installed\./);
});

test("says why it could not update", async (t) => {
  await registry(t, "9.0.0");

  const code = async () =>
    (await runCommand(command("self-update"))).error?.code;

  assert.equal(await code(), "update_unavailable");

  installed(t, { npm: "echo EACCES >&2; exit 1" });

  const refused = await runCommand(command("self-update"));

  assert.equal(refused.error?.code, "update_failed");
  assert.match(refused.error?.message ?? "", /EACCES/);
});

test("notices when another copy is the one that runs", async (t) => {
  await registry(t, "9.0.0");
  installed(t, { version: "0.0.0" });

  const { error } = await runCommand(command("self-update"));

  assert.equal(error?.code, "update_failed");
  assert.match(error?.message ?? "", /still runs 0\.0\.0/);
});

test("leaves the latest version alone, and refuses one that is not a version", async (t) => {
  await registry(t, "0.0.0");

  const { json } = await runCommand(command("self-update"));

  assert.equal((json as { updated: boolean }).updated, false);

  await registry(t, "1.0.0; rm -rf ~");

  const { error } = await runCommand(command("self-update"));

  assert.equal(error?.code, "unreadable_response");
});

test("a private package never asks npm", async (t) => {
  await registry(t, "9.0.0");
  delete process.env.EUFATURO_NPM_REGISTRY;

  const { error } = await runCommand(command("self-update"));

  assert.equal(error?.code, "update_unavailable");
  await renderCommand(command("customer:list"));
  assert.equal(existsSync(process.env.EUFATURO_CACHE_DIR ?? ""), false);
});

test("mentions a newer version once a day, and only to a person", async (t) => {
  const { received } = await registry(t, "9.0.0");
  const cache = process.env.EUFATURO_CACHE_DIR ?? "";
  const latest = join(cache, "latest-version");
  const checks = () => received.filter(({ route }) => route === LATEST).length;
  const list = async () =>
    (await renderCommand(command("customer:list"))).output;

  await runCommand(command("customer:list"));
  assert.equal(existsSync(cache), false);

  assert.doesNotMatch(await list(), /is available/);

  for (let i = 0; i < 200 && readFileSync(latest, "utf8") === ""; i += 1) {
    await wait(25);
  }

  assert.match(
    await list(),
    /Version `9\.0\.0` is available\. Run `eufaturo self-update` to\s+│\s+update\./,
  );
  assert.doesNotMatch(await list(), /is available/);
  assert.equal(checks(), 1);

  const yesterday = new Date(Date.now() - 25 * 60 * 60 * 1000);

  utimesSync(join(cache, "update-mentioned"), yesterday, yesterday);

  const json = await runCommand(command("customer:list"));

  assert.doesNotMatch(json.stdout + json.stderr, /is available/);
  assert.match(await list(), /is available/);

  for (const file of readdirSync(cache)) {
    rmSync(join(cache, file));
  }
  writeFileSync(join(cache, "update-checked"), "");
  writeFileSync(latest, "\u001b[31m9.9.9");
  assert.doesNotMatch(await list(), /is available/);
});

test("tells a global install from any other", () => {
  const cases: [string, string | null][] = [
    [`/usr/local/lib/node_modules/${NAME}/bin/run.js`, "npm"],
    [`C:\\Users\\a\\AppData\\Roaming\\npm\\node_modules\\${NAME}\\x`, "npm"],
    [`/home/a/pnpm/global/5/node_modules/${NAME}/bin/run.js`, "pnpm"],
    [`/home/a/.bun/install/global/node_modules/${NAME}/bin/run.js`, "bun"],
    [`/home/a/.config/yarn/global/node_modules/${NAME}/bin/run.js`, "yarn"],
    [`/home/a/.npm/_npx/1f/node_modules/${NAME}/bin/run.js`, null],
    [`/home/a/.volta/tools/lib/node_modules/${NAME}/bin/run.js`, null],
    [`/home/a/project/node_modules/${NAME}/bin/run.js`, null],
  ];

  for (const [path, installer] of cases) {
    assert.equal(installerOf([path], NAME), installer, path);
  }

  assert.deepEqual(installCommand("yarn", NAME, "1.0.0"), [
    "yarn",
    "global",
    "add",
    `${NAME}@1.0.0`,
  ]);
});

test("compares versions by number", () => {
  assert.ok(isNewer("0.10.0", "0.9.9"));
  assert.ok(isNewer("1.0.0", "1.0.0-beta.1"));
  assert.ok(!isNewer("1.0.0-beta.1", "1.0.0"));
  assert.ok(!isNewer("1.0.0", "1.0.0"));
});
