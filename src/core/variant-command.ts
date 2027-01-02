import type { Ui } from "@laravel/baton/headless";
import { Args, Flags } from "@oclif/core";
import type { RecordsApi } from "../api/records.js";
import { products } from "../resources/products.js";
import { companyFlag } from "./command.js";
import { EufaturoError } from "./errors.js";
import { type FlatRecord, recordsIn, textOf } from "./records.js";
import { sentence } from "./resource.js";
import { pathOf, ResourceCommand } from "./resource-command.js";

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

/** For a command that can change several variants at once. */
export const variantsFlags = {
  ...companyFlag,
  variant: Flags.string({
    description:
      "One of the product's variants, by ID, name, SKU or barcode. Repeatable. Only needed when it has more than one",
    multiple: true,
  }),
  "all-variants": Flags.boolean({
    description: "Every variant of the product",
    exclusive: ["variant"],
  }),
};

export type NamedVariant = { name: string; variant: FlatRecord };

/** For what the API keeps by variant, such as stock and prices. */
export abstract class VariantCommand extends ResourceCommand {
  protected async variant(
    ui: Ui,
    api: RecordsApi,
    wanted: string | undefined,
    variant: string | undefined,
  ): Promise<{ name: string; product: FlatRecord; variant: FlatRecord }> {
    const product = await this.productOf(ui, api, wanted);
    const variants = recordsIn(product, "variants");
    const chosen = await this.variantOf(ui, product, variants, variant);

    return { product, ...named(product, variants, chosen) };
  }

  /** The variants to change: those named, every one, or those a person picks. */
  protected async variants(
    ui: Ui,
    api: RecordsApi,
    wanted: string | undefined,
    flags: { variant?: string[] | undefined; "all-variants"?: boolean },
  ): Promise<{ product: FlatRecord; chosen: NamedVariant[] }> {
    const product = await this.productOf(ui, api, wanted);
    const variants = recordsIn(product, "variants");
    let chosen: readonly FlatRecord[];

    if (flags["all-variants"] === true && variants.length > 0) {
      chosen = variants;
    } else if (flags.variant !== undefined) {
      const given: FlatRecord[] = [];

      for (const one of flags.variant) {
        given.push(await this.variantOf(ui, product, variants, one));
      }

      chosen = variants.filter((variant) => given.includes(variant));
    } else if (variants.length > 1 && this.isInteractive) {
      const ids = await ui.multiselect({
        label: "Variants",
        options: variants.map(({ id, name }) => ({
          value: id,
          label: textOf(name),
        })),
        required: true,
      });

      chosen = variants.filter(({ id }) => ids.includes(id));
    } else {
      chosen = [await this.variantOf(ui, product, variants, undefined)];
    }

    return {
      product,
      chosen: chosen.map((variant) => named(product, variants, variant)),
    };
  }

  private async productOf(
    ui: Ui,
    api: RecordsApi,
    wanted: string | undefined,
  ): Promise<FlatRecord> {
    const id =
      wanted === undefined
        ? (await this.pick(ui, api, products, products.path)).id
        : await this.idOf(ui, api, products, products.path, wanted);

    return ui.spin("Fetching product...", () =>
      api.get(pathOf(products.path, id), { include: "variants" }),
    );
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
      throw new EufaturoError(`${named} has no variants.`);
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
}

/** A variant as people know it, which is by its product when it is the only one. */
const named = (
  product: FlatRecord,
  variants: readonly FlatRecord[],
  variant: FlatRecord,
): NamedVariant => ({
  name:
    variants.length > 1
      ? `${textOf(product.name)}, ${textOf(variant.name)}`
      : textOf(product.name),
  variant,
});

export function onlyOne<T extends { id: string }>(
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
