import { cli } from "@laravel/baton/oclif";
import { Args, Flags } from "@oclif/core";
import { companyFlag } from "../../core/command.js";
import { DocumentCommand } from "../../core/document-command.js";
import {
  correctable,
  dateFlag,
  noteLines,
  sequenceFlag,
} from "../../core/document-input.js";
import { EufaturoError } from "../../core/errors.js";
import { apiDate, today } from "../../core/input.js";
import { textOf } from "../../core/records.js";
import { titleCase } from "../../core/resource.js";
import { pathOf } from "../../core/resource-command.js";
import { documents } from "../../resources/documents.js";

/** `document:credit-note` and `document:debit-note`, which differ only in what they raise. */
export function noteCommand(kind: "credit" | "debit") {
  return class Note extends DocumentCommand {
    static override description = `Draft a ${kind} note for a document`;

    static override examples = cli(
      `document:${kind}-note`,
      `document:${kind}-note <id> --all --reason="Wrong price"`,
      `document:${kind}-note <id> --line=<line id>:1`,
    );

    static override args = {
      document: Args.string({ description: "The document, by ID or number" }),
    };

    static override flags = {
      ...companyFlag,
      all: Flags.boolean({
        description: "Correct every line in full",
        exclusive: ["line"],
      }),
      line: Flags.string({
        description:
          "A line to correct, as `<line id>:<quantity>`, or its ID alone for all of it. Repeatable",
        multiple: true,
      }),
      reason: Flags.string({
        description:
          "Why the note corrects the document. It needs one before it is finalized",
      }),
      ...sequenceFlag,
      ...dateFlag,
    };

    async run(): Promise<void> {
      const { args, flags } = await this.parse(Note);
      const ui = this.open(`Create ${titleCase(kind)} Note`, flags);
      const date = apiDate(flags.date ?? today());
      const api = this.records(ui, flags.company);
      const document = await this.document(ui, api, args.document);
      const lines = correctable(document);

      let chosen = flags.all ? lines.map(({ id }) => id) : flags.line;

      if (chosen === undefined) {
        if (!this.isInteractive) {
          throw new EufaturoError(
            "Say what to correct, with `--line` or `--all`.",
            { code: "invalid_input", exitCode: 2 },
          );
        }

        chosen = [
          ...(await ui.multiselect({
            label: "Lines to correct",
            options: lines.map((line) => ({
              value: line.id,
              label: `${textOf(line.quantity)} × ${textOf(line.name)}`,
            })),
            required: true,
          })),
        ];
      }

      if (chosen.length === 0) {
        throw new EufaturoError("The document has no lines to correct.");
      }

      const sequence = await this.sequence(ui, api, flags["sequence-id"]);

      const note = await ui.spin(`Creating ${kind} note...`, () =>
        api.act(`${pathOf(documents.path, document.id)}/${kind}-note`, {
          sequence_id: sequence,
          date,
          lines: noteLines(document, chosen),
          ...(flags.reason === undefined ? {} : { reason: flags.reason }),
        }),
      );

      this.respond(note);

      ui.success(`Draft ${kind} note \`${note?.id ?? ""}\` created.`);
      ui.info(
        `Issue it with \`eufaturo document:finalize ${note?.id ?? ""}\`.`,
      );
    }
  };
}
