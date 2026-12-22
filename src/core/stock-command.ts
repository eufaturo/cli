import type { Ui } from "@laravel/baton/headless";
import { Args, Flags } from "@oclif/core";
import type { RecordsApi } from "../api/records.js";
import { products } from "../resources/products.js";
import { warehouses } from "../resources/settings.js";
import { companyFlag } from "./command.js";
import { EufaturoError } from "./errors.js";
import { complaint, decimal } from "./input.js";
import { type FlatRecord, recordsIn, textOf } from "./records.js";
import { sentence } from "./resource.js";
import { looksLikeId, pathOf, ResourceCommand } from "./resource-command.js";

export const productArg = {
  product: Args.string({ description: "The product, by ID, name or code" }),
};

export const variantFlags = {
  ...companyFlag,
  variant: Flags.string({
    description:
      "Which of the product's variants, by ID, name, SKU or barcode. Only needed when it has more than one",
  }),
};

export const observationFlag = {
  observation: Flags.string({
    description: "A note kept with the movement",
  }),
};

/** What stock is kept of: a product, or one of its variants, and where the API keeps it. */
export type Stocked = { name: string; path: string };

type Location = { id: string; name: string };

export abstract class StockCommand extends ResourceCommand {
  protected async stocked(
    ui: Ui,
    api: RecordsApi,
    wanted: string | undefined,
    variant: string | undefined,
  ): Promise<Stocked> {
    const id =
      wanted === undefined
        ? (await this.pick(ui, api, products, products.path)).id
        : await this.idOf(ui, api, products, products.path, wanted);
    const product = await ui.spin("Fetching product...", () =>
      api.get(pathOf(products.path, id), { include: "variants" }),
    );
    const variants = recordsIn(product, "variants");
    const chosen = await this.variantOf(ui, product, variants, variant);

    return {
      name:
        variants.length > 1
          ? `${textOf(product.name)}, ${textOf(chosen.name)}`
          : textOf(product.name),
      path: `${pathOf(products.path, chosen.id)}/stock`,
    };
  }

  private async variantOf(
    ui: Ui,
    product: FlatRecord,
    variants: readonly FlatRecord[],
    wanted: string | undefined,
  ): Promise<FlatRecord> {
    const named = `\`${textOf(product.name)}\``;

    if (wanted !== undefined) {
      const word = wanted.toLowerCase();

      return onlyOne(
        variants.filter(({ id, name, sku, barcode }) =>
          [id, name, sku, barcode].some(
            (known) => textOf(known).toLowerCase() === word,
          ),
        ),
        `variant of ${named}`,
        wanted,
      );
    }

    if (variants[0] !== undefined && variants.length === 1) {
      return variants[0];
    }

    if (variants.length === 0) {
      throw new EufaturoError(`${named} has no variants to keep stock of.`);
    }

    if (!this.isInteractive) {
      throw new EufaturoError(
        `${named} has more than one variant. Pass one with \`--variant\`: ${variants.map(({ name }) => `\`${textOf(name)}\``).join(", ")}.`,
        { code: "invalid_input", exitCode: 2 },
      );
    }

    const id = await ui.select({
      label: "Variant",
      options: variants.map((variant) => ({
        value: variant.id,
        label: textOf(variant.name),
      })),
    });

    return variants.find((variant) => variant.id === id) as FlatRecord;
  }

  /**
   * A warehouse, or a store the product already has stock in: the API lists no others, so any
   * other store goes by its ID.
   */
  protected async location(
    ui: Ui,
    api: RecordsApi,
    stocked: Stocked,
    flag: string,
    label: string,
    wanted: string | undefined,
  ): Promise<Location> {
    if (wanted === undefined && !this.isInteractive) {
      throw new EufaturoError(
        `Pass the ${label.toLowerCase()} with \`--${flag}\`.`,
        { code: "invalid_input", exitCode: 2 },
      );
    }

    const known = await ui.spin("Fetching locations...", () =>
      this.locations(api, stocked),
    );

    if (wanted === undefined) {
      if (known.length === 0) {
        throw new EufaturoError(
          "There are no warehouses yet. Create one with `eufaturo warehouse:create`.",
          { code: "resource_not_found" },
        );
      }

      const id = await ui.select({
        label,
        options: known.map(({ id, name }) => ({ value: id, label: name })),
      });

      return known.find((location) => location.id === id) as Location;
    }

    if (looksLikeId(warehouses, wanted)) {
      return (
        known.find(({ id }) => id === wanted) ?? { id: wanted, name: wanted }
      );
    }

    const word = wanted.toLowerCase();

    return onlyOne(
      known.filter(({ name }) => name.toLowerCase() === word),
      "location",
      wanted,
    );
  }

  private async locations(
    api: RecordsApi,
    stocked: Stocked,
  ): Promise<Location[]> {
    const [all, rows] = await Promise.all([
      api.list(warehouses.path, warehouses.plural).all(),
      api.rows(`${stocked.path}/balance`),
    ]);

    const found = new Map<string, Location>();

    for (const { id, name } of [
      ...all,
      ...rows.map(({ location }) => location as FlatRecord),
    ]) {
      found.set(id, { id, name: textOf(name) });
    }

    return [...found.values()];
  }

  protected async quantity(
    ui: Ui,
    flag: string,
    label: string,
    given: string | undefined,
  ): Promise<number> {
    if (given === undefined && !this.isInteractive) {
      throw new EufaturoError(
        `Pass the ${label.toLowerCase()} with \`--${flag}\`.`,
        { code: "invalid_input", exitCode: 2 },
      );
    }

    return decimal(
      given ??
        (await ui.text({
          label,
          required: true,
          validate: complaint(decimal),
        })),
    );
  }
}

function onlyOne<T extends { id: string }>(
  matches: readonly T[],
  noun: string,
  wanted: string,
): T {
  if (matches[0] === undefined) {
    throw new EufaturoError(`No ${noun} called \`${wanted}\`.`, {
      code: "resource_not_found",
    });
  }

  if (matches.length > 1) {
    throw new EufaturoError(
      `${sentence(noun)} \`${wanted}\` could be more than one. Use its ID: ${matches.map(({ id }) => `\`${id}\``).join(", ")}.`,
      { code: "resource_ambiguous" },
    );
  }

  return matches[0];
}
