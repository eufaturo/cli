import assert from "node:assert/strict";
import { test } from "node:test";
import { runCommand } from "@laravel/baton/testing";
import { ConfigStore } from "../src/core/config-store.js";
import { account, command, fakeApi } from "./helpers/api.js";

const CREATE = "POST /v1/brands";
const made = {
  status: 201,
  body: { data: { type: "brands", id: "b", attributes: { name: "Acme" } } },
};
const busy = { status: 409, headers: { "Retry-After": "1" } };

const signIn = () =>
  new ConfigStore().save(account("cmp_1", "Padaria Central"));
const create = () => runCommand(command("brand:create"), ["--name=Acme"]);

test("a change that got no answer is sent again with the same key", async (t) => {
  const api = await fakeApi(t, {
    [CREATE]: [{ drop: true }, busy, { status: 504 }, made],
  });
  signIn();

  const run = await create();

  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(api.received.length, 4);
  assert.match(api.received[0]?.idempotencyKey ?? "", /^[0-9a-f-]{36}$/);
  assert.equal(new Set(api.received.map((r) => r.idempotencyKey)).size, 1);
  assert.deepEqual(api.received[3]?.body, api.received[0]?.body);

  await create();

  assert.notEqual(
    api.received[4]?.idempotencyKey,
    api.received[0]?.idempotencyKey,
  );
});

test("says when nobody can tell whether a change went through", async (t) => {
  const api = await fakeApi(t, { [CREATE]: { drop: true } });
  signIn();

  const run = await create();

  assert.equal(run.error?.code, "outcome_unknown");
  assert.match(run.error?.message ?? "", /Check before you try again/);
  assert.equal(api.received.length, 3);
});

test("a rate limit does not hide that an earlier try may have gone through", async (t) => {
  await fakeApi(t, { [CREATE]: [{ drop: true }, { status: 429 }] });
  signIn();

  const run = await create();

  assert.equal(run.error?.code, "outcome_unknown");
});

test("a refusal is an answer, so it is not sent again", async (t) => {
  const api = await fakeApi(t, { [CREATE]: { status: 409 } });
  signIn();

  const run = await create();

  assert.equal(run.exitCode, 1);
  assert.equal(api.received.length, 1);
});

test("reading carries no key, and is not sent again", async (t) => {
  const api = await fakeApi(t, { "GET /v1/brands": { drop: true } });
  signIn();

  const run = await runCommand(command("brand:list"));

  assert.equal(run.error?.code, "connection_failed");
  assert.equal(api.received.length, 1);
  assert.equal(api.received[0]?.idempotencyKey, undefined);
});

test("waits out a rate limit, then sends the same request again", async (t) => {
  const limited = { status: 429, headers: { "Retry-After": "0" } };
  const api = await fakeApi(t, {
    [CREATE]: [limited, { drop: true }, limited, made],
    "GET /v1/brands": limited,
  });
  signIn();

  const run = await create();

  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(api.received.length, 4);
  assert.equal(new Set(api.received.map((r) => r.idempotencyKey)).size, 1);

  const list = await runCommand(command("brand:list"));

  assert.equal(list.error?.code, "rate_limited");
  assert.equal(api.received.length, 7);
});

test("does not sit through a long rate limit", async (t) => {
  await fakeApi(t, {
    [CREATE]: { status: 429, headers: { "Retry-After": "3600" } },
  });
  signIn();

  assert.equal((await create()).error?.code, "rate_limited");
});
