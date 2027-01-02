import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { companyFlag } from "../../core/command.js";
import { OptionCommand, optionArgs } from "../../core/option-command.js";
import { textOf } from "../../core/records.js";

export default class ProductOptionUpdate extends OptionCommand {
  static override description = "Rename one of a product's own options";

  static override examples = cli(
    "product-option:update",
    'product-option:update "My Product" Size --name="Bottle size"',
  );

  static override args = optionArgs;

  static override flags = {
    ...companyFlag,
    name: Flags.string({ description: "Its new name" }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ProductOptionUpdate);
    const ui = this.open("Update Product Option", flags);
    const api = this.records(ui, flags.company);
    const product = await this.product(ui, api, args.product);
    const before = await this.option(ui, product, args.option);
    const form = this.form(ui, { flags });

    const option = await form.submit(async () => {
      const name = await form.field("name", {
        prompt: (current) =>
          ui.text({
            label: "Name",
            defaultValue: current ?? before.name,
            required: true,
          }),
      });

      return ui.spin("Updating product option...", () =>
        api.update(before.path, { name }),
      );
    });

    this.respond(option);

    ui.success(`Product option \`${textOf(option.name)}\` updated.`);
  }
}
