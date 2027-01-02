import type { Ui } from "@laravel/baton/headless";
import { cli } from "@laravel/baton/oclif";
import { Args, Flags } from "@oclif/core";
import { companyFlag } from "../../core/command.js";
import { DocumentCommand } from "../../core/document-command.js";
import {
  advanceLines,
  correctable,
  dateFlag,
  deductedCents,
  deductsAdvance,
  type NoteLine,
  noteLines,
  sequenceFlag,
} from "../../core/document-input.js";
import { EufaturoError } from "../../core/errors.js";
import { apiDate, cents, complaint, today } from "../../core/input.js";
import { type FlatRecord, textOf } from "../../core/records.js";
import { titleCase } from "../../core/resource.js";
import { pathOf } from "../../core/resource-command.js";
import { documents } from "../../resources/documents.js";

const advanceFlag = {
  advance: Flags.string({
    description:
      "An advance the document deducted, to give back: `<advance id>` for all of it, or `<advance id>:<amount before VAT>`, such as `<advance id>:30.00`. Repeatable",
    multiple: true,
  }),
};

/** `document:credit-note` and `document:debit-note`, which differ only in what they raise. */
export function noteCommand(kind: "credit" | "debit") {
  return class Note extends DocumentCommand {
    static override description = `Draft a ${kind} note for a document`;

    static override examples = cli(
      `document:${kind}-note`,
      `document:${kind}-note <id> --all --reason="Wrong price"`,
      `document:${kind}-note <id> --line=<line id>:1`,
      ...(kind === "credit"
        ? ["document:credit-note <id> --advance=<advance id>:30.00"]
        : []),
    );

    static override args = {
      document: Args.string({ description: "The document, by ID or number" }),
    };

    static override flags = {
      ...companyFlag,
      all: Flags.boolean({
        description: "Correct every line in full",
        exclusive: kind === "credit" ? ["line", "advance"] : ["line"],
      }),
      line: Flags.string({
        description:
          "A line to correct, as `<line id>:<quantity>`, or its ID alone for all of it. Repeatable",
        multiple: true,
      }),
      ...(kind === "credit" ? advanceFlag : {}),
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
      // A debit note charges more, so it has nothing to do with an advance that was deducted.
      const lines = correctable(document).filter(
        (line) => kind === "credit" || !deductsAdvance(line),
      );
      const advances = (flags as { advance?: string[] }).advance;

      let corrected: NoteLine[];

      if (flags.all) {
        corrected = noteLines(
          document,
          lines.map(({ id }) => id),
        );
      } else if (flags.line !== undefined || advances !== undefined) {
        corrected = [
          ...noteLines(document, flags.line),
          ...advanceLines(document, advances ?? []),
        ];
      } else {
        if (!this.isInteractive) {
          throw new EufaturoError(
            `Say what to correct, with \`--line\`${kind === "credit" ? ", `--advance`" : ""} or \`--all\`.`,
            { code: "invalid_input", exitCode: 2 },
          );
        }

        const chosen = await ui.multiselect({
          label: "Lines to correct",
          options: lines.map((line) => ({
            value: line.id,
            label: `${textOf(line.quantity)} × ${textOf(line.name)}`,
          })),
          required: true,
        });

        corrected = [];

        for (const line of lines.filter(({ id }) => chosen.includes(id))) {
          corrected.push(
            deductsAdvance(line)
              ? await this.giveBack(ui, line)
              : { source_line_id: line.id, quantity: Number(line.quantity) },
          );
        }
      }

      if (corrected.length === 0) {
        throw new EufaturoError("The document has no lines to correct.");
      }

      const sequence = await this.sequence(ui, api, flags["sequence-id"]);

      const note = await ui.spin(`Creating ${kind} note...`, () =>
        api.act(`${pathOf(documents.path, document.id)}/${kind}-note`, {
          sequence_id: sequence,
          date,
          lines: corrected,
          ...(flags.reason === undefined ? {} : { reason: flags.reason }),
        }),
      );

      this.respond(note);

      ui.success(`Draft ${kind} note \`${note?.id ?? ""}\` created.`);
      ui.info(
        `Issue it with \`eufaturo document:finalize ${note?.id ?? ""}\`.`,
      );
    }

    /** All of an advance goes back as the line it is, and part of it as an amount. */
    async giveBack(ui: Ui, line: FlatRecord): Promise<NoteLine> {
      const all = deductedCents(line);
      const amount = cents(
        await ui.text({
          label: `How much of ${textOf(line.name)} to give back`,
          hint: "Before VAT",
          defaultValue: (all / 100).toFixed(2),
          required: true,
          validate: complaint(cents),
        }),
      );

      return amount === all
        ? { source_line_id: line.id, quantity: Number(line.quantity) }
        : { source_line_id: line.id, amount };
    }
  };
}
