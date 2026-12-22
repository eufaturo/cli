import { cli } from "@laravel/baton/oclif";
import { Args, Flags } from "@oclif/core";
import { companyFlag } from "../../core/command.js";
import { DocumentCommand } from "../../core/document-command.js";
import { pathOf } from "../../core/resource-command.js";
import {
  documentInSentence,
  documentName,
  documents,
} from "../../resources/documents.js";

export default class DocumentCancel extends DocumentCommand {
  static override description = "Cancel a finalized document";

  static override examples = cli(
    "document:cancel",
    'document:cancel <id> --reason="Issued twice" --force',
  );

  static override args = {
    document: Args.string({ description: "The document, by ID or number" }),
  };

  static override flags = {
    ...companyFlag,
    reason: Flags.string({ description: "Why the document is cancelled" }),
    force: Flags.boolean({ description: "Skip confirmation" }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DocumentCancel);
    const ui = this.open("Cancel Document", flags);
    const api = this.records(ui, flags.company);
    const before = await this.document(ui, api, args.document);
    const form = this.form(ui, { flags });
    let confirmed = false;

    const document = await form.submit(async () => {
      const reason = await form.field("reason", {
        prompt: (current) =>
          ui.text({
            label: "Reason",
            defaultValue: current ?? "",
            required: true,
          }),
      });

      if (!confirmed) {
        await this.confirmPermanent(
          ui,
          `Cancel ${documentInSentence(before)} \`${before.id}\``,
          flags,
        );
        confirmed = true;
      }

      return ui.spin("Cancelling document...", () =>
        api.act(`${pathOf(documents.path, before.id)}/cancel`, { reason }),
      );
    });

    this.respond(document ?? before);

    ui.success(`${documentName(before)} \`${before.id}\` cancelled.`);
  }
}
