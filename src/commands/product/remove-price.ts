import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { EufaturoError } from "../../core/errors.js";
import { currentPrices, replacePrices } from "../../core/prices.js";
import { type FlatRecord, recordsIn, textOf } from "../../core/records.js";
import {
  onlyOne,
  productArg,
  VariantCommand,
  variantsFlags,
} from "../../core/variant-command.js";

export default class ProductRemovePrice extends VariantCommand {
  static override description =
    "Remove a product's price from a price group, in one or more of its variants";

  static override examples = cli(
    "product:remove-price",
    'product:remove-price "My Product" --price-group-id="Wholesale" --force',
    'product:remove-price "My Product" --all-variants --price-group-id="Wholesale"',
  );

  static override args = productArg;

  static override flags = {
    ...variantsFlags,
    "price-group-id": Flags.string({
      description: "The price group, by ID or name",
    }),
    force: Flags.boolean({ description: "Skip confirmation" }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ProductRemovePrice);
    const ui = this.open("Remove Product Price", flags);
    const api = this.records(ui, flags.company);
    const { product, chosen } = await this.variants(
      ui,
      api,
      args.product,
      flags,
    );
    const current = chosen.map((one) => ({
      ...one,
      prices: currentPrices(one),
    }));
    const groups = groupsOf(chosen.map(({ variant }) => variant));
    const wanted = flags["price-group-id"];

    if (groups.length === 0) {
      throw new EufaturoError(`\`${textOf(product.name)}\` has no prices.`, {
        code: "resource_not_found",
      });
    }

    if (wanted === undefined && !this.isInteractive) {
      throw new EufaturoError(
        "Say which price group, with `--price-group-id`.",
        { code: "invalid_input", exitCode: 2 },
      );
    }

    const word =
      wanted ??
      (await ui.select({
        label: "Price group",
        options: groups.map(({ id, name }) => ({ value: id, label: name })),
      }));
    const group = onlyOne(
      groups.filter(
        ({ id, name }) =>
          id === word || name.toLowerCase() === word.toLowerCase(),
      ),
      `price of \`${textOf(product.name)}\` in a price group`,
      word,
    );
    // A variant without a price there has nothing to remove.
    const changes = current.filter(({ prices }) =>
      prices.some(({ price_group_id }) => price_group_id === group.id),
    );
    const names = changes.map(({ name }) => `\`${name}\``).join(", ");

    if (group.isDefault) {
      ui.warning(
        `\`${group.name}\` is the default price group. What the product costs you is kept with this price, so it goes too.`,
      );
    }

    await this.destroy(
      ui,
      {
        confirm: `Remove price of ${names} from \`${group.name}\`?`,
        spinner: "Removing price...",
        json: "Product price removed.",
        done: `Price of ${names} removed from \`${group.name}\`.`,
      },
      async () => {
        await replacePrices(
          api,
          changes.map(({ name, variant, prices }) => ({
            name,
            variant,
            prices: prices.filter(
              ({ price_group_id }) => price_group_id !== group.id,
            ),
          })),
        );
      },
    );
  }
}

/** The price groups any of the variants has a price in. */
function groupsOf(
  variants: readonly FlatRecord[],
): { id: string; name: string; isDefault: boolean }[] {
  const groups = new Map(
    variants
      .flatMap((variant) => recordsIn(variant, "prices"))
      .map((price) => [
        String(price.price_group_id),
        {
          id: String(price.price_group_id),
          name: textOf(price.price_group),
          isDefault: price.is_default === true,
        },
      ]),
  );

  return [...groups.values()];
}
