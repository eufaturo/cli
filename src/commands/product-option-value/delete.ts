import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { companyFlag } from "../../core/command.js";
import { OptionCommand, valueArgs } from "../../core/option-command.js";
import { pathOf } from "../../core/resource-command.js";

export default class ProductOptionValueDelete extends OptionCommand {
  static override description =
    "Delete a value of one of a product's own options, once no variant has it";

  static override examples = cli(
    "product-option-value:delete",
    'product-option-value:delete "My Product" Size XL --force',
  );

  static override args = valueArgs;

  static override flags = {
    ...companyFlag,
    force: Flags.boolean({ description: "Skip confirmation" }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ProductOptionValueDelete);
    const ui = this.open("Delete Product Option Value", flags);
    const api = this.records(ui, flags.company);
    const product = await this.product(ui, api, args.product);
    const { name, path, option } = await this.option(ui, product, args.option);
    const value = await this.value(ui, option, args.value);

    await this.destroy(
      ui,
      {
        confirm: `Delete product option value \`${value.text}\` from \`${name}\`?`,
        spinner: "Deleting product option value...",
        json: "Product option value deleted.",
        done: `Product option value \`${value.text}\` deleted from \`${name}\`.`,
      },
      () => api.delete(pathOf(`${path}/values`, value.id)),
    );
  }
}
