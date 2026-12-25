import type { Ui } from "@laravel/baton/headless";
import { booleanFlag, cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import type { RecordsApi } from "../../api/records.js";
import { companyFlag } from "../../core/command.js";
import { DocumentCommand } from "../../core/document-command.js";
import {
  DOCUMENT_TYPES,
  dateFlag,
  sequenceFlag,
} from "../../core/document-input.js";
import { EufaturoError } from "../../core/errors.js";
import {
  apiDate,
  cents,
  complaint,
  dataFlag,
  decimal,
  jsonObject,
  readData,
  today,
} from "../../core/input.js";
import {
  type FlatRecord,
  inCents,
  recordIn,
  textOf,
} from "../../core/records.js";
import { pathOf } from "../../core/resource-command.js";
import { advancesOf } from "../../resources/advances.js";
import { customers } from "../../resources/customers.js";
import { documentInSentence, documents } from "../../resources/documents.js";
import { products } from "../../resources/products.js";
import { paymentMethods, taxes } from "../../resources/settings.js";

type Line = Record<string, unknown>;

const LINE =
  '{"product_id":"<id>","name":"Consulting","quantity":2,"unit_price":1000,"tax_id":"IVA_NOR"}';

export default class DocumentCreate extends DocumentCommand {
  static override description = "Create a draft document";

  static override examples = cli(
    "document:create",
    `document:create --customer="My Customer" --line='${LINE}'`,
    "document:create --data=@invoice.json",
  );

  static override flags = {
    ...companyFlag,
    type: Flags.string({
      description: "The type of document. Default: invoice",
      options: Object.keys(DOCUMENT_TYPES),
    }),
    customer: Flags.string({ description: "The customer, by ID or name" }),
    line: Flags.string({
      description:
        "A line as JSON, with the API's field names and `unit_price` in cents. Repeatable",
      multiple: true,
    }),
    "prices-include-vat": booleanFlag({
      description:
        "Whether unit prices include VAT, on the lines that don't say. Default: they don't",
    }),
    advance: Flags.string({
      description:
        "An advance to deduct, by the ID `customer-advance:list` shows: `<id>` for all that is left of it, or `<id>:<amount before VAT>`, such as `<id>:12.50`. Repeatable",
      multiple: true,
    }),
    ...sequenceFlag,
    ...dateFlag,
    "due-date": Flags.string({
      description: "When payment is due, as 2026-12-31",
    }),
    reference: Flags.string({ description: "Your own reference" }),
    observations: Flags.string({
      description: "Notes printed on the document",
    }),
    "payment-method-id": Flags.string({
      description:
        "How an invoice receipt was paid, by ID or name. Default: the default one",
    }),
    ...dataFlag,
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(DocumentCreate);
    const ui = this.open("Create Document", flags);
    const data = readData(flags.data);
    const given = (flags.line ?? []).map((raw) =>
      lineFrom(jsonObject(raw, "--line")),
    );
    const api = this.records(ui, flags.company);

    const type =
      flags.type ??
      data.type ??
      (this.isInteractive
        ? await ui.select({
            label: "Type",
            options: Object.entries(DOCUMENT_TYPES).map(([value, label]) => ({
              value,
              label,
            })),
            defaultValue: "invoice",
          })
        : "invoice");

    const isPaid = type === "invoice_receipt";

    if (flags["payment-method-id"] !== undefined && !isPaid) {
      throw new EufaturoError(
        "Only an invoice receipt is paid as it is issued. Pay other documents with `eufaturo document:pay`.",
        { code: "invalid_input", exitCode: 2 },
      );
    }

    const customer =
      flags.customer === undefined && data.customer !== undefined
        ? data.customer
        : customerBody(
            await this.find(
              ui,
              api,
              customers,
              customers.path,
              flags.customer,
              "needs",
            ),
          );

    const vat = flags["prices-include-vat"];
    const withVat = vat === undefined ? undefined : vat === "true";
    const lines = sayingVat(
      given.length > 0
        ? given
        : (data.lines ?? (await this.askLines(ui, api, withVat))),
      withVat,
    );

    const advances =
      flags.advance === undefined
        ? undefined
        : await this.advances(ui, api, customer, flags.advance);

    // Chosen before the draft exists, so that a wrong name leaves nothing behind.
    const method =
      isPaid && data.payment_methods === undefined
        ? await this.chosenOrDefault(
            ui,
            api,
            paymentMethods,
            "payment-method-id",
            flags["payment-method-id"],
          )
        : undefined;

    const draft = await ui.spin("Creating document...", async () =>
      api.create(documents.path, {
        ...data,
        type,
        customer,
        lines,
        ...(advances === undefined ? {} : { advances }),
        sequence_id:
          flags["sequence-id"] === undefined && data.sequence_id !== undefined
            ? data.sequence_id
            : await this.sequence(ui, api, flags["sequence-id"]),
        date:
          flags.date === undefined && data.date !== undefined
            ? data.date
            : apiDate(flags.date ?? today()),
        ...(flags["due-date"] === undefined
          ? {}
          : { due_date: apiDate(flags["due-date"]) }),
        ...(flags.reference === undefined
          ? {}
          : { reference: flags.reference }),
        ...(flags.observations === undefined
          ? {}
          : { observations: flags.observations }),
      }),
    );

    // What was paid is the total, which only the API works out.
    const document =
      method === undefined
        ? draft
        : await ui.spin("Adding payment...", () =>
            api.update(pathOf(documents.path, draft.id), {
              payment_methods: [
                { payment_method_id: method, amount: inCents(draft.total) },
              ],
            }),
          );

    this.respond(document);

    ui.success(
      `Draft ${documentInSentence(document)} \`${document.id}\` created, for ${textOf(document.total)}.`,
    );
    ui.info(`Issue it with \`eufaturo document:finalize ${document.id}\`.`);
  }

  private async advances(
    ui: Ui,
    api: RecordsApi,
    customer: unknown,
    given: readonly string[],
  ): Promise<{ advance_id: string; amount: number }[]> {
    const wanted = given.map((raw) => {
      const [id = "", amount] = raw.split(":");

      return { id, amount: amount === undefined ? undefined : cents(amount) };
    });

    const left = wanted.every(({ amount }) => amount !== undefined)
      ? []
      : await ui.spin("Fetching advances...", () =>
          advancesOf(api, String((customer as { id?: unknown } | null)?.id)),
        );

    return wanted.map(({ id, amount }) => {
      const all = left.find((advance) => advance.id === id);

      if (amount === undefined && all === undefined) {
        throw new EufaturoError(
          `The customer has no advance \`${id}\` left to deduct.`,
          { code: "resource_not_found" },
        );
      }

      return { advance_id: id, amount: amount ?? inCents(all?.remaining) };
    });
  }

  private async askLines(
    ui: Ui,
    api: RecordsApi,
    withVat: boolean | undefined,
  ): Promise<Line[]> {
    if (!this.isInteractive) {
      throw new EufaturoError(
        "Pass the document's lines with `--line`, or in `--data`.",
        { code: "invalid_input", exitCode: 2 },
      );
    }

    const lines: Line[] = [];

    do {
      const product = await this.pick(ui, api, products, products.path);

      const quantity = await ui.text({
        label: "Quantity",
        defaultValue: "1",
        required: true,
        validate: complaint(decimal),
      });

      // As the product's own prices are, so that the one to type is the one on its page.
      const includesVat = withVat ?? product.prices_include_vat === true;

      const price = await ui.text({
        label: `Unit price, ${includesVat ? "with" : "without"} VAT`,
        placeholder: "12.50",
        required: true,
        validate: complaint(cents),
      });

      const tax = await this.pick(ui, api, taxes, taxes.path);

      lines.push({
        line_type: "product",
        product_id: product.id,
        name: textOf(product.name),
        quantity: decimal(quantity),
        unit_price: cents(price),
        price_includes_vat: includesVat,
        tax_id: tax.id,
      });
    } while (
      await ui.confirm({ label: "Add another line?", defaultValue: false })
    );

    return lines;
  }
}

/** The lines with what `--prices-include-vat` says, where they don't say it themselves. */
const sayingVat = (lines: unknown, withVat: boolean | undefined): unknown =>
  withVat === undefined || !Array.isArray(lines)
    ? lines
    : lines.map((line: Line) =>
        line.line_type === "product"
          ? { price_includes_vat: withVat, ...line }
          : line,
      );

/** A line that sells nothing is a note, so its type only has to be said when it's neither. */
const lineFrom = (line: Line): Line => ({
  line_type: line.product_id === undefined ? "note" : "product",
  ...line,
});

/** What the API wants said about the customer on every document, as their own record has it. */
function customerBody(customer: FlatRecord): Record<string, unknown> {
  const related = (key: string): string => {
    const record = recordIn(customer, key);

    if (record === undefined) {
      throw new EufaturoError(
        `\`${textOf(customer.name)}\` has no ${key.replace("_", " ")}. Set one with \`eufaturo customer:update\`.`,
        { code: "invalid_input" },
      );
    }

    return record.id;
  };

  return {
    id: customer.id,
    price_group_id: related("price_group"),
    currency_id: related("currency"),
    payment_method_id: related("payment_method"),
    language: customer.language,
  };
}
