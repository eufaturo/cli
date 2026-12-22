import { cli } from "@laravel/baton/oclif";
import { Args, Flags } from "@oclif/core";
import { companyFlag } from "../../core/command.js";
import { DocumentCommand } from "../../core/document-command.js";
import { textOf } from "../../core/records.js";
import { pathOf } from "../../core/resource-command.js";
import {
  documentInSentence,
  documentName,
  documents,
} from "../../resources/documents.js";

const CONFIRMATIONS = [
  "clock_confirmed",
  "future_date_confirmed",
  "stock_shortfall_confirmed",
  "late_invoice_confirmed",
] as const;

export default class DocumentFinalize extends DocumentCommand {
  static override description =
    "Finalize a draft, which issues it for good. It can't be edited or deleted after";

  static override examples = cli(
    "document:finalize",
    "document:finalize <id> --force",
  );

  static override args = {
    document: Args.string({ description: "The document, by ID or number" }),
  };

  static override flags = {
    ...companyFlag,
    reason: Flags.string({
      description: "Why a credit or debit note corrects its document",
    }),
    "clock-confirmed": Flags.boolean({
      description:
        "Finalize even though the clock reads earlier than the last document",
    }),
    "future-date-confirmed": Flags.boolean({
      description: "Finalize a document dated after today",
    }),
    "stock-shortfall-confirmed": Flags.boolean({
      description: "Finalize without enough stock",
    }),
    "late-invoice-confirmed": Flags.boolean({
      description:
        "Issue an invoice more than five working days after its supply date",
    }),
    force: Flags.boolean({ description: "Skip confirmation" }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DocumentFinalize);
    const ui = this.open("Finalize Document", flags);
    const api = this.records(ui, flags.company);
    const draft = await this.document(ui, api, args.document);

    await this.confirmPermanent(
      ui,
      `Finalize ${documentInSentence(draft)} \`${draft.id}\` for ${textOf(draft.total)}`,
      flags,
    );

    const given = flags as Record<string, unknown>;
    const body: Record<string, unknown> = {};

    for (const key of CONFIRMATIONS) {
      if (given[key.replaceAll("_", "-")] === true) {
        body[key] = true;
      }
    }

    if (flags.reason !== undefined) {
      body.reason = flags.reason;
    }

    const document =
      (await ui.spin("Finalizing document...", () =>
        api.act(`${pathOf(documents.path, draft.id)}/finalize`, body),
      )) ?? draft;

    this.respond(document);

    ui.success(`${documentName(document)} \`${document.id}\` finalized.`);
  }
}
