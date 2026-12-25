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

const names = async () =>
  (
    (await runCommand(command("auth:status"))).json as {
      accounts: { company: { name: string }; host: string; current: boolean }[];
    }
  ).accounts.map(({ company, host, current }) => [company.name, host, current]);

test("lists the sign-ins of every host, and marks the one in use", async (t) => {
  await setUp(t);
  new ConfigStore(OTHER).save(account("c2", "Elsewhere"));

  assert.deepEqual(await names(), [["Elsewhere", OTHER, false]]);
  assert.match(
    (await renderCommand(command("auth:status"))).output,
    /Commands have no company to use/,
  );

  new ConfigStore().save(account("c1", "Padaria"));

  assert.deepEqual(await names(), [
    ["Padaria", PRODUCTION, true],
    ["Elsewhere", OTHER, false],
  ]);

  const { output } = await renderCommand(command("auth:status"));

  assert.match(output, /Production on api\.eufaturo\.pt/);
  assert.match(output, /Production on api\.example\.com/);
  assert.doesNotMatch(output, /ek_live_|Commands have no company/);
});

test("switches the company and the host together", async (t) => {
  await setUp(t);
  new ConfigStore().save(account("c1", "Padaria"));
  new ConfigStore(OTHER).save(account("c2", "Oficina"));
  new ConfigStore(OTHER).save(account("c3", "Elsewhere"));

  const { json } = await runCommand(command("auth:switch"), ["oficina"]);

  assert.equal((json as { host: string }).host, OTHER);
  assert.equal(currentHost().url, OTHER);
  assert.equal(new ConfigStore().defaultAccount()?.company.id, "c2");

  const back = await renderCommand(command("auth:switch"), [], {
    answers: { Company: `${PRODUCTION}/c1` },
  });

  assert.match(back.output, /Now using `Padaria` \(Production\) on/);
  assert.deepEqual(currentHost(), { url: PRODUCTION, source: "default" });
});

test("a company on the host in use comes before one of the same name elsewhere", async (t) => {
  await setUp(t);
  new ConfigStore().save(account("c1", "Padaria"));
  new ConfigStore().save(account("c9", "Oficina"));
  new ConfigStore(OTHER).save(account("c1", "Padaria"));

  await runCommand(command("auth:switch"), ["Padaria"]);
  assert.equal(currentHost().url, PRODUCTION);
  assert.equal(new ConfigStore().defaultAccount()?.company.id, "c1");

  await renderCommand(command("auth:switch"), [], {
    answers: { Company: `${OTHER}/c1` },
  });
  assert.equal(currentHost().url, OTHER);
});

test("--company never reaches another host", async (t) => {
  await setUp(t);
  new ConfigStore().save(account("c1", "Padaria"));
  new ConfigStore(OTHER).save(account("c2", "Elsewhere"));

  const { error } = await runCommand(command("customer:list"), [
    "--company=Elsewhere",
  ]);

  assert.equal(error?.code, "company_not_found");
});

test("a host from the environment is not switched away from", async (t) => {
  await setUp(t);
  new ConfigStore(OTHER).save(account("c2", "Elsewhere"));
  process.env.EUFATURO_API_URL = "env.example.com";
  new ConfigStore().save(account("c1", "Padaria"));

  const { error } = await runCommand(command("auth:switch"), ["Elsewhere"]);

  assert.equal(error?.code, "company_not_found");
  assert.equal(existsSync(settings()), false);
});

test("never uses the keys of a file that is for another host", async (t) => {
  await setUp(t);
  new ConfigStore("https://a.b.example.com").save(account("c1", "Padaria"));

  assert.throws(
    () => new ConfigStore("https://a-b.example.com").accounts(),
    /are for `https:\/\/a\.b\.example\.com`/,
  );

  // Moved to where another host's sign-ins would be, or without a host: not listed.
  const { path } = new ConfigStore("https://a.b.example.com");
  const directory = join(homedir(), ".config/eufaturo");

  writeFileSync(
    join(directory, "moved-config.json"),
    readFileSync(path, "utf8"),
  );
  writeFileSync(
    join(directory, "old-config.json"),
    JSON.stringify({
      default_company: "c5",
      accounts: [account("c5", "Old")],
    }),
  );

  assert.deepEqual(await names(), [
    ["Padaria", "https://a.b.example.com", false],
  ]);
});

test("sign-ins from an earlier version still work, and learn their host", async (t) => {
  await setUp(t);
  await host("api.example.com");

  const { path } = new ConfigStore();

  writeFileSync(
    path,
    JSON.stringify({ default_company: "c1", accounts: [account("c1", "Old")] }),
  );
  assert.equal(new ConfigStore().defaultAccount()?.company.name, "Old");

  await runCommand(command("auth:switch"), ["Old"]);
  assert.equal(JSON.parse(readFileSync(path, "utf8")).host, OTHER);
});

test("says when the host's certificate is not trusted", async (t) => {
  await setUp(t);
  new ConfigStore().save(account("c1", "Padaria"));

  const fails = (code: string) =>
    t.mock.method(globalThis, "fetch", async () => {
      throw new TypeError("fetch failed", { cause: { code } });
    });

  fails("UNABLE_TO_GET_ISSUER_CERT_LOCALLY");

  const untrusted = await runCommand(command("customer:list"));

  assert.equal(untrusted.error?.code, "connection_failed");
  assert.match(
    untrusted.error?.message ?? "",
    /certificate.*NODE_USE_SYSTEM_CA=1/,
  );

  fails("ENOTFOUND");

  const { error } = await runCommand(command("customer:list"));

  assert.match(error?.message ?? "", /Could not reach Eufaturo/);
});
