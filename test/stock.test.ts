import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { renderCommand, runCommand } from "@laravel/baton/testing";
import { ConfigStore } from "../src/core/config-store.js";
import { account, command, fakeApi, page } from "./helpers/api.js";

const PRODUCT = "01macnzkcn7xwnafxnj2g15wsx";
const SMALL = "01macnzkcn7xwnafxnj2g15ws1";
const LARGE = "01macnzkcn7xwnafxnj2g15ws2";
const LISBON = "01mafrabzrgytr8zwp9a7tvnth";
const SHOP = "01mafrabzrgytr8zwp9a7tvnt2";

const variant = (id: string, name: string, sku: string) => ({
  type: "product_variants",
  id,
  attributes: { name, sku, barcode: null },
});

const movement = {
  body: {
    data: { type: "stocks", id: "m1", attributes: { type: "in", quantity: 2 } },
  },
};

type Variant = ReturnType<typeof variant>;

const shop = (t: TestContext, ...variants: Variant[]) => shopWith(t, variants);

async function shopWith(
  t: TestContext,
  variants: Variant[],
  adjusted: object = movement,
) {
  const product = {
    type: "products",
    id: PRODUCT,
    attributes: { name: "Mug", code: "P-5" },
    relationships: {
      variants: { data: variants.map(({ type, id }) => ({ type, id })) },
    },
  };
  const stock = `/v1/products/${variants[0]?.id}/stock`;

  const api = await fakeApi(t, {
    "GET /v1/products": page(product),
    [`GET /v1/products/${PRODUCT}`]: {
      body: { data: product, included: variants },
    },
    "GET /v1/warehouses": page({
      type: "locations",
      id: LISBON,
      attributes: {
        name: "Lisbon",
        address: {
          type: "addresses",
          id: "a1",
          attributes: { address_line1: "Rua A 1", city: "Lisboa" },
        },
      },
    }),
    [`GET ${stock}/balance`]: {
      body: {
        data: [
          {
            location: { id: SHOP, name: "Shop" },
            in_stock: true,
            quantity_in: 10,
            quantity_out: 2.5,
            quantity_in_stock: 7.5,
          },
        ],
      },
    },
    [`GET ${stock}/movements`]: page(movement.body.data),
    [`POST ${stock}/movements`]: movement,
    [`POST ${stock}/movements/transfer`]: movement,
    [`POST ${stock}/movements/adjust`]: adjusted,
  });

  new ConfigStore().save(account("c1", "Padaria"));

  return {
    sent: () => {
      const last = api.received.at(-1);

      return [last?.route.replace(stock, ""), last?.body];
    },
  };
}

test("adds, removes, moves and sets the stock of a product with one variant", async (t) => {
  const { sent } = await shop(t, variant(SMALL, "Default", "MUG"));

  await runCommand(command("stock:add"), [
    "P-5",
    "--location-id=lisbon",
    "--quantity=2.5",
    "--observation=Delivery",
  ]);
  assert.deepEqual(sent(), [
    "POST /movements",
    {
      type: "in",
      location_id: LISBON,
      quantity: 2.5,
      observation: "Delivery",
    },
  ]);

  await runCommand(command("stock:remove"), [
    "Mug",
    "--location-id=Lisbon",
    "--quantity=2",
  ]);
  assert.deepEqual(sent(), [
    "POST /movements",
    { type: "out", location_id: LISBON, quantity: 2 },
  ]);

  // A store is not in the list of warehouses, only where the product has stock.
  await runCommand(command("stock:transfer"), [
    "Mug",
    "--from-location-id=Shop",
    "--to-location-id=Lisbon",
    "--quantity=1",
  ]);
  assert.deepEqual(sent(), [
    "POST /movements/transfer",
    { from_location_id: SHOP, to_location_id: LISBON, quantity: 1 },
  ]);

  await runCommand(command("stock:adjust"), [
    "Mug",
    `--location-id=${SHOP}`,
    "--counted-quantity=0",
  ]);
  assert.deepEqual(sent(), [
    "POST /movements/adjust",
    { location_id: SHOP, counted_quantity: 0 },
  ]);
});

test("a count that matches the stock changes nothing, and is no error", async (t) => {
  await shopWith(t, [variant(SMALL, "Default", "MUG")], {
    body: { data: null },
  });

  const argv = ["Mug", `--location-id=${SHOP}`, "--counted-quantity=7.5"];
  const run = await runCommand(command("stock:adjust"), argv);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(run.json, null);

  const shown = await renderCommand(command("stock:adjust"), argv);

  assert.match(shown.output, /Stock of `Mug` at `Shop` was already 7\.5\./);
});

test("asks a person for what is missing", async (t) => {
  await shop(t, variant(SMALL, "S", "M-S"), variant(LARGE, "L", "M-L"));

  const shown = await renderCommand(command("stock:add"), ["Mug"], {
    answers: { Variant: SMALL, Location: SHOP, Quantity: "3" },
  });

  assert.match(shown.output, /3 of `Mug, S` added to `Shop`\./);
  assert.deepEqual(shown.unasked, []);

  const removed = await renderCommand(command("stock:remove"), ["Mug"], {
    answers: { Variant: SMALL, Location: LISBON, Quantity: "1.5" },
  });

  assert.match(removed.output, /1\.5 of `Mug, S` removed from `Lisbon`\./);
});

test("shows what is in each place", async (t) => {
  await shop(t, variant(SMALL, "Default", "MUG"));

  const { output } = await renderCommand(command("stock:balance"), ["Mug"]);

  assert.match(output, /Shop\s+│\s+7\.5 \(10 in, 2\.5 out\)/);

  const { json } = await runCommand(command("stock:list"), ["--product=Mug"]);

  assert.equal((json as { id: string }[])[0]?.id, "m1");
});

test("needs to be told which variant and where, with nobody to ask", async (t) => {
  await shop(t, variant(SMALL, "S", "M-S"), variant(LARGE, "L", "M-L"));

  const failed = async (id: string, ...argv: string[]) =>
    (await runCommand(command(id), argv)).error;

  const many = await failed("stock:balance", "Mug");

  assert.equal(many?.code, "invalid_input");
  assert.match(many?.message ?? "", /--variant: S, L\./);

  const balance = await runCommand(command("stock:balance"), [
    "Mug",
    "--variant=m-s",
  ]);

  assert.equal(balance.exitCode, 0);

  const add = ["stock:add", "Mug", "--variant=S"] as const;

  assert.match((await failed(...add))?.message ?? "", /--location-id/);
  assert.equal(
    (await failed(...add, "--location-id=Porto", "--quantity=1"))?.code,
    "resource_not_found",
  );
  assert.match(
    (await failed(...add, "--location-id=Lisbon"))?.message ?? "",
    /--quantity/,
  );
  assert.equal(
    (
      await failed(
        "stock:transfer",
        "Mug",
        "--variant=S",
        "--from-location-id=Shop",
        "--to-location-id=Shop",
        "--quantity=1",
      )
    )?.code,
    "invalid_input",
  );
});

test("a product shows its variants, and a warehouse its address", async (t) => {
  await shop(t, variant(SMALL, "S", "M-S"), variant(LARGE, "L", "M-L"));

  const product = await renderCommand(command("product:get"), ["Mug"]);

  assert.match(product.output, /S \(M-S\)/);
  assert.match(product.output, /L \(M-L\)/);

  const { json } = await runCommand(command("warehouse:list"));

  assert.deepEqual((json as { address: unknown }[])[0]?.address, {
    id: "a1",
    address_line1: "Rua A 1",
    city: "Lisboa",
  });
});
