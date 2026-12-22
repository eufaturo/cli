import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { renderCommand, runCommand } from "@laravel/baton/testing";
import { ConfigStore } from "../src/core/config-store.js";
import { apiDate, cents, today } from "../src/core/input.js";
import { account, command, fakeApi, page } from "./helpers/api.js";

const ID = "01macnzmcyskpkgatk64vep2yz";
const CUSTOMER = "01macnzk05rgq26wnea3hgh403";

const money = (in_cents: number) => ({
  type: "money",
  attributes: {
    in_cents,
    currency: "EUR",
    formatted: `€${(in_cents / 100).toFixed(2)}`,
  },
});

const invoice = {
  type: "documents",
  id: ID,
  attributes: {
    type: "invoice",
    status: "final",
    document_number: 3,
    sequence_number: "2026/3",
    total: money(2460),
    total_due: money(2460),
  },
  relationships: {
    lines: {
      data: [
        { type: "document_lines", id: "l1" },
        { type: "document_lines", id: "l2" },
      ],
    },
  },
};

const lines = [
  {
    type: "document_lines",
    id: "l1",
    attributes: {
      line_type: "product",
      name: "Bread",
      quantity: 2,
      total: money(2460),
    },
  },
  {
    type: "document_lines",
    id: "l2",
    attributes: { line_type: "note", name: "Thank you", quantity: null },
  },
];

const shown = { body: { data: invoice, included: lines } };

const sequences = page(
  { type: "sequences", id: "seq_1", attributes: { name: "2025" } },
  {
    type: "sequences",
    id: "seq_2",
    attributes: { name: "2026", is_default: true },
  },
);

const signIn = () =>
  new ConfigStore().save(account("cmp_1", "Padaria Central"));

test("creates a draft from the customer's own record", async (t) => {
  const api = await fakeApi(t, {
    [`GET /v1/customers/${CUSTOMER}`]: {
      body: {
        data: {
          type: "customers",
          id: CUSTOMER,
          attributes: { name: "Ana", language: "pt" },
          relationships: {
            priceGroup: { data: { type: "price_groups", id: "grp_1" } },
            currency: { data: { type: "currencies", id: "28" } },
            paymentMethod: { data: { type: "payment_methods", id: "pay_1" } },
          },
        },
      },
    },
    "GET /v1/sequences": sequences,
    "POST /v1/documents": { status: 201, body: { data: invoice } },
  });
  signIn();

  const run = await runCommand(command("document:create"), [
    `--customer=${CUSTOMER}`,
    '--line={"product_id":"p","name":"Bread","quantity":2,"unit_price":1000,"tax_id":"IVA_NOR"}',
    '--line={"name":"Thank you"}',
    "--date=2026-12-22",
  ]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.deepEqual(api.received.at(-1)?.body, {
    type: "invoice",
    sequence_id: "seq_2",
    date: "22/12/2026",
    customer: {
      id: CUSTOMER,
      price_group_id: "grp_1",
      currency_id: "28",
      payment_method_id: "pay_1",
      language: "pt",
    },
    lines: [
      {
        line_type: "product",
        product_id: "p",
        name: "Bread",
        quantity: 2,
        unit_price: 1000,
        tax_id: "IVA_NOR",
      },
      { line_type: "note", name: "Thank you" },
    ],
  });
});

test("--data is the request, and flags win over it", async (t) => {
  const api = await fakeApi(t, {
    "POST /v1/documents": { status: 201, body: { data: invoice } },
  });
  signIn();

  const data = {
    type: "quote",
    sequence_id: "seq_9",
    date: "01/12/2026",
    customer: { id: "c" },
    lines: [{ line_type: "note", name: "Hi" }],
    commitment_number: "77",
  };

  const run = await runCommand(command("document:create"), [
    `--data=${JSON.stringify(data)}`,
    "--type=proforma",
  ]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.deepEqual(api.received[0]?.body, { ...data, type: "proforma" });
});

test("finalizing needs a yes, or --force", async (t) => {
  const FINALIZE = `POST /v1/documents/${ID}/finalize`;
  const api = await fakeApi(t, {
    [`GET /v1/documents/${ID}`]: shown,
    [FINALIZE]: { status: 201, body: { data: invoice } },
  });
  signIn();

  const refused = await runCommand(command("document:finalize"), [ID]);

  assert.equal(refused.error?.code, "force_required");
  assert.ok(!api.received.some(({ route }) => route === FINALIZE));

  const run = await runCommand(command("document:finalize"), [
    ID,
    "--force",
    "--late-invoice-confirmed",
  ]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.deepEqual(api.received.at(-1)?.body, { late_invoice_confirmed: true });
});

test("paying defaults to all that is due, and says what it will issue", async (t) => {
  const api = await fakeApi(t, {
    [`GET /v1/documents/${ID}`]: shown,
    "GET /v1/payment-methods": page({
      type: "payment_methods",
      id: "pay_1",
      attributes: { name: "Dinheiro", is_default: true },
    }),
    "GET /v1/sequences": sequences,
    [`POST /v1/documents/${ID}/pay`]: {
      status: 201,
      body: {
        data: {
          type: "documents",
          id: "r",
          attributes: { type: "receipt", sequence_number: "2026/1" },
        },
      },
    },
  });
  signIn();

  const paid = await renderCommand(
    command("document:pay"),
    [ID, "--date=2026-12-22"],
    {
      answers: {
        [`Issue a receipt for 24.60 EUR on invoice 2026/3 \`${ID}\`? This can't be undone.`]: true,
      },
    },
  );

  assert.equal(paid.exitCode, 0, paid.output + paid.stderr);
  assert.match(paid.output, /Receipt 2026\/1/);
  assert.deepEqual(api.received.at(-1)?.body, {
    sequence_id: "seq_2",
    date: "22/12/2026",
    payments: [{ payment_method_id: "pay_1", amount: 2460 }],
  });

  const bare = await runCommand(command("document:pay"), [
    ID,
    "--amount=2460",
    "--force",
  ]);

  assert.equal(bare.error?.code, "invalid_input");
});

test("a credit note takes every product line, or part of one", async (t) => {
  const api = await fakeApi(t, {
    [`GET /v1/documents/${ID}`]: shown,
    "GET /v1/sequences": sequences,
    [`POST /v1/documents/${ID}/credit-note`]: {
      status: 201,
      body: { data: { ...invoice, id: "n" } },
    },
  });
  signIn();

  const linesSent = () =>
    (api.received.at(-1)?.body as { lines?: unknown } | undefined)?.lines;

  await runCommand(command("document:credit-note"), [ID, "--all"]);
  assert.deepEqual(linesSent(), [{ source_line_id: "l1", quantity: 2 }]);

  await runCommand(command("document:credit-note"), [ID, "--line=l1:0.5"]);
  assert.deepEqual(linesSent(), [{ source_line_id: "l1", quantity: 0.5 }]);

  const wrong = await runCommand(command("document:credit-note"), [
    ID,
    "--line=l2",
  ]);

  assert.equal(wrong.error?.code, "resource_not_found");
});

test("downloads the PDF without sending the key, and never over a file", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "eufaturo-pdf-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));

  const routes = {
    [`GET /v1/documents/${ID}/download`]: {},
    "GET /signed.pdf": { body: "%PDF-1.7" },
  } as Parameters<typeof fakeApi>[1];
  const api = await fakeApi(t, routes);

  routes[`GET /v1/documents/${ID}/download`] = {
    body: {
      data: {
        id: ID,
        attributes: {
          status: "ready",
          url: `${api.url}/signed.pdf`,
          filename: "FT.pdf",
        },
      },
    },
  };
  signIn();

  const path = join(folder, "FT.pdf");
  const run = await runCommand(command("document:download"), [
    ID,
    `--output=${path}`,
  ]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(readFileSync(path, "utf8"), "%PDF-1.7");
  assert.equal(api.received.at(-1)?.authorization, undefined);

  const again = await runCommand(command("document:download"), [
    ID,
    `--output=${path}`,
  ]);

  assert.equal(again.error?.code, "invalid_input");
  assert.ok(existsSync(path));
});

test("a PDF still being made says to come back", async (t) => {
  await fakeApi(t, {
    [`GET /v1/documents/${ID}/download`]: {
      status: 202,
      body: { data: { id: ID, attributes: { status: "generating" } } },
    },
  });
  signIn();

  const run = await runCommand(command("document:download"), [ID, "--wait=0"]);

  assert.equal(run.error?.code, "download_not_ready");
});

test("shows a document's lines, and lists by type and status", async (t) => {
  const api = await fakeApi(t, {
    [`GET /v1/documents/${ID}`]: shown,
    "GET /v1/documents": page(invoice),
  });
  signIn();

  const details = await renderCommand(command("document:get"), [ID]);

  assert.match(details.output, /Invoice 2026\/3/);
  assert.match(details.output, /2 × Bread, €24\.60/);

  await runCommand(command("document:list"), [
    "--type=invoice",
    "--status=final",
  ]);
  assert.partialDeepStrictEqual(api.received.at(-1)?.query, {
    "types[]": "invoice",
    "statuses[]": "final",
  });
});

test("dates and amounts are read without guessing", () => {
  assert.equal(apiDate("2026-12-31"), "31/12/2026");
  assert.equal(apiDate("31/12/2026"), "31/12/2026");
  assert.throws(() => apiDate("12-31-2026"));
  assert.equal(cents("12.50"), 1250);
  assert.equal(cents("0,05"), 5);
  assert.throws(() => cents("12"));
  assert.equal(today(new Date("2026-07-01T23:30:00Z")), "2026-07-02");
});
