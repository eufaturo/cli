import { cli } from "@laravel/baton/oclif";
import { Args, Flags } from "@oclif/core";
import { companyFlag } from "../../core/command.js";
import { DocumentCommand } from "../../core/document-command.js";
import { sequenceFlag } from "../../core/document-input.js";
import { cents } from "../../core/input.js";
import { textOf } from "../../core/records.js";
import { advancesPath } from "../../resources/advances.js";
import { customers } from "../../resources/customers.js";
import { documentInSentence, documents } from "../../resources/documents.js";
import { paymentMethods, sequences, taxes } from "../../resources/settings.js";

export default class CustomerAdvanceCreate extends DocumentCommand {
  static override description =
    "Draft the invoice receipt for what a customer paid in advance today";

  static override examples = cli(
    "customer-advance:create",
    'customer-advance:create "My Customer" --amount=100.00 --tax-id=IVA_NOR',
  );

  static override args = {
    customer: Args.string({ description: "The customer, by ID or name" }),
  };

  static override flags = {
    ...companyFlag,
    amount: Flags.string({
      description: "The amount before VAT, with its cents, such as 12.50",
    }),
    "tax-id": Flags.string({
      description:
        "The tax of what is being paid for, by ID or code, such as `IVA_NOR`",
    }),
    "exemption-code": Flags.string({
      description: "Why there is no VAT, such as `M07`. Needed when it is 0%",
    }),
    "payment-method-id": Flags.string({
      description: "How it was paid, by ID or name. Default: the default one",
    }),
    "retention-type-id": Flags.string({
      description:
        "The code of the tax the customer withheld, such as `IRS_11_5`",
    }),
    "document-id": Flags.string({
      description:
        "The quote, proforma or order it is paid on, by ID or number",
    }),
    ...sequenceFlag,
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CustomerAdvanceCreate);
    const ui = this.open("Create Customer Advance", flags);
    const given = flags.amount === undefined ? undefined : cents(flags.amount);
    const api = this.records(ui, flags.company);
    const customer =
      args.customer === undefined
        ? (await this.pick(ui, api, customers, customers.path)).id
        : await this.idOf(ui, api, customers, customers.path, args.customer);

    const amount =
      given ?? (await this.amount(ui, "amount", "Amount, without VAT"));
    const tax =
      flags["tax-id"] ?? (await this.pick(ui, api, taxes, taxes.path)).id;
    const method = await this.chosenOrDefault(
      ui,
      api,
      paymentMethods,
      "payment-method-id",
      flags["payment-method-id"],
    );
    const source =
      flags["document-id"] === undefined
        ? undefined
        : await this.idOf(
            ui,
            api,
            documents,
            documents.path,
            flags["document-id"],
          );
    const sequence =
      flags["sequence-id"] === undefined
        ? undefined
        : await this.idOf(
            ui,
            api,
            sequences,
            sequences.path,
            flags["sequence-id"],
          );

    const document = await ui.spin("Creating advance...", () =>
      api.create(advancesPath(customer), {
        amount,
        tax_id: tax,
        exemption_code: flags["exemption-code"],
        payment_method_id: method,
        retention_type_id: flags["retention-type-id"],
        document_id: source,
        sequence_id: sequence,
      }),
    );

    this.respond(document);

    ui.success(
      `Draft ${documentInSentence(document)} \`${document.id}\` created, for ${textOf(document.total)}.`,
    );
    ui.info(
      `Issue it with \`eufaturo document:finalize ${document.id}\`. Invoices can deduct the advance from then on.`,
    );
  }
}
