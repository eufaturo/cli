import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { renderCommand, runCommand } from "@laravel/baton/testing";
import { ConfigStore } from "../src/core/config-store.js";
import { account, command, fakeApi, page } from "./helpers/api.js";
import { bodyOf, fieldAt, hasOperation } from "./helpers/schema.js";

const PRODUCT = "01macnzkcn7xwnafxnj2g15wsx";
const SMALL = "01macnzkcn7xwnafxnj2g15ws1";
const LARGE = "01macnzkcn7xwnafxnj2g15ws2";
const RETAIL = "01macnzjgfrbp1g4xkr0k0ygyx";
const WHOLESALE = "01macnzjgfrbp1g4xkr0k0ygyw";

const money = (in_cents: number) => ({
  type: "money",
  attributes: { in_cents, formatted: `€${(in_cents / 100).toFixed(2)}` },
});

const price = (id: string, cents: number, compare: number | null = null) => ({
  price_group_id: id,
  price_group: id === RETAIL ? "Retail" : "Wholesale",
  is_default: id === RETAIL,
  price: money(cents),
  compare_price: compare === null ? null : money(compare),
});

const variant = (
  id: string,
  name: string,
  prices: ReturnType<typeof price>[] | undefined,
) => ({
  type: "product_variants",
  id,
  attributes: { name, sku: null, barcode: null, prices },
});

const groups = page(
  { type: "price_groups", id: WHOLESALE, attributes: { name: "Wholesale" } },
  {
    type: "price_groups",
    id: RETAIL,
    attributes: { name: "Retail", is_default: true },
  },
);

async function shop(
  t: TestContext,
  variants: ReturnType<typeof variant>[],
  prices_include_vat = false,
  replies: Parameters<typeof fakeApi>[1] = {},
) {
  const product = {
    type: "products",
    id: PRODUCT,
    attributes: { name: "Mug", code: "P-5", prices_include_vat },
    relationships: {
      variants: { data: variants.map(({ type, id }) => ({ type, id })) },
    },
  };

  const api = await fakeApi(t, {
    "GET /v1/products": page(product),
    [`GET /v1/products/${PRODUCT}`]: {
      body: { data: product, included: variants },
    },
    "GET /v1/price-groups": groups,
    "POST /v1/products": { status: 201, body: { data: product } },
    ...Object.fromEntries(
      variants.map(({ id, attributes }) => [
        `PATCH /v1/products/${id}/prices`,
        {
          body: {
            data: variant(id, attributes.name, [
              price(RETAIL, 1250),
              price(WHOLESALE, 900),
            ]),
          },
        },
      ]),
    ),
    ...replies,
  });

  new ConfigStore().save(account("cmp_1", "Padaria Central"));

  return api;
}

test("the API takes prices by variant", () => {
  const address = "/v1/products/{}/prices";

  assert.ok(hasOperation(address, "patch"));
  assert.ok(fieldAt(bodyOf(address, "patch"), "prices"));
});

test("setting a price keeps the ones in other groups", async (t) => {
  const api = await shop(t, [
    variant(SMALL, "Mug", [price(RETAIL, 1000, 1500), price(WHOLESALE, 900)]),
  ]);

  const run = await runCommand(command("product:price"), [
    "Mug",
    "--price=12.50",
  ]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(
    api.received.at(-1)?.route,
    `PATCH /v1/products/${SMALL}/prices`,
  );
  assert.deepEqual(api.received.at(-1)?.body, {
    prices: [
      { price_group_id: WHOLESALE, price: 900, compare_price: null },
      { price_group_id: RETAIL, price: 1250, compare_price: 1500 },
    ],
  });
});

test("the price before a discount is set, and taken away with an empty value", async (t) => {
  const api = await shop(t, [variant(SMALL, "Mug", [price(RETAIL, 1, 2)])]);
  const sent = async (flag: string) => {
    const run = await runCommand(command("product:price"), [
      "Mug",
      "--price=12.50",
      "--price-group-id=retail",
      flag,
    ]);

    assert.equal(run.exitCode, 0, run.stderr);

    return (api.received.at(-1) as { body: { prices: object[] } }).body.prices;
  };

  assert.deepEqual(await sent("--compare-price=15.00"), [
    { price_group_id: RETAIL, price: 1250, compare_price: 1500 },
  ]);
  assert.deepEqual(await sent("--compare-price="), [
    { price_group_id: RETAIL, price: 1250, compare_price: null },
  ]);
});

test("nothing is sent when the prices it has are unknown, or the new one is unclear", async (t) => {
  const api = await shop(t, [variant(SMALL, "Mug", undefined)]);
  const failure = async (...flags: string[]) =>
    (await runCommand(command("product:price"), ["Mug", ...flags])).error?.code;

  assert.equal(await failure("--price=12.50"), "unreadable_response");
  assert.equal(await failure("--price=1250"), "invalid_input");
  assert.ok(!api.received.some(({ route }) => route.startsWith("PATCH")));
});

test("a price is needed with nobody to ask, and so is the variant", async (t) => {
  await shop(t, [variant(SMALL, "S", []), variant(LARGE, "L", [])]);

  const which = await runCommand(command("product:price"), [
    "Mug",
    "--price=12.50",
  ]);

  assert.match(which.error?.message ?? "", /Pass one with --variant: S, L/);

  const run = await runCommand(command("product:price"), [
    "Mug",
    "--variant=L",
  ]);

  assert.match(run.error?.message ?? "", /--price/);
});

test("a person is asked for the price the way the product keeps it", async (t) => {
  await shop(t, [variant(SMALL, "S", []), variant(LARGE, "L", [])], true);

  const shown = await renderCommand(command("product:price"), ["Mug"], {
    answers: { Variants: [LARGE], "Price, with VAT": "12.50" },
  });

  assert.match(
    shown.output,
    /Price of `?Mug, L`? in `?Retail`? set to €12\.50, with VAT\./,
  );
});

test("a product is created with its price in the default group", async (t) => {
  const api = await shop(t, []);

  const run = await runCommand(command("product:create"), [
    "--name=Mug",
    "--code=P-5",
    "--tax-id=IVA_NOR",
    "--unit-id=un",
    "--price=12.50",
    "--prices-include-vat=true",
  ]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.deepEqual(api.received.at(-1)?.body, {
    name: "Mug",
    code: "P-5",
    type: "product",
    tax_id: "IVA_NOR",
    unit_id: "un",
    prices: [{ price_group_id: RETAIL, price: 1250 }],
    prices_include_vat: true,
  });
});

test("a product shows its prices", async (t) => {
  await shop(t, [
    variant(SMALL, "Mug", [price(RETAIL, 1250), price(WHOLESALE, 900)]),
  ]);

  const one = await renderCommand(command("product:get"), ["Mug"]);

  assert.match(one.output, /Retail €12\.50, Wholesale €9\.00/);
  assert.match(one.output, /Prices include VAT\n│ {2}No/);
});

test("each variant shows its own", async (t) => {
  await shop(t, [
    variant(SMALL, "S", [price(RETAIL, 1000)]),
    variant(LARGE, "L", [price(RETAIL, 1250)]),
  ]);

  const { output } = await renderCommand(command("product:get"), ["Mug"]);

  assert.match(output, /S: Retail €10\.00/);
  assert.match(output, /L: Retail €12\.50/);
  assert.doesNotMatch(output, /│ {2}Price\n/);
});

const pricesSent = (api: Awaited<ReturnType<typeof shop>>) =>
  api.received
    .filter(({ route }) => route.startsWith("PATCH"))
    .map(({ route, body }) => [
      route.split("/")[3],
      (
        body as { prices: { price_group_id: string; price: number }[] }
      ).prices.map(({ price_group_id, price }) => [price_group_id, price]),
    ]);

test("one price is set on several variants, each keeping its others", async (t) => {
  const variants = [
    variant(SMALL, "S", [price(RETAIL, 1000), price(WHOLESALE, 800)]),
    variant(LARGE, "L", [price(RETAIL, 1100)]),
  ];
  const both = [
    [
      SMALL,
      [
        [WHOLESALE, 800],
        [RETAIL, 1250],
      ],
    ],
    [LARGE, [[RETAIL, 1250]]],
  ];

  for (const flags of [["--all-variants"], ["--variant=L", "--variant=S"]]) {
    const api = await shop(t, variants);
    const run = await runCommand(command("product:price"), [
      "Mug",
      "--price=12.50",
      ...flags,
    ]);

    assert.equal(run.exitCode, 0, run.stderr);
    assert.equal((run.json as unknown[]).length, 2);
    assert.deepEqual(pricesSent(api), both);
  }

  const shown = await renderCommand(
    command("product:price"),
    ["Mug", "--price=12.50"],
    { answers: { Variants: [SMALL, LARGE] } },
  );

  assert.match(shown.output, /Price of `Mug, S` in `Retail` set to €12\.50/);
  assert.match(shown.output, /Price of `Mug, L` in `Retail` set to €12\.50/);
});

test("a failure halfway says which variants were already changed", async (t) => {
  await shop(t, [variant(SMALL, "S", []), variant(LARGE, "L", [])], false, {
    [`PATCH /v1/products/${LARGE}/prices`]: {
      status: 403,
      body: { errors: [{ detail: "Not allowed." }] },
    },
  });

  const run = await runCommand(command("product:price"), [
    "Mug",
    "--all-variants",
    "--price=12.50",
  ]);

  assert.notEqual(run.exitCode, 0);
  assert.match(
    run.error?.message ?? "",
    /Could not change the price of Mug, L: .*Already changed: Mug, S\./,
  );
});

test("a price is removed from a group, and the others stay", async (t) => {
  const variants = [
    variant(SMALL, "S", [price(RETAIL, 1000, 1500), price(WHOLESALE, 800)]),
    variant(LARGE, "L", [price(RETAIL, 1100)]),
  ];
  const api = await shop(t, variants);
  const remove = command("product:remove-price");
  const wholesale = ["Mug", "--all-variants", "--price-group-id=wholesale"];

  const unconfirmed = await runCommand(remove, wholesale);

  assert.equal(unconfirmed.error?.code, "force_required");
  assert.deepEqual(pricesSent(api), []);

  const run = await runCommand(remove, [...wholesale, "--force"]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.deepEqual(pricesSent(api), [[SMALL, [[RETAIL, 1000]]]]);
  assert.deepEqual(api.received.at(-1)?.body, {
    prices: [{ price_group_id: RETAIL, price: 1000, compare_price: 1500 }],
  });

  const nowhere = await runCommand(remove, [
    "Mug",
    "--variant=L",
    "--price-group-id=Wholesale",
    "--force",
  ]);

  assert.equal(nowhere.error?.code, "resource_not_found");

  const which = await runCommand(remove, ["Mug", "--variant=L", "--force"]);

  assert.match(which.error?.message ?? "", /--price-group-id/);
});

test("a person is told the cost goes with the price in the default group", async (t) => {
  const api = await shop(t, [variant(SMALL, "Mug", [price(RETAIL, 1000)])]);

  const shown = await renderCommand(command("product:remove-price"), ["Mug"], {
    answers: {
      "Price group": RETAIL,
      "Remove price of `Mug` from `Retail`?": true,
    },
  });

  assert.equal(shown.exitCode, 0, shown.output + shown.stderr);
  assert.match(shown.output, /default price group/);
  assert.match(shown.output, /Price of `Mug` removed from `Retail`\./);
  assert.deepEqual(pricesSent(api), [[SMALL, []]]);
});
