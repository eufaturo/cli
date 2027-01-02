import { cli, listFlags } from "@laravel/baton/oclif";
import { companyFlag } from "../../core/command.js";
import { OptionCommand } from "../../core/option-command.js";
import { recordsIn } from "../../core/records.js";
import { productArg } from "../../core/variant-command.js";
import { productOptions } from "../../resources/options.js";

export default class ProductOptionList extends OptionCommand {
  static override description =
    "List a product's options, or the shared ones any product can use";

  static override examples = cli(
    "product-option:list",
    'product-option:list "My Product"',
  );

  static override args = productArg;

  static override flags = { ...companyFlag, ...listFlags };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ProductOptionList);
    const ui = this.open("Product Options", flags);
    const api = this.records(ui, flags.company);

    const options =
      args.product === undefined
        ? undefined
        : recordsIn(await this.product(ui, api, args.product), "options");

    await this.browse(
      ui,
      options === undefined
        ? this.pages(api, productOptions.path, {})
        : async () => ({
            items: [...options],
            last: true,
            total: options.length,
          }),
      {
        label: "Product option",
        fetching: "Fetching product options...",
        empty:
          options === undefined
            ? "No shared product options yet."
            : "This product has no options.",
        id: ({ id }) => id,
        columns: productOptions.columns,
      },
    );
  }
}
