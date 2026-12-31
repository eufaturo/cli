import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
  KEY,
  renderCommand,
  renderView,
  runCommand,
} from "@laravel/baton/testing";
import { ConfigStore } from "../src/core/config-store.js";
import { undecidedPrompt } from "../src/core/undecided-prompt.js";
import { failedInvoice } from "../src/resources/documents.js";
import { account, command, fakeApi } from "./helpers/api.js";
import { bodyOf, choicesOf, fieldAt } from "./helpers/schema.js";

const ID = "01macbn6n5fwjew42pygwc9t99";
const PATH = `/v1/recurring-invoices/${ID}`;
const WAITING =
  "Choose whether to still make what could not be invoiced (01/11/2026 - 30/11/2026), or to leave it out.";
const QUESTION = "Invoice that could not be made";

const refusal = {
  status: 422,
  body: {
    errors: [{ detail: WAITING, source: { pointer: "/failed_invoice" } }],
  },
};

const recurring = (issuing = "issue") => ({
  body: {
    data: {
      type: "recurring_invoices",
      id: ID,
      attributes: { name: "Maintenance", status: "active", issuing },
    },
  },
});

async function waiting(t: TestContext, verb: string, issuing?: string) {
  const api = await fakeApi(t, {
    [`GET ${PATH}`]: recurring(issuing),
    [`POST ${PATH}/${verb}`]: [refusal, recurring(issuing)],
  });

  new ConfigStore().save(account("cmp_1", "Oficina"));

  return () =>
    api.received
      .filter(({ route }) => route === `POST ${PATH}/${verb}`)
      .map(({ body }) => body);
}

for (const verb of ["pause", "resume", "end"]) {
  const force = verb === "pause" ? [] : ["--force"];

  test(`recurring-invoice:${verb} takes the API's choices`, () => {
    const type = fieldAt(
      bodyOf(`/v1/recurring-invoices/{}/${verb}`, "post"),
      failedInvoice.key,
    );

    assert.ok(type);
    assert.deepEqual(
      choicesOf(type).sort(),
      Object.keys(failedInvoice.options).sort(),
    );
  });

  test(`recurring-invoice:${verb} names the option when nobody can be asked`, async (t) => {
    const sent = await waiting(t, verb);
    const { error, exitCode } = await runCommand(
      command(`recurring-invoice:${verb}`),
      [ID, ...force],
    );

    assert.equal(exitCode, 5);
    assert.equal(error?.code, "validation_failed");
    assert.equal(
      error?.message,
      `${WAITING} Use --failed-invoice=issue or --failed-invoice=skip.`,
    );
    assert.deepEqual(sent(), [{}]);
  });

  test(`recurring-invoice:${verb} asks, after showing the periods`, async (t) => {
    const sent = await waiting(t, verb);
    const { output, exitCode } = await renderCommand(
      command(`recurring-invoice:${verb}`),
      [ID, ...force],
      { answers: { [QUESTION]: "skip" } },
    );

    assert.equal(exitCode, 0, output);
    assert.ok(output.indexOf("01/11/2026") < output.indexOf(QUESTION), output);
    assert.match(output, /Don't issue it/);
    assert.deepEqual(sent(), [{}, { failed_invoice: "skip" }]);
  });
}

test("the option is sent at once, and nothing is asked", async (t) => {
  const api = await fakeApi(t, {
    [`GET ${PATH}`]: recurring(),
    [`POST ${PATH}/end`]: recurring(),
  });
  new ConfigStore().save(account("cmp_1", "Oficina"));

  const { exitCode } = await runCommand(command("recurring-invoice:end"), [
    ID,
    "--force",
    "--failed-invoice=issue",
  ]);

  assert.equal(exitCode, 0);
  assert.deepEqual(
    api.received.find(({ route }) => route.startsWith("POST"))?.body,
    { failed_invoice: "issue" },
  );

  const wrong = await runCommand(command("recurring-invoice:end"), [
    ID,
    "--force",
    "--failed-invoice=later",
  ]);

  assert.notEqual(wrong.exitCode, 0);
});

test("one that makes drafts speaks of preparing, not issuing", async (t) => {
  await waiting(t, "pause", "draft");

  const { output } = await renderCommand(
    command("recurring-invoice:pause"),
    [ID],
    { answers: { [QUESTION]: "issue" } },
  );

  assert.match(output, /Still prepare it/);
});

test("any other refusal is passed on, and nothing is asked", async (t) => {
  await fakeApi(t, {
    [`GET ${PATH}`]: recurring(),
    [`POST ${PATH}/pause`]: {
      status: 422,
      body: {
        errors: [
          {
            detail: "It has already ended.",
            source: { pointer: "/recurring_invoice" },
          },
        ],
      },
    },
  });
  new ConfigStore().save(account("cmp_1", "Oficina"));

  const { error } = await runCommand(command("recurring-invoice:pause"), [ID]);

  assert.equal(error?.message, "It has already ended.");
});

test("Enter alone chooses nothing", async () => {
  const view = renderView(
    undecidedPrompt({
      label: QUESTION,
      options: [
        { value: "issue", label: "Still issue it" },
        { value: "skip", label: "Don't issue it" },
      ],
    }),
  );

  assert.doesNotMatch(view.frame(), /●/);

  await view.press(KEY.enter);

  assert.match(view.frame(), /Required/);

  await view.press(KEY.down, KEY.enter);

  assert.deepEqual(view.result(), { answered: "issue" });
});
