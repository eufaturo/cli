import assert from "node:assert/strict";
import { test } from "node:test";
import { renderCommand, runCommand } from "@laravel/baton/testing";
import { ConfigStore } from "../src/core/config-store.js";
import { customers as resource } from "../src/resources/customers.js";
import { account, command, fakeApi } from "./helpers/api.js";

const CustomerList = command("customer:list");

const LIST = "GET /v1/customers";

const customers = {
  data: [
    {
      type: "customers",
      id: "cus_1",
      attributes: {
        name: "Ana Silva",
        vat_number: { number: "123456789", country: "PT" },
        email: null,
      },
    },
  ],
  meta: { page: { currentPage: 1, lastPage: 1, perPage: 100, total: 1 } },
};

test("lists with the chosen company's key", async (t) => {
  const api = await fakeApi(t, { [LIST]: { body: customers } });
  new ConfigStore().save(account("cmp_1", "Padaria Central"));
  new ConfigStore().save(account("cmp_2", "Oficina"));

  const run = await runCommand(CustomerList, ["--company=cmp_1"]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(api.received[0]?.authorization, "Bearer ek_live_cmp_1");
  assert.match(run.stdout, /Ana Silva/);

  const shown = await renderCommand(CustomerList, [], { columns: 100 });

  assert.match(shown.output, /Oficina/);
});

test("the environment's key wins, and cannot be mixed with --company", async (t) => {
  const api = await fakeApi(t, { [LIST]: { body: customers } });
  new ConfigStore().save(account("cmp_1", "Padaria Central"));
  process.env.EUFATURO_API_KEY = "ek_test_env";

  await runCommand(CustomerList);
  assert.equal(api.received[0]?.authorization, "Bearer ek_test_env");

  const mixed = await runCommand(CustomerList, ["--company=cmp_1"]);

  assert.equal(mixed.exitCode, 1);
  assert.equal(api.received.length, 1);
});

test("a refused key says how to sign in again", async (t) => {
  await fakeApi(t, {
    [LIST]: {
      status: 401,
      body: { errors: [{ detail: "This API key expired on 2026-12-01." }] },
    },
  });
  new ConfigStore().save(account("cmp_1", "Padaria Central"));

  const run = await runCommand(CustomerList);

  assert.equal(run.exitCode, 4);
  assert.equal(run.error?.code, "auth_required");
  assert.equal(
    run.error?.message,
    "This API key expired on 2026-12-01. Run eufaturo auth to sign in again.",
  );
});

test("never follows a redirect with the key", async (t) => {
  const api = await fakeApi(t, {
    [LIST]: { status: 302, headers: { Location: "/elsewhere" } },
  });
  new ConfigStore().save(account("cmp_1", "Padaria Central"));

  const run = await runCommand(CustomerList);

  assert.equal(run.error?.code, "unreadable_response");
  assert.equal(api.received.length, 1);
});

test("the table shows the VAT number, not the object around it", () => {
  assert.deepEqual(
    resource.columns.row({
      id: "cus_1",
      name: "Ana Silva",
      vat_number: { number: "123456789", country: "PT" },
      email: null,
    }),
    ["cus_1", "Ana Silva", "123456789", ""],
  );
});
