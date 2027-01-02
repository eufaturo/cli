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
  assert.match(
    refused.error?.message ?? "",
    /in Padaria Central \(Production\)\? This can't be undone\. Pass --force/,
  );

  const sandbox = account("cmp_2", "Padaria Central (Training)");

  assert.match(refused.error?.message ?? "", /^Finalize invoice 2026\/3 /);

  new ConfigStore().save({ ...sandbox, environment: "test" });

  const training = await runCommand(command("document:finalize"), [ID]);

  assert.match(training.error?.message ?? "", /\(Training\) \(Sandbox\)\?/);

  process.env.EUFATURO_API_KEY = "ek_test_env";

  const keyed = await runCommand(command("document:finalize"), [ID]);

  assert.match(
    keyed.error?.message ?? "",
    /the company of EUFATURO_API_KEY \(Sandbox\)\?/,
  );
  delete process.env.EUFATURO_API_KEY;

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
        [`Issue a receipt for 24.60 EUR on invoice 2026/3 \`${ID}\` in \`Padaria Central\` (Production)? This can't be undone.`]: true,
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

test("a note leaves out the deposit on drink containers, which follows the drinks", async (t) => {
  const line = (id: string, attributes: Record<string, unknown>) => ({
    type: "document_lines",
    id,
    attributes: { line_type: "product", ...attributes },
  });
  const drinks = [
    line("water", { name: "Water", quantity: 6, is_container_deposit: false }),
    line("volta", { name: "Deposit", quantity: 6, is_container_deposit: true }),
  ];

  for (const kind of ["credit", "debit"]) {
    const api = await fakeApi(t, {
      [`GET /v1/documents/${ID}`]: {
        body: {
          data: {
            ...invoice,
            relationships: {
              ...invoice.relationships,
              lines: { data: drinks.map(({ type, id }) => ({ type, id })) },
            },
          },
          included: drinks,
        },
      },
      "GET /v1/sequences": sequences,
      [`POST /v1/documents/${ID}/${kind}-note`]: {
        status: 201,
        body: { data: { ...invoice, id: "n" } },
      },
    });
    signIn();

    const run = await runCommand(command(`document:${kind}-note`), [
      ID,
      "--all",
    ]);

    assert.equal(run.exitCode, 0, run.stderr);
    assert.deepEqual(
      (api.received.at(-1)?.body as { lines?: unknown } | undefined)?.lines,
      [{ source_line_id: "water", quantity: 6 }],
    );
  }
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

test("cancelling asks for a reason, then for a yes", async (t) => {
  const api = await fakeApi(t, {
    [`GET /v1/documents/${ID}`]: shown,
    [`POST /v1/documents/${ID}/cancel`]: {
      status: 201,
      body: { data: invoice },
    },
  });
  signIn();

  const unsaid = await runCommand(command("document:cancel"), [ID, "--force"]);

  assert.equal(unsaid.exitCode, 5);

  const unforced = await runCommand(command("document:cancel"), [
    ID,
    "--reason=Issued twice",
  ]);

  assert.equal(unforced.error?.code, "force_required");
  assert.ok(!api.received.some(({ route }) => route.startsWith("POST")));

  const cancelled = await renderCommand(command("document:cancel"), [ID], {
    answers: {
      Reason: "Issued twice",
      [`Cancel invoice 2026/3 \`${ID}\` in \`Padaria Central\` (Production)? This can't be undone.`]: true,
    },
  });

  assert.equal(cancelled.exitCode, 0, cancelled.output);
  assert.match(cancelled.output, /Invoice 2026\/3 .* cancelled\./);
  assert.deepEqual(api.received.at(-1)?.body, { reason: "Issued twice" });
});

test("a person picks the document and the lines to correct", async (t) => {
  const api = await fakeApi(t, {
    "GET /v1/documents": page(invoice),
    [`GET /v1/documents/${ID}`]: shown,
    "GET /v1/sequences": sequences,
    [`POST /v1/documents/${ID}/debit-note`]: {
      status: 201,
      body: { data: { ...invoice, id: "n" } },
    },
  });
  signIn();

  const unsaid = await runCommand(command("document:debit-note"), [ID]);

  assert.match(unsaid.error?.message ?? "", /--line or --all/);

  const drafted = await renderCommand(command("document:debit-note"), [], {
    answers: { Document: 0, "Lines to correct": ["l1"] },
  });

  assert.equal(drafted.exitCode, 0, drafted.output);
  assert.match(drafted.output, /Draft debit note `?n`? created\./);
  assert.partialDeepStrictEqual(api.received.at(-1)?.body, {
    lines: [{ source_line_id: "l1", quantity: 2 }],
  });
});

test("a person builds a document line by line", async (t) => {
  const api = await fakeApi(t, {
    "GET /v1/customers": page({
      type: "customers",
      id: CUSTOMER,
      attributes: { name: "Ana" },
    }),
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
    "GET /v1/products": page({
      type: "products",
      id: "prd_1",
      attributes: { name: "Bread", prices_include_vat: true },
    }),
    "GET /v1/taxes": page({
      type: "taxes",
      id: "1",
      attributes: { name: "Taxa Normal" },
    }),
    "GET /v1/sequences": sequences,
    "POST /v1/documents": { status: 201, body: { data: invoice } },
  });
  signIn();

  const make = (priceLabel: string, ...flags: string[]) =>
    renderCommand(command("document:create"), flags, {
      answers: {
        Type: "quote",
        Customer: 0,
        Product: 0,
        Quantity: "1,5",
        [priceLabel]: "12.50",
        Tax: 0,
        "Add another line?": false,
      },
    });

  // As the product's own price is kept.
  const made = await make("Unit price, with VAT");

  assert.equal(made.exitCode, 0, made.output);
  assert.partialDeepStrictEqual(api.received.at(-1)?.body, {
    type: "quote",
    lines: [
      {
        line_type: "product",
        product_id: "prd_1",
        name: "Bread",
        quantity: 1.5,
        unit_price: 1250,
        price_includes_vat: true,
        tax_id: "1",
      },
    ],
  });

  const without = await make(
    "Unit price, without VAT",
    "--prices-include-vat=false",
  );

  assert.equal(without.exitCode, 0, without.output);
  assert.partialDeepStrictEqual(api.received.at(-1)?.body, {
    lines: [{ price_includes_vat: false }],
  });

  const lineless = await runCommand(command("document:create"), [
    `--customer=${CUSTOMER}`,
  ]);

  assert.match(lineless.error?.message ?? "", /--line/);
});

test("lists the documents related to one", async (t) => {
  await fakeApi(t, {
    [`GET /v1/documents/${ID}/related`]: page({
      ...invoice,
      id: "r",
      attributes: { type: "receipt", document_number: 1 },
    }),
  });
  signIn();

  const run = await runCommand(command("document:related"), [ID]);

  assert.partialDeepStrictEqual(run.json, [{ id: "r", type: "receipt" }]);
});

test("a document with nothing due is not paid again", async (t) => {
  await fakeApi(t, {
    [`GET /v1/documents/${ID}`]: {
      body: {
        data: {
          ...invoice,
          attributes: { ...invoice.attributes, total_due: money(0) },
        },
      },
    },
  });
  signIn();

  const run = await runCommand(command("document:pay"), [ID, "--force"]);

  assert.match(run.error?.message ?? "", /nothing left to pay/);
});

test("an invoice receipt says how it was paid, for its whole total", async (t) => {
  const draft = { ...invoice, attributes: { ...invoice.attributes } };
  const api = await fakeApi(t, {
    "POST /v1/documents": { status: 201, body: { data: draft } },
    [`PATCH /v1/documents/${ID}`]: { body: { data: draft } },
    "GET /v1/payment-methods": page(
      { type: "payment_methods", id: "cash", attributes: { name: "Cash" } },
      {
        type: "payment_methods",
        id: "card",
        attributes: { name: "Card", is_default: true },
      },
    ),
  });
  signIn();

  const data = {
    sequence_id: "s",
    customer: { id: "c" },
    lines: [{ line_type: "note", name: "Hi" }],
  };
  const make = (...argv: string[]) =>
    runCommand(command("document:create"), [
      `--data=${JSON.stringify(data)}`,
      ...argv,
    ]);

  const run = await make("--type=invoice_receipt");

  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(api.received.at(-1)?.route, `PATCH /v1/documents/${ID}`);
  assert.deepEqual(api.received.at(-1)?.body, {
    payment_methods: [{ payment_method_id: "card", amount: 2460 }],
  });

  await make("--type=invoice_receipt", "--payment-method-id=Cash");
  assert.deepEqual(api.received.at(-1)?.body, {
    payment_methods: [{ payment_method_id: "cash", amount: 2460 }],
  });

  const sent = api.received.length;
  const refused = await make("--type=invoice", "--payment-method-id=Cash");

  assert.equal(refused.error?.code, "invalid_input");
  assert.equal(api.received.length, sent);
});

test("a credit note gives back an advance, or part of it", async (t) => {
  const line = (id: string, attributes: Record<string, unknown>) => ({
    type: "document_lines",
    id,
    attributes: { line_type: "product", quantity: 1, ...attributes },
  });
  const items = [
    line("work", { name: "Work", advance_id: null }),
    line("less", {
      name: "Advance 2026/1",
      advance_id: "adv_1",
      total_without_tax: money(-10000),
    }),
  ];
  const note = { status: 201, body: { data: { ...invoice, id: "n" } } };
  const api = await fakeApi(t, {
    [`GET /v1/documents/${ID}`]: {
      body: {
        data: {
          ...invoice,
          relationships: {
            lines: { data: items.map(({ type, id }) => ({ type, id })) },
          },
        },
        included: items,
      },
    },
    "GET /v1/sequences": sequences,
    [`POST /v1/documents/${ID}/credit-note`]: note,
    [`POST /v1/documents/${ID}/debit-note`]: note,
  });
  signIn();

  const linesSent = () =>
    (api.received.at(-1)?.body as { lines?: unknown } | undefined)?.lines;
  const sent = async (kind: string, ...flags: string[]) => {
    const run = await runCommand(command(`document:${kind}-note`), [
      ID,
      ...flags,
    ]);

    assert.equal(run.exitCode, 0, run.stderr);

    return linesSent();
  };
  const work = { source_line_id: "work", quantity: 1 };
  const whole = { source_line_id: "less", quantity: 1 };
  const part = { source_line_id: "less", amount: 3000 };

  assert.deepEqual(await sent("credit", "--advance=adv_1:30.00"), [part]);
  assert.deepEqual(await sent("credit", "--advance=less:30,00"), [part]);
  assert.deepEqual(await sent("credit", "--advance=adv_1"), [whole]);
  assert.deepEqual(
    await sent("credit", "--line=work", "--advance=adv_1:30.00"),
    [work, part],
  );
  assert.deepEqual(await sent("credit", "--all"), [work, whole]);
  assert.deepEqual(await sent("debit", "--all"), [work]);

  for (const [flag, code] of [
    ["--advance=work:30.00", "resource_not_found"],
    ["--advance=adv_1:3000", "invalid_input"],
  ] as const) {
    const refused = await runCommand(command("document:credit-note"), [
      ID,
      flag,
    ]);

    assert.equal(refused.error?.code, code);
  }

  for (const [amount, line] of [
    ["30.00", part],
    ["100.00", whole],
  ] as const) {
    const asked = await renderCommand(command("document:credit-note"), [ID], {
      answers: {
        "Lines to correct": ["work", "less"],
        "How much of Advance 2026/1 to give back": amount,
      },
    });

    assert.equal(asked.exitCode, 0, asked.output + asked.stderr);
    assert.match(asked.output, /Draft credit note `n` created\./);
    assert.deepEqual(linesSent(), [work, line]);
  }
});
