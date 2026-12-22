import { cli } from "@laravel/baton/oclif";
import { Args, Flags } from "@oclif/core";
import { companyFlag } from "../../core/command.js";
import { DocumentCommand } from "../../core/document-command.js";
import { dateFlag, sequenceFlag } from "../../core/document-input.js";
import { EufaturoError } from "../../core/errors.js";
import { apiDate, cents, today } from "../../core/input.js";
import type { FlatRecord } from "../../core/records.js";
import { pathOf } from "../../core/resource-command.js";
import {
  documentInSentence,
  documentName,
  documents,
} from "../../resources/documents.js";
import { paymentMethods } from "../../resources/settings.js";

type Money = { in_cents?: unknown; currency?: unknown };

export default class DocumentPay extends DocumentCommand {
  static override description =
    "Record a payment, which issues a final receipt";

  static override examples = cli(
    "document:pay",
    "document:pay <id> --amount=12.50 --force",
  );

  static override args = {
    document: Args.string({ description: "The document, by ID or number" }),
  };

  static override flags = {
    ...companyFlag,
    amount: Flags.string({
      description:
        "The amount paid, with its cents, such as 12.50. Default: all that is due",
    }),
    "payment-method-id": Flags.string({
      description:
        "The payment method, by ID or name. Default: the default one",
    }),
    ...sequenceFlag,
    ...dateFlag,
    reference: Flags.string({ description: "Your own reference" }),
    observations: Flags.string({
      description: "Notes printed on the receipt",
    }),
    force: Flags.boolean({ description: "Skip confirmation" }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DocumentPay);
    const ui = this.open("Pay Document", flags);
    const asked = flags.amount === undefined ? undefined : cents(flags.amount);
    const date = apiDate(flags.date ?? today());
    const api = this.records(ui, flags.company);
    const document = await this.document(ui, api, args.document);
    const amount = asked ?? amountDue(document);

    const method = await this.chosenOrDefault(
      ui,
      api,
      paymentMethods,
      "payment-method-id",
      flags["payment-method-id"],
    );
    const sequence = await this.sequence(ui, api, flags["sequence-id"]);

    await this.confirmPermanent(
      ui,
      `Issue a receipt for ${(amount / 100).toFixed(2)} ${currencyOf(document)} on ${documentInSentence(document)} \`${document.id}\``,
      flags,
    );

    const receipt = await ui.spin("Issuing receipt...", () =>
      api.act(`${pathOf(documents.path, document.id)}/pay`, {
        sequence_id: sequence,
        date,
        payments: [{ payment_method_id: method, amount }],
        ...(flags.reference === undefined
          ? {}
          : { reference: flags.reference }),
        ...(flags.observations === undefined
          ? {}
          : { observations: flags.observations }),
      }),
    );

    this.respond(receipt ?? document);

    ui.success(
      receipt === undefined
        ? `${documentName(document)} \`${document.id}\` paid.`
        : `${documentName(receipt)} \`${receipt.id}\` issued.`,
    );
  }
}

const currencyOf = (document: FlatRecord): string =>
  String((document.total_due as Money | null)?.currency ?? "EUR");

function amountDue(document: FlatRecord): number {
  const due = (document.total_due as Money | null | undefined)?.in_cents;

  if (typeof due !== "number" || due <= 0) {
    throw new EufaturoError(
      `${documentName(document)} \`${document.id}\` has nothing left to pay.`,
    );
  }

  return due;
}
