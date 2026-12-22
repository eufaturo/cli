import type { Ui } from "@laravel/baton/headless";
import { cli } from "@laravel/baton/oclif";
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
  dataFlag,
  decimal,
  jsonObject,
  readData,
  today,
} from "../../core/input.js";
import { type FlatRecord, recordIn, textOf } from "../../core/records.js";
import { customers } from "../../resources/customers.js";
import { documentName, documents } from "../../resources/documents.js";
import { products } from "../../resources/products.js";
import { taxes } from "../../resources/settings.js";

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
    ...sequenceFlag,
    ...dateFlag,
    "due-date": Flags.string({
      description: "When payment is due, as 2026-12-31",
    }),
    reference: Flags.string({ description: "Your own reference" }),
    observations: Flags.string({
      description: "Notes printed on the document",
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

    const lines =
      given.length > 0 ? given : (data.lines ?? (await this.askLines(ui, api)));

    const document = await ui.spin("Creating document...", async () =>
      api.create(documents.path, {
        ...data,
        type,
        customer,
        lines,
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

    this.respond(document);

    ui.success(
      `Draft ${documentName(document).toLowerCase()} \`${document.id}\` created, for ${textOf(document.total)}.`,
    );
    ui.info(`Issue it with \`eufaturo document:finalize ${document.id}\`.`);
  }

  private async askLines(ui: Ui, api: RecordsApi): Promise<Line[]> {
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

      const price = await ui.text({
        label: "Unit price, without VAT",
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
        tax_id: tax.id,
      });
    } while (
      await ui.confirm({ label: "Add another line?", defaultValue: false })
    );

    return lines;
  }
}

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

const complaint =
  (parse: (raw: string) => unknown) =>
  (raw: string): string | undefined => {
    try {
      parse(raw);

      return undefined;
    } catch (error) {
      return (error as Error).message.replaceAll("`", "");
    }
  };
