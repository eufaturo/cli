import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { renderCommand, runCommand } from "@laravel/baton/testing";
import { ConfigStore } from "../src/core/config-store.js";
import type { FlatRecord } from "../src/core/records.js";
import { advanceColumns } from "../src/resources/advances.js";
import { account, command, fakeApi, page } from "./helpers/api.js";
import { bodyOf, fieldAt, hasOperation, requiredIn } from "./helpers/schema.js";

const CUSTOMER = "01macnzk05rgq26wnea3hgh403";
const ADVANCE = "01macnzmcyskpkgatk64vep2ya";
const QUOTE = "01macnzmcyskpkgatk64vep2yq";
const ADVANCES = `/v1/customers/${CUSTOMER}/advances`;

const money = (in_cents: number) => ({
  type: "money",
  attributes: { in_cents, formatted: `€${(in_cents / 100).toFixed(2)}` },
});

const draft = {
  type: "documents",
  id: "01macnzmcyskpkgatk64vep2yz",
  attributes: {
    type: "invoice_receipt",
    status: "draft",
    document_number: null,
    total: money(12300),
  },
};

const customer = {
  type: "customers",
  id: CUSTOMER,
  attributes: { name: "Ana", language: "pt" },
  relationships: {
    priceGroup: { data: { type: "price_groups", id: "grp_1" } },
    currency: { data: { type: "currencies", id: "28" } },
    paymentMethod: { data: { type: "payment_methods", id: "pay_1" } },
  },
};

async function books(t: TestContext, advances?: object[]) {
  const api = await fakeApi(t, {
    "GET /v1/customers": page(customer),
    [`GET /v1/customers/${CUSTOMER}`]: { body: { data: customer } },
    [`GET ${ADVANCES}`]: {
      body: {
        data: advances ?? [
          {
            id: ADVANCE,
            document: { id: draft.id, identifier: "FR 2026/4" },
            date: {
              type: "dates",
              attributes: { local: "2026-12-20T00:00:00" },
            },
            amount: money(10000),
            remaining: money(6000),
            tax_code: "IVA_NOR",
            tax_rate: 23,
            exemption_code: null,
          },
        ],
      },
    },
    [`POST ${ADVANCES}`]: { status: 201, body: { data: draft } },
    "GET /v1/payment-methods": page({
      type: "payment_methods",
      id: "pay_1",
      attributes: { name: "Cash", is_default: true },
    }),
    "GET /v1/taxes": page({
      type: "taxes",
      id: "1",
      attributes: { name: "Normal" },
    }),
    "GET /v1/sequences": page({
      type: "sequences",
      id: "seq_1",
      attributes: { name: "2026", is_default: true },
    }),
    "POST /v1/documents": { status: 201, body: { data: draft } },
  });

  new ConfigStore().save(account("cmp_1", "Padaria Central"));

  return api;
}

test("advances match the API", () => {
  const address = "/v1/customers/{}/advances";
  const body = bodyOf(address, "post");

  assert.ok(hasOperation(address, "get"));
  assert.deepEqual(requiredIn(body).toSorted(), [
    "amount",
    "payment_method_id",
    "tax_id",
  ]);

  for (const key of [
    "exemption_code",
    "retention_type_id",
    "document_id",
    "sequence_id",
  ]) {
    assert.ok(fieldAt(body, key), key);
  }

  const invoice = bodyOf("/v1/documents", "post");

  assert.ok(fieldAt(invoice, "advances"));
});

test("lists what is left of each advance", async (t) => {
  await books(t);

  const { json } = await runCommand(command("customer-advance:list"), ["Ana"]);
  const text = JSON.stringify(json);

  assert.match(text, new RegExp(ADVANCE));
  assert.match(text, /"remaining":\{"in_cents":6000/);

  const { output } = await renderCommand(
    command("customer-advance:list"),
    ["Ana"],
    { answers: { Advance: 0 } },
  );

  assert.match(output, /FR 2026\/4/);

  assert.deepEqual(
    advanceColumns.row((json as FlatRecord[])[0] as FlatRecord),
    [ADVANCE, "FR 2026/4", "2026-12-20", "€100.00", "€60.00", "23%"],
  );
});

test("says when there are none", async (t) => {
  await books(t, []);

  const { output } = await renderCommand(command("customer-advance:list"), [
    "Ana",
  ]);

  assert.match(output, /No advances left to deduct\./);
});

test("drafts an advance, leaving out what wasn't given", async (t) => {
  const api = await books(t);
  const base = ["Ana", "--amount=100.00", "--tax-id=IVA_NOR"];

  const run = await runCommand(command("customer-advance:create"), base);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.deepEqual(api.received.at(-1)?.body, {
    amount: 10000,
    tax_id: "IVA_NOR",
    payment_method_id: "pay_1",
  });

  await runCommand(command("customer-advance:create"), [
    ...base,
    `--document-id=${QUOTE}`,
    "--sequence-id=2026",
    "--exemption-code=M07",
    "--retention-type-id=IRS_11_5",
  ]);

  assert.deepEqual(api.received.at(-1)?.body, {
    amount: 10000,
    tax_id: "IVA_NOR",
    exemption_code: "M07",
    payment_method_id: "pay_1",
    retention_type_id: "IRS_11_5",
    document_id: QUOTE,
    sequence_id: "seq_1",
  });
});

test("an advance needs its amount and tax with nobody to ask", async (t) => {
  const api = await books(t);
  const failure = async (...flags: string[]) =>
    (await runCommand(command("customer-advance:create"), ["Ana", ...flags]))
      .error?.message ?? "";

  assert.match(await failure("--tax-id=IVA_NOR"), /--amount/);
  assert.match(await failure("--amount=100.00"), /tax/);
  assert.match(await failure("--amount=100"), /cents/);
  assert.ok(!api.received.some(({ route }) => route.startsWith("POST")));
});

test("a person is asked, and told what comes next", async (t) => {
  await books(t);

  const { output } = await renderCommand(
    command("customer-advance:create"),
    ["Ana", "--tax-id=IVA_NOR"],
    { answers: { "Amount, without VAT": "100.00" } },
  );

  const text = output.replace(/[\s│]+/g, " ");

  assert.match(text, /Draft invoice receipt .* created, for €123\.00\./);
  assert.match(text, /document:finalize .* can deduct the advance/);
});

const LINE =
  '--line={"product_id":"p","name":"Bread","quantity":2,"unit_price":1000,"tax_id":"IVA_NOR"}';

test("an invoice deducts all that is left, or the amount given", async (t) => {
  const api = await books(t);
  const deducted = async (advance: string) => {
    const run = await runCommand(command("document:create"), [
      `--customer=${CUSTOMER}`,
      LINE,
      `--advance=${advance}`,
    ]);

    assert.equal(run.exitCode, 0, run.stderr);

    return (api.received.at(-1) as { body: { advances: unknown } }).body
      .advances;
  };

  assert.deepEqual(await deducted(ADVANCE), [
    { advance_id: ADVANCE, amount: 6000 },
  ]);

  const lists = () =>
    api.received.filter(({ route }) => route === `GET ${ADVANCES}`).length;
  const before = lists();

  assert.deepEqual(await deducted(`${ADVANCE}:12.50`), [
    { advance_id: ADVANCE, amount: 1250 },
  ]);
  assert.equal(lists(), before, "an amount given needs no looking up");
});

test("an advance that isn't there creates nothing", async (t) => {
  const api = await books(t);

  const run = await runCommand(command("document:create"), [
    `--customer=${CUSTOMER}`,
    LINE,
    "--advance=nope",
  ]);

  assert.equal(run.error?.code, "resource_not_found");
  assert.ok(!api.received.some(({ route }) => route.startsWith("POST")));
});

test("lines say whether they include VAT only when asked to", async (t) => {
  const api = await books(t);
  const sent = async (...flags: string[]) => {
    const run = await runCommand(command("document:create"), [
      `--customer=${CUSTOMER}`,
      LINE,
      LINE.replace("{", '{"price_includes_vat":false,'),
      '--line={"name":"Thank you"}',
      ...flags,
    ]);

    assert.equal(run.exitCode, 0, run.stderr);

    return (
      api.received.at(-1) as {
        body: { lines: { price_includes_vat?: boolean }[] };
      }
    ).body.lines.map((line) => line.price_includes_vat);
  };

  assert.deepEqual(await sent(), [undefined, false, undefined]);
  assert.deepEqual(await sent("--prices-include-vat=true"), [
    true,
    false,
    undefined,
  ]);
});
