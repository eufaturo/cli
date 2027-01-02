import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { companyFlag } from "../../core/command.js";
import { OptionCommand, valueArgs } from "../../core/option-command.js";
import { pathOf } from "../../core/resource-command.js";

export default class ProductOptionValueUpdate extends OptionCommand {
  static override description =
    "Rename a value of one of a product's own options, on every variant that has it";

  static override examples = cli(
    "product-option-value:update",
    'product-option-value:update "My Product" Size XL --name="Extra large"',
  );

  static override args = valueArgs;

  static override flags = {
    ...companyFlag,
    name: Flags.string({ description: "How the value reads from now on" }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ProductOptionValueUpdate);
    const ui = this.open("Update Product Option Value", flags);
    const api = this.records(ui, flags.company);
    const product = await this.product(ui, api, args.product);
    const { path, option } = await this.option(ui, product, args.option);
    const before = await this.value(ui, option, args.value);
    const form = this.form(ui, { flags });
    let renamed = before.text;

    const updated = await form.submit(async () => {
      const value = await form.field<string>("value", {
        flag: "name",
        prompt: (current) =>
          ui.text({
            label: "Name",
            defaultValue: current ?? before.text,
            required: true,
          }),
      });

      renamed = value;

      return ui.spin("Updating product option value...", () =>
        api.update(pathOf(`${path}/values`, before.id), { value }),
      );
    });

    this.respond(updated);

    ui.success(`Product option value \`${renamed}\` updated.`);
  }
}
