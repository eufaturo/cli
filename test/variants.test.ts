import assert from "node:assert/strict";
import { test } from "node:test";
import { inOrder, renderCommand, runCommand } from "@laravel/baton/testing";
import { ConfigStore } from "../src/core/config-store.js";
import { account, command, fakeApi, page } from "./helpers/api.js";
import { bodyOf, fieldAt, hasOperation } from "./helpers/schema.js";

const PRODUCT = "01macnzk05rgq26wnea3hgh403";
const LARGE = "01macnzjgfrbp1g4xkr0k0ygyx";
const PATH = `/v1/products/${PRODUCT}`;

const signIn = () => new ConfigStore().save(account("cmp_1", "Oficina"));

const size = {
  type: "product_options",
  id: "opt_size",
  attributes: {
    name: "Size",
    shared: false,
    values: [
      { id: "val_m", value: "M" },
      { id: "val_l", value: "L" },
    ],
  },
};

const colour = {
  type: "product_options",
  id: "opt_colour",
  attributes: {
    name: "Colour",
    shared: true,
    values: [
      { id: "val_red", value: "Red" },
      { id: "val_blue", value: "Blue" },
    ],
  },
};

const product = (...options: { type: string; id: string }[]) => ({
  body: {
    data: {
      type: "products",
      id: PRODUCT,
      attributes: { name: "Shirt", code: "SH" },
      relationships: {
        options: { data: options.map(({ type, id }) => ({ type, id })) },
      },
    },
    included: options,
  },
});

const large = {
  type: "product_variants",
  id: LARGE,
  attributes: {
    name: "L / Red",
    sku: "SH-L",
    barcode: null,
    is_default: false,
    option_values: [
      { option_id: "opt_size", name: "Size", value_id: "val_l", value: "L" },
      {
        option_id: "opt_colour",
        name: "Colour",
        value_id: "val_red",
        value: "Red",
      },
    ],
  },
};

const one = { body: { data: large } };

test("a script creates a variant from its options and price", async (t) => {
  const api = await fakeApi(t, {
    "GET /v1/price-groups": page({
      type: "price_groups",
      id: "grp",
      attributes: { name: "Retail", is_default: true },
    }),
    [`POST ${PATH}/variants`]: one,
  });
  signIn();

  const run = await runCommand(command("product-variant:create"), [
    PRODUCT,
    "--option=Size=L",
    "--option=Colour=Red, dark",
    "--sku=SH-L",
    "--weight=0,5",
    "--price=12.50",
  ]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.deepEqual(api.received.at(-1)?.body, {
    option_values: [
      { name: "Size", value: "L" },
      { name: "Colour", value: "Red, dark" },
    ],
    sku: "SH-L",
    prices: [{ price_group_id: "grp", price: 1250 }],
    weight: 0.5,
  });

  const wrong = await runCommand(command("product-variant:create"), [
    PRODUCT,
    "--option=L",
  ]);

  assert.match(wrong.error?.message ?? "", /Write it as Size=XL/);

  const missing = await runCommand(command("product-variant:create"), [
    PRODUCT,
  ]);

  assert.match(JSON.stringify(missing.error), /--option/);
});

test("a person is asked for each option the product has", async (t) => {
  const api = await fakeApi(t, {
    [`GET ${PATH}`]: product(size, colour),
    [`POST ${PATH}/variants`]: one,
  });
  signIn();

  const shown = await renderCommand(
    command("product-variant:create"),
    [PRODUCT],
    { answers: { Size: "XL", Colour: "Blue" } },
  );

  assert.equal(shown.exitCode, 0, shown.output);
  assert.match(shown.output, /Product variant `L \/ Red` created\./);
  assert.deepEqual(api.received.at(-1)?.body, {
    option_values: [
      { name: "Size", value: "XL" },
      { name: "Colour", value: "Blue" },
    ],
  });
});

test("asks for the options again when the API refuses them", async (t) => {
  const api = await fakeApi(t, {
    [`GET ${PATH}`]: product(size),
    [`POST ${PATH}/variants`]: [
      {
        status: 422,
        body: {
          errors: [
            {
              detail: "Another variant has these options.",
              source: { pointer: "/option_values" },
            },
          ],
        },
      },
      one,
    ],
  });
  signIn();

  const shown = await renderCommand(
    command("product-variant:create"),
    [PRODUCT],
    { answers: { Size: inOrder("M", "XL") } },
  );

  assert.equal(shown.exitCode, 0, shown.output);
  assert.deepEqual(api.received.at(-1)?.body, {
    option_values: [{ name: "Size", value: "XL" }],
  });
});

test("a product without options says how to add one", async (t) => {
  await fakeApi(t, { [`GET ${PATH}`]: product() });
  signIn();

  const shown = await renderCommand(command("product-variant:create"), [
    PRODUCT,
  ]);

  assert.notEqual(shown.exitCode, 0);
  assert.match(
    (shown.output + shown.stderr).replace(/[\s│]+/g, " "),
    /has no options\. Add one with `?eufaturo product-option:create/,
  );
});

test("changing one option sends the others along", async (t) => {
  const api = await fakeApi(t, {
    [`GET ${PATH}/variants`]: page(large),
    [`GET ${PATH}/variants/${LARGE}`]: one,
    [`PATCH ${PATH}/variants/${LARGE}`]: one,
  });
  signIn();

  const run = await runCommand(command("product-variant:update"), [
    PRODUCT,
    "SH-L",
    "--option=size=XL",
    "--default=true",
    "--force",
  ]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.deepEqual(api.received.at(-1)?.body, {
    option_values: [
      { name: "Colour", value: "Red" },
      { name: "size", value: "XL" },
    ],
    is_default: true,
  });
});

test("deleting a variant says whether it was only archived", async (t) => {
  const gone = (archived: boolean) => ({
    body: {
      data: {
        type: "product_variants",
        id: LARGE,
        attributes: { archived, deleted: !archived },
      },
    },
  });

  await fakeApi(t, {
    [`GET ${PATH}/variants/${LARGE}`]: one,
    [`DELETE ${PATH}/variants/${LARGE}`]: [gone(true), gone(false), gone(true)],
  });
  signIn();

  const remove = command("product-variant:delete");
  const answers = { "Delete product variant `L / Red`?": true };
  const used = await renderCommand(remove, [PRODUCT, LARGE], { answers });

  assert.match(used.output, /archived, as it was used\./);
  assert.match(used.output, /product-variant:unarchive/);

  const unused = await renderCommand(remove, [PRODUCT, LARGE], { answers });

  assert.match(unused.output, /Product variant `L \/ Red` deleted\./);
  assert.doesNotMatch(unused.output, /unarchive/);

  const refused = await runCommand(remove, [PRODUCT, LARGE]);

  assert.equal(refused.error?.code, "force_required");

  const { json } = await runCommand(remove, [PRODUCT, LARGE, "--force"]);

  assert.deepEqual(json, { id: LARGE, archived: true, deleted: false });
});

test("options are added, renamed and taken off a product", async (t) => {
  const api = await fakeApi(t, {
    "GET /v1/product-options": page(colour),
    [`GET ${PATH}`]: product(size),
    [`POST ${PATH}/options`]: { body: { data: size } },
    [`PATCH ${PATH}/options/opt_size`]: { body: { data: size } },
    [`PATCH ${PATH}/options/opt_size/values/val_l`]: { body: { data: size } },
    [`DELETE ${PATH}/options/opt_size`]: { body: { data: size } },
    [`DELETE ${PATH}/options/opt_size/values/val_l`]: { body: { data: size } },
  });
  signIn();

  const sent = async (id: string, ...args: string[]) => {
    const run = await runCommand(command(id), [PRODUCT, ...args]);

    assert.equal(run.exitCode, 0, run.stderr);

    const { route, body } = api.received.at(-1) ?? {};

    return [route, body];
  };

  assert.deepEqual(
    await sent("product-option:create", "--name=Size", "--value=M"),
    [`POST ${PATH}/options`, { name: "Size", value: "M" }],
  );
  assert.deepEqual(
    await sent("product-option:create", "--option-id=colour", "--value=Red"),
    [`POST ${PATH}/options`, { option_id: "opt_colour", value: "Red" }],
  );
  assert.deepEqual(
    await sent("product-option:update", "size", "--name=Bottle"),
    [`PATCH ${PATH}/options/opt_size`, { name: "Bottle" }],
  );
  assert.deepEqual(
    await sent("product-option-value:update", "Size", "l", "--name=Large"),
    [`PATCH ${PATH}/options/opt_size/values/val_l`, { value: "Large" }],
  );
  assert.deepEqual(
    (await sent("product-option:delete", "Size", "--force"))[0],
    `DELETE ${PATH}/options/opt_size`,
  );
  assert.deepEqual(
    (await sent("product-option-value:delete", "Size", "L", "--force"))[0],
    `DELETE ${PATH}/options/opt_size/values/val_l`,
  );

  const unknown = await runCommand(command("product-option:update"), [
    PRODUCT,
    "Weight",
    "--name=x",
  ]);

  assert.equal(unknown.error?.code, "resource_not_found");
});

test("lists a product's options, or the shared ones", async (t) => {
  await fakeApi(t, {
    "GET /v1/product-options": page(colour),
    [`GET ${PATH}`]: product(size),
  });
  signIn();

  const list = command("product-option:list");
  const own = await runCommand(list, [PRODUCT]);
  const shared = await runCommand(list);

  assert.match(JSON.stringify(own.json), /opt_size/);
  assert.match(JSON.stringify(shared.json), /opt_colour/);
});

test("sets the deposit on a product, or on one of its variants", async (t) => {
  const water = (containers: number, ...names: string[]) => {
    const variants = names.map((name, index) => ({
      type: "product_variants",
      id: `var_${index}`,
      attributes: { name, deposit_container_count: containers },
    }));

    return {
      body: {
        data: {
          type: "products",
          id: PRODUCT,
          attributes: { name: "Water" },
          relationships: {
            variants: { data: variants.map(({ type, id }) => ({ type, id })) },
          },
        },
        included: variants,
      },
    };
  };
  const saved = (containers: number) => ({
    body: {
      data: {
        type: "product_variants",
        id: "var_0",
        attributes: { name: "Water", deposit_container_count: containers },
      },
    },
  });
  const api = await fakeApi(t, {
    [`GET ${PATH}`]: [
      water(0, "Water"),
      water(1, "Water"),
      water(0, "Bottle", "Pack"),
    ],
    [`PATCH ${PATH}/variants/var_0`]: [saved(1), saved(0)],
    [`PATCH ${PATH}/variants/var_1`]: saved(6),
  });
  signIn();

  const deposit = command("product:deposit");
  const asked = await renderCommand(deposit, [PRODUCT], {
    answers: { "Drink containers in each unit": "1" },
  });

  assert.match(
    asked.output,
    /Deposit of `Water` set to 1 container in each unit\./,
  );
  assert.deepEqual(api.received.at(-1)?.body, { deposit_container_count: 1 });

  const none = await renderCommand(deposit, [PRODUCT, "--containers=0"]);

  assert.match(none.output, /Deposit of `Water` removed\./);
  assert.deepEqual(api.received.at(-1)?.body, { deposit_container_count: 0 });

  const pack = await runCommand(deposit, [
    PRODUCT,
    "--variant=pack",
    "--containers=6",
  ]);

  assert.equal(pack.exitCode, 0, pack.stderr);
  assert.equal(api.received.at(-1)?.route, `PATCH ${PATH}/variants/var_1`);

  const wrong = await runCommand(deposit, [
    PRODUCT,
    "--variant=pack",
    "--containers=half",
  ]);

  assert.equal(wrong.error?.code, "invalid_input");
});

test("the option commands match the API", () => {
  const options = "/v1/products/{}/options";

  for (const [address, method, field] of [
    [options, "post", "name"],
    [options, "post", "option_id"],
    [options, "post", "value"],
    [`${options}/{}`, "patch", "name"],
    [`${options}/{}/values/{}`, "patch", "value"],
  ] as const) {
    assert.ok(fieldAt(bodyOf(address, method), field), `${address} ${field}`);
  }

  assert.ok(hasOperation(`${options}/{}`, "delete"));
  assert.ok(hasOperation(`${options}/{}/values/{}`, "delete"));
  assert.ok(hasOperation("/v1/product-options", "get"));
});
