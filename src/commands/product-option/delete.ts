import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { companyFlag } from "../../core/command.js";
import { OptionCommand, optionArgs } from "../../core/option-command.js";
import { textOf } from "../../core/records.js";

export default class ProductOptionDelete extends OptionCommand {
  static override description =
    "Take an option off a product and its variants. A shared one stays for other products";

  static override examples = cli(
    "product-option:delete",
    'product-option:delete "My Product" Size --force',
  );

  static override args = optionArgs;

  static override flags = {
    ...companyFlag,
    force: Flags.boolean({ description: "Skip confirmation" }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ProductOptionDelete);
    const ui = this.open("Delete Product Option", flags);
    const api = this.records(ui, flags.company);
    const product = await this.product(ui, api, args.product);
    const { name, path } = await this.option(ui, product, args.option);

    await this.destroy(
      ui,
      {
        confirm: `Delete product option \`${name}\` from \`${textOf(product.name)}\`?`,
        spinner: "Deleting product option...",
        json: "Product option deleted.",
        done: `Product option \`${name}\` deleted from \`${textOf(product.name)}\`.`,
      },
      () => api.delete(path),
    );
  }
}
