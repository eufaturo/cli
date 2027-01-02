import type { Ui } from "@laravel/baton/headless";
import { EufaturoError } from "./errors.js";
import { type FlatRecord, recordsIn, textOf } from "./records.js";

/** A variant's value of one of its product's options, as the API takes it. */
export type OptionValue = { name: string; value: string };

export const sameName = (one: string, other: string): boolean =>
  one.trim().toLowerCase() === other.trim().toLowerCase();

/** `Size=XL`, one on each line. */
export function readOptions(raw: string): OptionValue[] {
  return raw.split("\n").map((line) => {
    const at = line.indexOf("=");
    const name = line.slice(0, Math.max(at, 0)).trim();
    const value = line.slice(at + 1).trim();

    if (name === "" || value === "") {
      throw new EufaturoError(
        `\`${line}\` is not an option and its value. Write it as \`Size=XL\`.`,
        { code: "invalid_input", exitCode: 2 },
      );
    }

    return { name, value };
  });
}

export const writeOptions = (options: readonly OptionValue[]): string =>
  options.map(({ name, value }) => `${name}=${value}`).join("\n");

export const optionsOf = (variant: FlatRecord): OptionValue[] =>
  (Array.isArray(variant.option_values) ? variant.option_values : []).map(
    (option) => ({ name: textOf(option.name), value: textOf(option.value) }),
  );

/** The API wants a value for every option, so those not given go along as they are. */
export const mergeOptions = (
  current: readonly OptionValue[],
  given: readonly OptionValue[],
): OptionValue[] => [
  ...current.filter(
    ({ name }) => !given.some((option) => sameName(option.name, name)),
  ),
  ...given,
];

/** Asks for a value of each option the product has. */
export async function askForOptions(
  ui: Ui,
  product: FlatRecord,
  current: readonly OptionValue[],
): Promise<OptionValue[]> {
  const options = recordsIn(product, "options");
  const answers: OptionValue[] = [];

  if (options.length === 0) {
    throw new EufaturoError(
      `\`${textOf(product.name)}\` has no options. Add one with \`eufaturo product-option:create\` first.`,
      { code: "invalid_input" },
    );
  }

  for (const option of options) {
    const name = textOf(option.name);
    const values = valuesOf(option).map(({ value }) => value);
    const now = current.find((given) => sameName(given.name, name))?.value;

    answers.push({
      name,
      value:
        // A shared option only takes the values it has; any other gets the new ones added.
        option.shared === true
          ? await ui.select({
              label: name,
              options: values.map((value) => ({ value, label: value })),
              ...(now === undefined ? {} : { defaultValue: now }),
            })
          : await ui.text({
              label: name,
              defaultValue: now ?? "",
              required: true,
              ...(values.length === 0
                ? {}
                : { hint: `Values so far: ${values.join(", ")}.` }),
            }),
    });
  }

  return answers;
}

export const valuesOf = (option: FlatRecord): { id: string; value: string }[] =>
  (Array.isArray(option.values) ? option.values : []).map((value) => ({
    id: textOf(value.id),
    value: textOf(value.value),
  }));
