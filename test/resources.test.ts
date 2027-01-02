import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { inOrder, renderCommand, runCommand } from "@laravel/baton/testing";
import { ConfigStore } from "../src/core/config-store.js";
import { fieldsFor, flagOf, type Resource } from "../src/core/resource.js";
import { COMMANDS } from "../src/index.js";
import { customerAddresses, customers } from "../src/resources/customers.js";
import { documents, recurringInvoices } from "../src/resources/documents.js";
import { products } from "../src/resources/products.js";
import * as settings from "../src/resources/settings.js";
import { productVariants } from "../src/resources/variants.js";
import { account, command, fakeApi, page } from "./helpers/api.js";
import {
  allowedIncludes,
  bodyOf,
  choicesOf,
  fieldAt,
  hasOperation,
  requiredIn,
} from "./helpers/schema.js";

const resources: Resource[] = [
  customers,
  customerAddresses,
  products,
  productVariants,
  documents,
  recurringInvoices,
  ...Object.values(settings).filter(
    (value): value is Resource => typeof value === "object",
  ),
];

/** The address with its ids left open: `/v1/customers/{}/addresses`. */
const addressOf = ({ parent, path }: Resource): string =>
  parent === undefined ? path : `${parent.path}/{}${path}`;

for (const resource of resources) {
  const { topic } = resource;
  const address = addressOf(resource);

  test(`${topic} matches the API`, () => {
    assert.ok(hasOperation(address, "get"), `The API has no ${address}.`);

    for (const [verb, path, method] of [
      ["create", address, "post"],
      ["update", `${address}/{}`, "patch"],
    ] as const) {
      if (COMMANDS[`${topic}:${verb}`] === undefined || resource.data) {
        continue;
      }

      const body = bodyOf(path, method);
      const fields = fieldsFor(resource, verb);

      for (const field of fields) {
        const type = fieldAt(body, field.key);

        assert.ok(type, `${topic}:${verb} has no \`${field.key}\`.`);

        if (field.kind === "choice") {
          assert.deepEqual(
            Object.keys(field.options).toSorted(),
            choicesOf(type).toSorted(),
            `${topic} \`${field.key}\``,
          );
        }
      }

      if (verb === "create" && fields.length > 0) {
        assert.deepEqual(
          requiredIn(body).toSorted(),
          fields
            .filter(({ required }) => required === true)
            .map(({ key }) => key)
            .toSorted(),
          `${topic}:create asks for what the API requires`,
        );
      }
    }

    if (COMMANDS[`${topic}:get`] !== undefined) {
      const allowed = allowedIncludes(`${address}/{}`);

      for (const name of resource.include ?? []) {
        assert.ok(allowed.includes(name), `${topic}:get includes ${name}`);
      }
    }

    const flags = (resource.fields ?? []).map(flagOf);

    assert.equal(new Set(flags).size, flags.length, "two fields share a flag");
  });
}

test("every action has an address in the API", () => {
  for (const id of Object.keys(COMMANDS)) {
    const [topic, verb = ""] = id.split(":");
    const resource = resources.find((candidate) => candidate.topic === topic);

    if (
      resource === undefined ||
      // Stock is kept under each product, not under its movements.
      topic === "stock" ||
      // And prices and deposits under each variant.
      ["product:price", "product:deposit", "product:remove-price"].includes(
        id,
      ) ||
      ["list", "get", "create", "update", "delete"].includes(verb)
    ) {
      continue;
    }

    const address = `${addressOf(resource)}/{}/${verb}`;

    assert.ok(
      hasOperation(address, "post") || hasOperation(address, "get"),
      id,
    );
  }
});

const ID = "01macnzk05rgq26wnea3hgh403";
const GROUP = "01macnzjgfrbp1g4xkr0k0ygyx";
const METHOD = "01macnzjg2vhc2c4tfyewkmncv";

const customer = {
  type: "customers",
  id: ID,
  attributes: {
    name: "Ana Silva",
    vat_number: { number: "123456789", country: "PT" },
    payment_days: "thirty_days",
    number_of_copies: "original",
    language: "pt",
    observations: null,
    created_at: { type: "dates", attributes: { local: "2026-12-21T16:12:01" } },
  },
  relationships: {
    currency: { data: { type: "currencies", id: "28" } },
    paymentMethod: { data: { type: "payment_methods", id: "pay_1" } },
  },
};

const included = [
  { type: "currencies", id: "28", attributes: { name: "Euro" } },
  { type: "payment_methods", id: "pay_1", attributes: { name: "Dinheiro" } },
];

const signIn = () =>
  new ConfigStore().save(account("cmp_1", "Padaria Central"));

test("shows a record by name, with its related records inside it", async (t) => {
  const api = await fakeApi(t, {
    "GET /v1/customers": page(customer),
    [`GET /v1/customers/${ID}`]: { body: { data: customer, included } },
  });
  signIn();

  const run = await runCommand(command("customer:get"), ["ana silva"]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.partialDeepStrictEqual(run.json, {
    id: ID,
    name: "Ana Silva",
    created_at: "2026-12-21T16:12:01",
    currency: { id: "28", name: "Euro" },
  });
  assert.equal(
    api.received.at(-1)?.query.include,
    "priceGroup,currency,paymentMethod",
  );

  const shown = await renderCommand(command("customer:get"), [ID]);

  assert.match(shown.output, /Customer Details/);
  assert.match(shown.output, /Dinheiro/);
  assert.match(shown.output, /Thirty days/);
});

test("a name two records share asks for an ID", async (t) => {
  await fakeApi(t, {
    "GET /v1/brands": page(
      { type: "brands", id: "a", attributes: { name: "Acme" } },
      { type: "brands", id: "b", attributes: { name: "ACME" } },
    ),
  });
  signIn();

  const run = await runCommand(command("brand:get"), ["acme"]);

  assert.equal(run.error?.code, "resource_ambiguous");
  assert.match(run.error?.message ?? "", /Use its ID: a, b\./);
});

test("creates with the company's defaults when nobody is there to ask", async (t) => {
  const api = await fakeApi(t, {
    "GET /v1/price-groups": page({
      type: "price_groups",
      id: GROUP,
      attributes: { name: "Normal", is_default: true },
    }),
    "GET /v1/payment-methods": page({
      type: "payment_methods",
      id: METHOD,
      attributes: { name: "Dinheiro", is_default: true },
    }),
    "POST /v1/customers": { status: 201, body: { data: customer } },
  });
  signIn();

  const run = await runCommand(command("customer:create"), [
    "--name=Ana Silva",
    "--vat-number=123456789",
  ]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.deepEqual(api.received.at(-1)?.body, {
    name: "Ana Silva",
    vat_number_country: "PT",
    vat_number: "123456789",
    price_group_id: GROUP,
    billing_preferences: {
      currency_id: "EUR",
      payment_method_id: METHOD,
      payment_days: "immediately",
      number_of_copies: "original",
      language: "pt",
    },
  });
});

test("asks a person, and asks again for what the API refuses", async (t) => {
  const api = await fakeApi(t, {
    "POST /v1/vehicles": [
      {
        status: 422,
        body: {
          errors: [{ detail: "Too short.", source: { pointer: "/name" } }],
        },
      },
      {
        status: 201,
        body: {
          data: { type: "vehicles", id: "v", attributes: { name: "Van" } },
        },
      },
    ],
  });
  signIn();

  const shown = await renderCommand(command("vehicle:create"), [], {
    answers: { Name: inOrder("V", "Van"), "Active?": true },
  });

  assert.equal(shown.exitCode, 0, shown.output);
  assert.match(shown.output, /Too short\./);
  assert.match(shown.output, /Vehicle `?Van`? created\./);
  assert.deepEqual(api.received.at(-1)?.body, { name: "Van", is_active: true });
});

test("changing one billing preference sends the rest as they are", async (t) => {
  const api = await fakeApi(t, {
    [`GET /v1/customers/${ID}`]: { body: { data: customer, included } },
    [`PATCH /v1/customers/${ID}`]: { body: { data: customer } },
  });
  signIn();

  const run = await runCommand(command("customer:update"), [
    ID,
    "--language=en",
    "--email=",
  ]);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.deepEqual(api.received.at(-1)?.body, {
    email: null,
    billing_preferences: {
      language: "en",
      currency_id: "28",
      payment_method_id: "pay_1",
      payment_days: "thirty_days",
      number_of_copies: "original",
      observations: null,
    },
  });
});

test("deleting asks first, and needs --force with nobody to ask", async (t) => {
  const api = await fakeApi(t, {
    [`GET /v1/customers/${ID}`]: { body: { data: customer } },
    [`DELETE /v1/customers/${ID}`]: { status: 204, body: "" },
  });
  signIn();

  const refused = await runCommand(command("customer:delete"), [ID]);

  assert.equal(refused.error?.code, "force_required");

  const declined = await renderCommand(command("customer:delete"), [ID], {
    answers: { "Delete customer `Ana Silva`?": false },
  });

  assert.equal(declined.exitCode, 1);
  assert.ok(!api.received.some(({ route }) => route.startsWith("DELETE")));

  const forced = await runCommand(command("customer:delete"), [ID, "--force"]);

  assert.equal(forced.exitCode, 0, forced.stderr);
  assert.match(api.received.at(-1)?.route ?? "", /^DELETE/);
});

test("a customer's address lives under the customer", async (t) => {
  const api = await fakeApi(t, {
    [`GET /v1/customers/${ID}/addresses`]: page(),
  });
  signIn();

  const run = await runCommand(command("customer-address:list"), [ID]);

  assert.deepEqual(run.json, []);
  assert.equal(api.received[0]?.route, `GET /v1/customers/${ID}/addresses`);
});

test("a key that can't view related records still works on the record", async (t) => {
  const refusal = {
    status: 403,
    body: {
      errors: [{ detail: "Including [priceGroup] needs a permission." }],
    },
  };
  const plain = { body: { data: { ...customer, relationships: [] } } };

  const api = await fakeApi(t, {
    [`GET /v1/customers/${ID}`]: [
      refusal,
      plain,
      refusal,
      plain,
      refusal,
      plain,
      plain,
      refusal,
    ],
    [`PATCH /v1/customers/${ID}`]: { body: { data: customer } },
    [`DELETE /v1/customers/${ID}`]: { status: 204, body: "" },
  });
  signIn();

  const got = await runCommand(command("customer:get"), [ID]);

  assert.equal(got.exitCode, 0, got.stderr);
  assert.partialDeepStrictEqual(got.json, { name: "Ana Silva" });
  assert.match(got.stderr, /Including \[priceGroup\] needs a permission/);

  const renamed = await runCommand(command("customer:update"), [
    ID,
    "--name=Ana",
  ]);

  assert.equal(renamed.exitCode, 0, renamed.stderr);
  assert.deepEqual(api.received.at(-1)?.body, { name: "Ana" });

  const billing = await runCommand(command("customer:update"), [
    ID,
    "--language=en",
  ]);

  assert.match(billing.error?.message ?? "", /Pass --currency-id\./);
  assert.equal(
    api.received.filter(({ route }) => route.startsWith("PATCH")).length,
    1,
  );

  const deleted = await runCommand(command("customer:delete"), [ID, "--force"]);

  assert.equal(deleted.exitCode, 0, deleted.stderr);

  const drafted = await runCommand(command("document:create"), [
    `--customer=${ID}`,
    '--line={"name":"Hi"}',
  ]);

  assert.match(drafted.error?.message ?? "", /needs a permission/);
});

const SAMPLE = {
  id: ID,
  name: "Sample",
  display_name: "Sample",
  type: "invoice",
  is_active: true,
};

test("every kind of record can be drawn in a table and on its own", () => {
  for (const resource of resources) {
    const row = resource.columns.row(SAMPLE);

    assert.equal(row.length, resource.columns.headers.length, resource.topic);
    assert.equal(row[0], ID);
    assert.notEqual(resource.name(SAMPLE), "", resource.topic);

    for (const { label, value } of resource.details(SAMPLE)) {
      assert.equal(typeof value, "string", `${resource.topic} ${label}`);
    }
  }
});

const vehicle = (is_active: boolean) => ({
  type: "vehicles",
  id: ID,
  attributes: { name: "Van", license_plate: "AA-00-AA", is_active },
});

test("a person picks a record, what to change and the new value", async (t) => {
  const api = await fakeApi(t, {
    "GET /v1/vehicles": page(vehicle(true)),
    [`GET /v1/vehicles/${ID}`]: { body: { data: vehicle(true) } },
    [`PATCH /v1/vehicles/${ID}`]: { body: { data: vehicle(false) } },
  });
  signIn();

  const shown = await renderCommand(command("vehicle:update"), [], {
    answers: {
      Vehicle: 0,
      "What do you want to update?": ["is_active"],
      "Active?": false,
    },
  });

  assert.equal(shown.exitCode, 0, shown.output);
  assert.deepEqual(api.received.at(-1)?.body, { is_active: false });
});

test("a reference is picked by a person, and named by a script", async (t) => {
  const unit = "01macbn4hg678hfshe3mb3dpz6";
  const product = {
    type: "products",
    id: ID,
    attributes: { name: "Bread", code: "P1" },
  };
  const api = await fakeApi(t, {
    "GET /v1/taxes": page({
      type: "taxes",
      id: "1",
      attributes: { name: "Taxa Normal" },
    }),
    "GET /v1/units": page({
      type: "units",
      id: unit,
      attributes: { name: "Unit", symbol: "un" },
    }),
    "GET /v1/price-groups": page({
      type: "price_groups",
      id: GROUP,
      attributes: { name: "Resale" },
    }),
    "POST /v1/products": { status: 201, body: { data: product } },
    [`GET /v1/customers/${ID}`]: { body: { data: customer, included } },
    [`PATCH /v1/customers/${ID}`]: { body: { data: customer } },
  });
  signIn();

  const shown = await renderCommand(command("product:create"), [], {
    answers: { Name: "Bread", Code: "P1", Type: "service", Tax: 0, Unit: 0 },
  });

  assert.equal(shown.exitCode, 0, shown.output);
  assert.deepEqual(api.received.at(-1)?.body, {
    name: "Bread",
    code: "P1",
    type: "service",
    tax_id: "1",
    unit_id: unit,
  });

  await runCommand(command("customer:update"), [ID, "--price-group-id=resale"]);

  assert.deepEqual(api.received.at(-1)?.body, { price_group_id: GROUP });
});

test("actions run on the record, and restoring takes only an ID", async (t) => {
  const product = {
    type: "products",
    id: ID,
    attributes: { name: "Bread", code: "1001" },
  };
  const api = await fakeApi(t, {
    "GET /v1/products": page(product),
    [`GET /v1/products/${ID}`]: { body: { data: product } },
    [`POST /v1/products/${ID}/archive`]: { status: 204, body: "" },
    [`POST /v1/customers/${ID}/restore`]: { status: 204, body: "" },
    [`GET /v1/customers/${ID}`]: { body: { data: customer } },
  });
  signIn();

  const refused = await runCommand(command("product:archive"), [ID]);

  assert.equal(refused.error?.code, "force_required");

  // A code that is all digits is still a code.
  const shown = await renderCommand(command("product:archive"), ["1001"], {
    answers: { "Archive product `Bread`?": true },
  });

  assert.equal(shown.exitCode, 0, shown.output);
  assert.match(shown.output, /Product `?Bread`? archived\./);

  const unnamed = await runCommand(command("customer:restore"));

  assert.match(unnamed.error?.message ?? "", /by ID/);

  const restored = await runCommand(command("customer:restore"), [ID]);

  assert.equal(restored.exitCode, 0, restored.stderr);
  assert.ok(
    api.received.some(
      ({ route }) => route === `POST /v1/customers/${ID}/restore`,
    ),
  );
});

test("JSON comes inline or from a file, and says what is wrong with it", async (t) => {
  const api = await fakeApi(t, {
    "POST /v1/shipping-methods": {
      status: 201,
      body: {
        data: {
          type: "shipping_methods",
          id: "s",
          attributes: { name: { pt: "Correio", en: "Mail" } },
        },
      },
    },
  });
  signIn();

  const create = (...flags: string[]) =>
    runCommand(command("shipping-method:create"), flags);
  const file = join(process.env.HOME ?? "", "method.json");

  writeFileSync(file, '{"type":"pickup"}');

  const run = await create(`--data=@${file}`);

  assert.equal(run.exitCode, 0, run.stderr);
  assert.deepEqual(api.received.at(-1)?.body, { type: "pickup" });

  for (const [flags, message] of [
    [[], /with --data/],
    [["--data={"], /not valid JSON/],
    [["--data=[1]"], /must be a JSON object/],
    [["--data=@/nowhere.json"], /Could not read/],
  ] as const) {
    const wrong = await create(...flags);

    assert.equal(wrong.exitCode, 2);
    assert.match(wrong.error?.message ?? "", message);
  }
});

test("a record that isn't there says so", async (t) => {
  await fakeApi(t, { "GET /v1/brands": page() });
  signIn();

  const named = await runCommand(command("brand:get"), ["Acme"]);

  assert.equal(named.error?.code, "resource_not_found");

  const picked = await renderCommand(command("brand:get"));

  assert.match(picked.output, /There are no brands yet\./);
});

test("says so when Eufaturo can't be reached", async (t) => {
  await fakeApi(t, {});
  process.env.EUFATURO_API_URL = "http://127.0.0.1:1";
  signIn();

  const run = await runCommand(command("brand:list"));

  assert.equal(run.error?.code, "connection_failed");
});
