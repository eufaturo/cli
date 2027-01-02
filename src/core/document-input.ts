import { Flags } from "@oclif/core";
import { EufaturoError } from "./errors.js";
import { cents, decimal } from "./input.js";
import { type FlatRecord, inCents, recordsIn, textOf } from "./records.js";

export const sequenceFlag = {
  "sequence-id": Flags.string({
    description:
      "The sequence it is numbered in, by ID or name. Default: the default one",
  }),
};

export const dateFlag = {
  date: Flags.string({
    description: "The date, as 2026-12-31. Default: today",
  }),
};

export const DOCUMENT_TYPES = {
  invoice: "Invoice",
  simplified_invoice: "Simplified invoice",
  invoice_receipt: "Invoice receipt",
  proforma: "Proforma",
  quote: "Quote",
  order: "Order",
  transport: "Transport guide",
  shipping: "Shipping guide",
  devolution: "Return guide",
  consignment: "Consignment guide",
  own_assets: "Own assets guide",
} as const;

export type NoteLine =
  | { source_line_id: string; quantity: number }
  | { source_line_id: string; amount: number };

/** The lines a note corrects: every one in full, or those given as `<line id>:<quantity>`. */
export function noteLines(
  document: FlatRecord,
  given: readonly string[] | undefined,
): NoteLine[] {
  return (given ?? []).map((raw) => {
    const [id = "", quantity] = raw.split(":");
    const line = correctable(document).find((line) => line.id === id);

    if (line === undefined) {
      throw new EufaturoError(`The document has no line \`${id}\`.`, {
        code: "resource_not_found",
      });
    }

    return {
      source_line_id: id,
      quantity:
        quantity === undefined
          ? Number(textOf(line.quantity))
          : decimal(quantity),
    };
  });
}

/** Whether a line deducts an advance, which a credit note can give back in part. */
export const deductsAdvance = (line: FlatRecord): boolean =>
  typeof line.advance_id === "string";

/** What a line deducts of its advance, before VAT. The API shows it as a negative amount. */
export const deductedCents = (line: FlatRecord): number =>
  Math.abs(inCents(line.total_without_tax));

/** The advances a credit note gives back, each as `<advance id>:<amount>`, or its ID alone for all of it. */
export function advanceLines(
  document: FlatRecord,
  given: readonly string[],
): NoteLine[] {
  return given.map((raw) => {
    const [wanted = "", amount] = raw.split(":");
    const lines = correctable(document).filter(
      (line) =>
        deductsAdvance(line) && [line.id, line.advance_id].includes(wanted),
    );
    const [line] = lines;

    if (line === undefined) {
      throw new EufaturoError(
        `The document deducts no advance \`${wanted}\`.`,
        {
          code: "resource_not_found",
        },
      );
    }

    if (lines.length > 1) {
      throw new EufaturoError(
        `The document deducts advance \`${wanted}\` in more than one line. Use the line's ID: ${lines.map(({ id }) => `\`${id}\``).join(", ")}.`,
        { code: "resource_ambiguous" },
      );
    }

    return amount === undefined
      ? { source_line_id: line.id, quantity: Number(textOf(line.quantity)) }
      : { source_line_id: line.id, amount: cents(amount) };
  });
}

/**
 * Lines of text have nothing to correct, and the deposit on drink containers follows the drinks: the
 * API works it out, and refuses a note that names it.
 */
export const correctable = (document: FlatRecord): readonly FlatRecord[] =>
  recordsIn(document, "lines").filter(
    ({ line_type, is_container_deposit }) =>
      line_type === "product" && is_container_deposit !== true,
  );
