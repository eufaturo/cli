import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { complaint, integer } from "../../core/input.js";
import { textOf } from "../../core/records.js";
import { pathOf } from "../../core/resource-command.js";
import {
  productArg,
  VariantCommand,
  variantFlags,
} from "../../core/variant-command.js";
import { products } from "../../resources/products.js";

export default class ProductDeposit extends VariantCommand {
  static override description =
    "Set how many drink containers with a deposit (Volta) each unit of a product has";

  static override examples = cli(
    "product:deposit",
    'product:deposit "My Product" --containers=1',
    'product:deposit "My Product" --variant="Pack of 6" --containers=6',
  );

  static override args = productArg;

  static override flags = {
    ...variantFlags,
    containers: Flags.string({
      description: "1 for a bottle, 6 for a pack of six, 0 for no deposit",
    }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ProductDeposit);
    const ui = this.open("Set Product Deposit", flags);
    const api = this.records(ui, flags.company);
    const { name, product, variant } = await this.variant(
      ui,
      api,
      args.product,
      flags.variant,
    );
    const form = this.form(ui, { flags });

    const updated = await form.submit(async () => {
      const containers = integer(
        await form.field("deposit_container_count", {
          flag: "containers",
          prompt: (current) =>
            ui.text({
              label: "Drink containers in each unit",
              defaultValue: current ?? textOf(variant.deposit_container_count),
              required: true,
              validate: complaint(integer),
            }),
        }),
      );

      return ui.spin("Setting deposit...", () =>
        api.update(
          pathOf(`${pathOf(products.path, product.id)}/variants`, variant.id),
          { deposit_container_count: containers },
        ),
      );
    });

    this.respond(updated);

    const count = updated.deposit_container_count;

    ui.success(
      count === 0
        ? `Deposit of \`${name}\` removed.`
        : `Deposit of \`${name}\` set to ${textOf(count)} ${count === 1 ? "container" : "containers"} in each unit.`,
    );
  }
}
