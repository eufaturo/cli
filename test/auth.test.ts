import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { test } from "node:test";
import { renderCommand, runCommand } from "@laravel/baton/testing";
import AuthLogout from "../src/commands/auth/logout.js";
import AuthStatus from "../src/commands/auth/status.js";
import AuthSwitch from "../src/commands/auth/switch.js";
import Auth from "../src/commands/auth.js";
import { ConfigStore } from "../src/core/config-store.js";
import { account, command, deviceCode, fakeApi } from "./helpers/api.js";

const START = "POST /cli/device-codes";
const TOKEN = "POST /cli/device-codes/token";
const REVOKE = "DELETE /cli/api-key";

const pending = { status: 400, body: { error: "authorization_pending" } };

test("signs in once the browser approves, and keeps the key private", async (t) => {
  const granted = account("cmp_1", "Padaria Central");
  const api = await fakeApi(t, {
    [START]: { status: 201, body: deviceCode },
    [TOKEN]: [pending, { status: 503 }, pending, { body: granted }],
  });

  const run = await runCommand(Auth, ["--no-browser"]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.deepEqual(
    run.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line)),
    [
      {
        status: "pending",
        verification_uri: deviceCode.verification_uri_complete,
        user_code: deviceCode.user_code,
        expires_in: deviceCode.expires_in,
      },
      {
        status: "signed_in",
        company: granted.company,
        environment: "live",
        expires_at: null,
        old_key_revoked: null,
      },
    ],
  );
  assert.ok(!run.stdout.includes(granted.api_key));
  assert.ok(!run.stdout.includes(deviceCode.device_code));

  const polls = api.received.filter(({ route }) => route === TOKEN);

  assert.equal(polls.length, 4);
  assert.deepEqual(polls[0]?.body, { device_code: deviceCode.device_code });

  const store = new ConfigStore();

  assert.deepEqual(store.defaultAccount(), granted);
  assert.equal(statSync(store.path).mode & 0o777, 0o600);
});

test("shows a person the code and address", async (t) => {
  await fakeApi(t, {
    [START]: { status: 201, body: deviceCode },
    [TOKEN]: { body: account("cmp_1", "Padaria Central") },
  });

  const run = await renderCommand(Auth, ["--no-browser"], { columns: 100 });

  assert.equal(run.exitCode, 0, run.output);
  assert.match(run.output, /WDJB-MJHT/);
  assert.match(
    run.output,
    /https:\/\/app\.eufaturo\.pt\/cli\/sign-in\?code=WDJB-MJHT/,
  );
  assert.match(run.output, /Signed in to `?Padaria Central`? \(Production\)\./);
});

test("signing in again replaces the company's key, and revokes the old one", async (t) => {
  const api = await fakeApi(t, {
    [START]: { status: 201, body: deviceCode },
    [TOKEN]: {
      body: { ...account("cmp_1", "Padaria Central"), api_key: "ek_live_new" },
    },
    [REVOKE]: [{ status: 204 }, { status: 500 }],
  });
  const store = new ConfigStore();

  store.save(account("cmp_1", "Padaria Central"));
  store.save(account("cmp_2", "Oficina"));

  const run = await runCommand(Auth, ["--no-browser"]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.match(run.stdout, /"old_key_revoked":true/);
  assert.equal(store.accounts().length, 2);
  assert.equal(store.defaultAccount()?.api_key, "ek_live_new");
  assert.deepEqual(
    api.received
      .filter(({ route }) => route === REVOKE)
      .map(({ authorization }) => authorization),
    ["Bearer ek_live_cmp_1"],
  );

  const again = await renderCommand(Auth, ["--no-browser"]);

  assert.equal(again.exitCode, 0, again.output);
  assert.match(again.output, /old key could not be revoked/);
});

for (const [error, code] of [
  ["access_denied", "sign_in_denied"],
  ["expired_token", "sign_in_expired"],
] as const) {
  test(`stops on ${error}`, async (t) => {
    await fakeApi(t, {
      [START]: { status: 201, body: deviceCode },
      [TOKEN]: { status: 400, body: { error } },
    });

    const run = await runCommand(Auth, ["--no-browser"]);

    assert.equal(run.exitCode, 1);
    assert.equal(run.error?.code, code);
    assert.deepEqual(new ConfigStore().accounts(), []);
  });
}

test("says so when the server has no browser sign-in", async (t) => {
  await fakeApi(t, {});

  const run = await runCommand(Auth, ["--no-browser"]);

  assert.equal(run.error?.code, "sign_in_unavailable");
});

test("refuses an address that is not https", async (t) => {
  await fakeApi(t, {
    [START]: {
      status: 201,
      body: { ...deviceCode, verification_uri_complete: "file:///etc/passwd" },
    },
  });

  const run = await runCommand(Auth, ["--no-browser"]);

  assert.equal(run.error?.code, "unreadable_response");
});

test("status lists companies without their keys", async (t) => {
  const { url } = await fakeApi(t, {});
  new ConfigStore().save(account("cmp_1", "Padaria Central"));
  new ConfigStore().save(account("cmp_2", "Oficina"));

  const run = await runCommand(AuthStatus);

  assert.deepEqual(run.json, {
    host: url,
    source: "config",
    accounts: [
      {
        company: { id: "cmp_1", name: "Padaria Central" },
        environment: "live",
        expires_at: null,
        host: url,
        current: false,
      },
      {
        company: { id: "cmp_2", name: "Oficina" },
        environment: "live",
        expires_at: null,
        host: url,
        current: true,
      },
    ],
  });

  const shown = await renderCommand(AuthStatus);

  assert.match(shown.output, /Padaria Central/);
  assert.ok(!shown.output.includes("ek_live_"));
});

test("status asks for a sign-in when there is none", async (t) => {
  await fakeApi(t, {});

  const run = await runCommand(AuthStatus);

  assert.equal(run.exitCode, 4);
  assert.equal(run.error?.code, "auth_required");
});

test("switch takes a name, or asks", async (t) => {
  await fakeApi(t, {});
  new ConfigStore().save(account("cmp_1", "Padaria Central"));
  new ConfigStore().save(account("cmp_2", "Oficina"));

  await runCommand(AuthSwitch, ["padaria central"]);
  assert.equal(new ConfigStore().defaultAccount()?.company.id, "cmp_1");

  const run = await renderCommand(AuthSwitch, [], {
    answers: { Company: "cmp_2" },
  });

  assert.equal(run.exitCode, 0, run.output);
  assert.equal(new ConfigStore().defaultAccount()?.company.id, "cmp_2");

  const unknown = await runCommand(AuthSwitch, ["Nope"]);

  assert.equal(unknown.error?.code, "company_not_found");
});

test("logout revokes the key and forgets the company", async (t) => {
  const api = await fakeApi(t, { [REVOKE]: { status: 204, body: "" } });
  new ConfigStore().save(account("cmp_1", "Padaria Central"));
  new ConfigStore().save(account("cmp_2", "Oficina"));

  const run = await runCommand(AuthLogout);

  assert.deepEqual(run.json, {
    company: { id: "cmp_2", name: "Oficina" },
    revoked: true,
  });
  assert.equal(api.received[0]?.authorization, "Bearer ek_live_cmp_2");
  assert.equal(new ConfigStore().defaultAccount()?.company.id, "cmp_1");
});

test("logout warns when the key could not be revoked", async (t) => {
  await fakeApi(t, { [REVOKE]: { status: 500 } });
  new ConfigStore().save(account("cmp_1", "Padaria Central"));

  const run = await renderCommand(AuthLogout);

  assert.match(run.output, /could not be revoked/);
  assert.deepEqual(new ConfigStore().accounts(), []);
});

test("a key from the environment still says which kind of company it is for", async (t) => {
  const { url } = await fakeApi(t, {});
  process.env.EUFATURO_API_KEY = "ek_test_env";

  const { json } = await runCommand(command("auth:status"));

  assert.deepEqual(json, {
    host: url,
    source: "environment",
    environment: "test",
    accounts: [],
  });
});

test("status shows names and IDs in full, even in a narrow terminal", async (t) => {
  await fakeApi(t, {});

  const id = "01macbn6n5fwjewq2w3e4r5t6y";
  const name = "Padaria Central do Bairro Alto, Lda (Training)";

  new ConfigStore().save(account("cmp_1", "Oficina"));
  new ConfigStore().save({
    ...account(id, name),
    environment: "test",
    expires_at: "2027-03-22T10:00:00Z",
  });

  const { output } = await renderCommand(AuthStatus, [], { columns: 60 });
  const words = output.replace(/[\s│]+/g, " ");

  assert.ok(words.includes(`In use ${name} ${id}`), output);
  assert.match(words, /Sandbox Key expires 2027-03-22/);
  assert.match(words, /Signed in Oficina cmp_1 Production Key never expires/);
  assert.ok(!output.includes("…"), output);
});
