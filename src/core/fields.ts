import type { Ui } from "@laravel/baton/headless";
import { booleanFlag } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { complaint, decimal, integer } from "./input.js";
import { readOptions } from "./options.js";
import { type FlatRecord, textOf } from "./records.js";
import { type Field, flagOf, lastPart } from "./resource.js";

type StringFlag = ReturnType<typeof Flags.string>;

export function flagsFor(fields: readonly Field[]): Record<string, StringFlag> {
  return Object.fromEntries(
    fields.map((field) => {
      const { description } = field;

      switch (field.kind) {
        case "boolean":
          return [flagOf(field), booleanFlag({ description })];
        case "choice":
          return [
            flagOf(field),
            Flags.string({ description, options: Object.keys(field.options) }),
          ];
        case "options":
          return [flagOf(field), Flags.string({ description, multiple: true })];
        default:
          return [flagOf(field), Flags.string({ description })];
      }
    }),
  ) as Record<string, StringFlag>;
}

/** What goes in the request for what was typed. An empty answer clears the field. */
export function valueFor(field: Field, raw: string): unknown {
  if (field.kind === "boolean") {
    return raw === "true";
  }

  if (raw === "") {
    return null;
  }

  switch (field.kind) {
    case "integer":
      return integer(raw);
    case "decimal":
      return decimal(raw);
    case "options":
      return readOptions(raw);
    default:
      return raw;
  }
}

export const currentValue = (field: Field, record: FlatRecord): string => {
  if (field.current !== undefined) {
    return field.current(record);
  }

  const value = record[lastPart(field.key)];

  return typeof value === "boolean" ? String(value) : textOf(value);
};

/** Asks for a field that isn't a reference; those are picked from their own list. */
export async function askFor(
  ui: Ui,
  field: Field,
  current: string | undefined,
): Promise<string> {
  const defaultValue = current ?? field.fallback ?? "";

  switch (field.kind) {
    case "boolean":
      return String(
        await ui.confirm({
          label: field.label,
          defaultValue: defaultValue === "true",
        }),
      );
    case "choice":
      return ui.select({
        label: field.label,
        options: Object.entries(field.options).map(([value, label]) => ({
          value,
          label,
        })),
        defaultValue,
      });
    default:
      return ui.text({
        label: field.label,
        defaultValue,
        required: field.required === true,
        ...(field.kind === "integer"
          ? {
              validate: (value: string) =>
                /^\d*$/.test(value) ? undefined : "Enter a whole number.",
            }
          : {}),
        ...(field.kind === "decimal"
          ? {
              validate: (value: string) =>
                value === "" ? undefined : complaint(decimal)(value),
            }
          : {}),
      });
  }
}
