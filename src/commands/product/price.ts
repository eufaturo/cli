import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { cents } from "../../core/input.js";
import { currentPrices, replacePrices } from "../../core/prices.js";
import { recordsIn, textOf } from "../../core/records.js";
import {
  productArg,
  VariantCommand,
  variantsFlags,
} from "../../core/variant-command.js";
import { priceGroups } from "../../resources/settings.js";

export default class ProductPrice extends VariantCommand {
  static override description =
    "Set a product's price in a price group, in one or more of its variants";

  static override examples = cli(
    "product:price",
    'product:price "My Product" --price=12.50',
    'product:price "My Product" --variant="Large" --price-group-id="Wholesale" --price=9.00',
    'product:price "My Product" --all-variants --price=12.50',
  );

  static override args = productArg;

  static override flags = {
    ...variantsFlags,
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
    const group = await this.chosenOrDefault(
      ui,
      api,
      priceGroups,
      "price-group-id",
      flags["price-group-id"],
    );
    const vat = `${product.prices_include_vat === true ? "with" : "without"} VAT`;
    const price = given ?? (await this.amount(ui, "price", `Price, ${vat}`));

    const updated = await ui.spin("Setting price...", () =>
      replacePrices(
        api,
        current.map(({ name, variant, prices }) => {
          const before = prices.find(
            ({ price_group_id }) => price_group_id === group,
          );

          return {
            name,
            variant,
            prices: [
              ...prices.filter((other) => other !== before),
              {
                price_group_id: group,
                price,
                compare_price:
                  compare === undefined
                    ? (before?.compare_price ?? null)
                    : comparePrice,
              },
            ],
          };
        }),
      ),
    );

    this.respond(updated.length === 1 ? updated[0] : updated);

    for (const [index, record] of updated.entries()) {
      const set = recordsIn(record, "prices").find(
        ({ price_group_id }) => price_group_id === group,
      );

      ui.success(
        `Price of \`${chosen[index]?.name}\` in \`${textOf(set?.price_group)}\` set to ${textOf(set?.price)}, ${vat}.`,
      );
    }
  }
}
