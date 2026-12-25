import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { renderCommand, runCommand } from "@laravel/baton/testing";
import { ConfigStore } from "../src/core/config-store.js";
import { currentHost, hostUrl } from "../src/core/settings.js";
import { account, command, fakeApi, page } from "./helpers/api.js";

const PRODUCTION = "https://api.eufaturo.pt";
const OTHER = "https://api.example.com";
const settings = () => join(homedir(), ".config/eufaturo/settings.json");

/** A home folder of its own, with no address in the environment. */
async function setUp(t: TestContext) {
  const api = await fakeApi(t, { "GET /v1/customers": page() });

  delete process.env.EUFATURO_API_URL;

  return api;
}

const host = (...argv: string[]) => runCommand(command("config:host"), argv);

const shown = ({ json }: { json?: unknown }) =>
  json as { host: string; source: string };

test("chooses a host, shows it and goes back to production", async (t) => {
  await setUp(t);

  assert.deepEqual((await host()).json, {
    host: PRODUCTION,
    source: "default",
    signed_in: false,
  });

  assert.deepEqual((await host("api.example.com")).json, {
    host: OTHER,
    source: "config",
    signed_in: false,
  });
  assert.equal(statSync(settings()).mode & 0o777, 0o600);
  assert.equal(shown(await host()).host, OTHER);

  assert.equal(shown(await host("--reset")).host, PRODUCTION);
  assert.equal(existsSync(settings()), false);

  await host(OTHER);
  assert.equal(shown(await host(PRODUCTION)).source, "default");
});

test("sends requests and keys only to the host they are for", async (t) => {
  const { url, received } = await setUp(t);

  new ConfigStore().save(account("c1", "Production"));
  await host(url);

  const signedOut = await runCommand(command("customer:list"));

  assert.equal(signedOut.error?.code, "auth_required");
  assert.equal(received.length, 0);

  new ConfigStore().save(account("c2", "Elsewhere"));

  const { output } = await renderCommand(command("customer:list"));

  assert.ok(output.includes(url));
  assert.equal(received[0]?.authorization, "Bearer ek_live_c2");

  await host("--reset");
  assert.deepEqual(
    new ConfigStore().accounts().map(({ company }) => company.name),
    ["Production"],
  );
});

test("only mentions the host on other commands when it was changed", async (t) => {
  await setUp(t);
  new ConfigStore().save(account("c1", "Padaria"));

  const status = async () =>
    (await renderCommand(command("auth:status"))).output;

  assert.doesNotMatch(await status(), /Host/);

  await host("api.example.com");
  new ConfigStore().save(account("c2", "Elsewhere"));
  assert.match(await status(), /Host[\s\S]*api\.example\.com/);
});

test("the environment comes before the chosen host, and says so", async (t) => {
  await setUp(t);
  process.env.EUFATURO_API_URL = "env.example.com";
  process.env.EUFATURO_API_KEY = "ek_live_secret";

  const { output } = await renderCommand(command("config:host"), [
    "api.example.com",
  ]);

  assert.match(output, /`EUFATURO_API_URL` is set/);
  assert.match(output, /`EUFATURO_API_KEY` is set/);
  assert.doesNotMatch(output, /ek_live_secret|chosen\./);
  assert.equal(currentHost().url, "https://env.example.com");

  delete process.env.EUFATURO_API_URL;
  assert.equal(currentHost().url, OTHER);
});

test("shows a person the change and what to do next", async (t) => {
  await setUp(t);

  const { output } = await renderCommand(command("config:host"), [
    "api.example.com",
  ]);

  assert.match(output, /Host `https:\/\/api\.example\.com` chosen\./);
  assert.match(output, /You are not signed in there\. Run `eufaturo auth`\./);
});

test("refuses anything but a safe host, and keeps the one it had", async (t) => {
  await setUp(t);
  await host("api.example.com");

  const before = readFileSync(settings(), "utf8");

  for (const value of [
    "http://api.example.com",
    "https://api.example.com/v1",
    "https://user:pass@api.example.com",
    "https://api.example.com?a=b",
    "ftp://api.example.com",
    "not a host",
    "",
  ]) {
    assert.equal((await host(value)).error?.code, "invalid_host", value);
  }

  assert.equal(
    (await host("api.example.com", "--reset")).error?.code,
    "invalid_host",
  );
  assert.equal(readFileSync(settings(), "utf8"), before);
  assert.equal(hostUrl("http://localhost:8080/"), "http://localhost:8080");
});

test("a damaged setting never falls back to another host", async (t) => {
  await setUp(t);
  await host("api.example.com");

  for (const contents of ["{", "{}", '{"host":"http://api.example.com"}']) {
    writeFileSync(settings(), contents);

    const { error } = await runCommand(command("customer:list"));

    assert.equal(error?.code, "invalid_host");
    assert.match(error?.message ?? "", /config:host --reset/);
  }

  assert.equal(shown(await host("--reset")).host, PRODUCTION);
});
