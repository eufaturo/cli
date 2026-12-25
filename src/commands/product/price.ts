import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { EufaturoError } from "../../core/errors.js";
import { cents } from "../../core/input.js";
import {
  type FlatRecord,
  inCents,
  recordsIn,
  textOf,
} from "../../core/records.js";
import { pathOf } from "../../core/resource-command.js";
import {
  productArg,
  VariantCommand,
  variantFlags,
} from "../../core/variant-command.js";
import { products } from "../../resources/products.js";
import { priceGroups } from "../../resources/settings.js";

type Price = {
  price_group_id: string;
  price: number;
  compare_price: number | null;
};

export default class ProductPrice extends VariantCommand {
  static override description =
    "Set a product's price, or one of its variants', in a price group";

  static override examples = cli(
    "product:price",
    'product:price "My Product" --price=12.50',
    'product:price "My Product" --variant="Large" --price-group-id="Wholesale" --price=9.00',
  );

  static override args = productArg;

  static override flags = {
    ...variantFlags,
    price: Flags.string({
      description:
        "The price, with its cents, such as 12.50. It includes VAT when the product's prices do",
    }),
    "compare-price": Flags.string({
      description:
        "The price before a discount, or an empty value for none. Default: the one it has",
    }),
    "price-group-id": Flags.string({
      description: "The price group, by ID or name. Default: the default one",
    }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ProductPrice);
    const ui = this.open("Set Product Price", flags);
    const given = flags.price === undefined ? undefined : cents(flags.price);
    const compare = flags["compare-price"];
    const comparePrice =
      compare === undefined || compare === "" ? null : cents(compare);
    const api = this.records(ui, flags.company);
    const { name, product, variant } = await this.variant(
      ui,
      api,
      args.product,
      flags.variant,
    );
    const current = currentPrices(name, variant);
    const group = await this.chosenOrDefault(
      ui,
      api,
      priceGroups,
      "price-group-id",
      flags["price-group-id"],
    );
    const vat = `${product.prices_include_vat === true ? "with" : "without"} VAT`;
    const price = given ?? (await this.amount(ui, "price", `Price, ${vat}`));
    const before = current.find(
      ({ price_group_id }) => price_group_id === group,
    );

    const updated = await ui.spin("Setting price...", () =>
      api.update(`${pathOf(products.path, variant.id)}/prices`, {
        // The list replaces the prices it has, so those in other groups go along.
        prices: [
          ...current.filter((other) => other !== before),
          {
            price_group_id: group,
            price,
            compare_price:
              compare === undefined
                ? (before?.compare_price ?? null)
                : comparePrice,
          },
        ],
      }),
    );

    this.respond(updated);

    const set = recordsIn(updated, "prices").find(
      ({ price_group_id }) => price_group_id === group,
    );

    ui.success(
      `Price of \`${name}\` in \`${textOf(set?.price_group)}\` set to ${textOf(set?.price)}, ${vat}.`,
    );
  }
}

function currentPrices(name: string, variant: FlatRecord): Price[] {
  // Without knowing them, setting one price would erase the others.
  if (!Array.isArray(variant.prices)) {
    throw new EufaturoError(
      `Could not read the prices \`${name}\` has now, which have to be sent along.`,
      { code: "unreadable_response" },
    );
  }

  return recordsIn(variant, "prices").map((price) => ({
    price_group_id: String(price.price_group_id),
    price: inCents(price.price),
    compare_price:
      price.compare_price == null ? null : inCents(price.compare_price),
  }));
}
