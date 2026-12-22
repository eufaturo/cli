import { cli, listFlags } from "@laravel/baton/oclif";
import { Args } from "@oclif/core";
import { companyFlag } from "../../core/command.js";
import { DocumentCommand } from "../../core/document-command.js";
import { pathOf } from "../../core/resource-command.js";
import { documents } from "../../resources/documents.js";

export default class DocumentRelated extends DocumentCommand {
  static override description =
    "List the documents related to one, such as its receipts and notes";

  static override examples = cli("document:related <id>");

  static override args = {
    document: Args.string({ description: "The document, by ID or number" }),
  };

  static override flags = { ...companyFlag, ...listFlags };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DocumentRelated);
    const ui = this.open("Related Documents", flags);
    const api = this.records(ui, flags.company);

    const id =
      args.document === undefined
        ? (await this.pick(ui, api, documents, documents.path)).id
        : await this.idOf(ui, api, documents, documents.path, args.document);

    await this.browse(
      ui,
      this.pages(api, `${pathOf(documents.path, id)}/related`, {
        include: "counterparty",
      }),
      {
        label: "Document",
        fetching: "Fetching related documents...",
        empty: "No related documents.",
        id: (document) => document.id,
        columns: documents.columns,
      },
    );
  }
}
