import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { companyFlag } from "../../core/command.js";
import { OptionCommand } from "../../core/option-command.js";
import { textOf } from "../../core/records.js";
import { pathOf } from "../../core/resource-command.js";
import { productArg } from "../../core/variant-command.js";
import { productOptions } from "../../resources/options.js";
import { products } from "../../resources/products.js";

export default class ProductOptionCreate extends OptionCommand {
  static override description =
    "Add an option to a product, such as its size, with the value its variants have now";

  static override examples = cli(
    "product-option:create",
    'product-option:create "My Product" --name=Size --value=M',
    'product-option:create "My Product" --option-id=Colour --value=Red',
  );

  static override args = productArg;

  static override flags = {
    ...companyFlag,
    name: Flags.string({
      description: "The name of a new option, which only this product has",
      exclusive: ["option-id"],
    }),
    "option-id": Flags.string({
      description: "A shared option to use instead, by ID or name",
    }),
    value: Flags.string({
      description: "The value the variants it already has take",
    }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ProductOptionCreate);
    const ui = this.open("Create Product Option", flags);
    const api = this.records(ui, flags.company);
    const product = await this.product(ui, api, args.product);
    const shared =
      flags["option-id"] === undefined
        ? undefined
        : await this.idOf(
            ui,
            api,
            productOptions,
            productOptions.path,
            flags["option-id"],
          );
    const form = this.form(ui, { flags });

    const option = await form.submit(async () => {
      const named =
        shared === undefined
          ? {
              name: await form.field("name", {
                prompt: (current) =>
                  ui.text({
                    label: "Name",
                    placeholder: "Size",
                    defaultValue: current ?? "",
                    required: true,
                  }),
              }),
            }
          : { option_id: shared };

      const value = await form.field("value", {
        prompt: (current) =>
          ui.text({
            label: "Value of the variants it has now",
            placeholder: "M",
            defaultValue: current ?? "",
            required: true,
          }),
      });

      return ui.spin("Creating product option...", () =>
        api.create(`${pathOf(products.path, product.id)}/options`, {
          ...named,
          value,
        }),
      );
    });

    this.respond(option);

    ui.success(
      `Product option \`${textOf(option.name)}\` created in \`${textOf(product.name)}\`.`,
    );
  }
}
