import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { inOrder, renderCommand, runCommand } from "@laravel/baton/testing";
import { ConfigStore } from "../src/core/config-store.js";
import {
  type Field,
  fieldsFor,
  flagOf,
  type Resource,
} from "../src/core/resource.js";
import { COMMANDS } from "../src/index.js";
import { customerAddresses, customers } from "../src/resources/customers.js";
import { documents, recurringInvoices } from "../src/resources/documents.js";
import { products } from "../src/resources/products.js";
import * as settings from "../src/resources/settings.js";
import { account, command, fakeApi, page } from "./helpers/api.js";

type Schema = {
  $ref?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  enum?: string[];
};

type Operation = {
  parameters?: { name: string; description?: string }[];
  requestBody?: { content: Record<string, { schema: Schema }> };
};

const spec = JSON.parse(
  readFileSync(
    new URL("../openapi/eufaturo-api.json", import.meta.url),
    "utf8",
  ),
) as {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, Schema> };
};

const resources: Resource[] = [
  customers,
  customerAddresses,
  products,
  documents,
  recurringInvoices,
  ...Object.values(settings).filter(
    (value): value is Resource => typeof value === "object",
  ),
];

const resolve = (schema: Schema): Schema =>
  schema.$ref === undefined
    ? schema
    : (spec.components.schemas[schema.$ref.split("/").at(-1) ?? ""] ?? {});

/** The address with its ids left open, as the spec writes it: `/v1/customers/{}/addresses`. */
const templateOf = ({ parent, path }: Resource): string =>
  parent === undefined ? path : `${parent.path}/{}${path}`;

const operations = Object.fromEntries(
  Object.entries(spec.paths).map(([path, operation]) => [
    path.replace(/\{[^}]+\}/g, "{}"),
    operation,
  ]),
);

function bodyOf(path: string, method: string): Schema {
  const content = operations[path]?.[method]?.requestBody?.content ?? {};

  return resolve(Object.values(content)[0]?.schema ?? {});
}

function schemaAt(body: Schema, key: string): Schema | undefined {
  return key
    .split(".")
    .reduce<Schema | undefined>(
      (schema, part) =>
        schema === undefined ? undefined : resolve(schema).properties?.[part],
      body,
    );
}

const requiredIn = (schema: Schema, prefix = ""): string[] =>
  (schema.required ?? []).flatMap((name) => {
    const inner = resolve(schema.properties?.[name] ?? {});

    return inner.properties === undefined
      ? [`${prefix}${name}`]
      : requiredIn(inner, `${prefix}${name}.`);
  });

for (const resource of resources) {
  const { topic } = resource;
  const template = templateOf(resource);

  test(`${topic} matches the API's spec`, () => {
    assert.ok(operations[template]?.get, `${template} is not in the spec.`);

    for (const [verb, path, method] of [
      ["create", template, "post"],
      ["update", `${template}/{}`, "patch"],
    ] as const) {
      if (COMMANDS[`${topic}:${verb}`] === undefined || resource.data) {
        continue;
      }

      const body = bodyOf(path, method);
      const fields = fieldsFor(resource, verb);

      for (const field of fields) {
        const schema = schemaAt(body, field.key);

        assert.ok(schema, `${topic}:${verb} has no \`${field.key}\`.`);

        if (field.kind === "choice" && schema.enum !== undefined) {
          assert.deepEqual(
            Object.keys(field.options).toSorted(),
            schema.enum.toSorted(),
            `${topic} \`${field.key}\``,
          );
        }
      }

      if (verb === "create" && topic !== "document") {
        const asked = (field: Field) => field.required === true;

        assert.deepEqual(
          requiredIn(body).toSorted(),
          fields
            .filter(asked)
            .map(({ key }) => key)
            .toSorted(),
          `${topic}:create asks for what the API requires`,
        );
      }
    }

    if (COMMANDS[`${topic}:get`] !== undefined) {
      const allowed =
        operations[`${template}/{}`]?.get?.parameters
          ?.find(({ name }) => name === "include")
          ?.description?.split("Allowed: ")[1]
          ?.split(", ") ?? [];

      for (const name of resource.include ?? []) {
        assert.ok(allowed.includes(name), `${topic}:get includes ${name}`);
      }
    }

    const flags = (resource.fields ?? []).map(flagOf);

    assert.equal(new Set(flags).size, flags.length, "two fields share a flag");
  });
}

test("every action has an address in the spec", () => {
  for (const id of Object.keys(COMMANDS)) {
    const [topic, verb = ""] = id.split(":");
    const resource = resources.find((candidate) => candidate.topic === topic);

    if (
      resource === undefined ||
      ["list", "get", "create", "update", "delete"].includes(verb)
    ) {
      continue;
    }

    assert.ok(operations[`${templateOf(resource)}/{}/${verb}`], id);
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
