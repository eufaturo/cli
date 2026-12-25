import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { EufaturoError } from "../../core/errors.js";
import { observationFlag, StockCommand } from "../../core/stock-command.js";
import { productArg, variantFlags } from "../../core/variant-command.js";

export default class StockTransfer extends StockCommand {
  static override description =
    "Move a product's stock from one place to another";

  static override examples = cli(
    "stock:transfer",
    'stock:transfer "My Product" --from-location-id="My Warehouse" --to-location-id=<id> --quantity=5',
  );

  static override args = productArg;

  static override flags = {
    ...variantFlags,
    "from-location-id": Flags.string({
      description: "The warehouse or store it leaves, by ID or name",
    }),
    "to-location-id": Flags.string({
      description: "The warehouse or store it goes to, by ID or name",
    }),
    quantity: Flags.string({ description: "How many units, such as 2 or 1.5" }),
    ...observationFlag,
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(StockTransfer);
    const ui = this.open("Transfer Stock", flags);
    const api = this.records(ui, flags.company);
    const stocked = await this.stocked(ui, api, args.product, flags.variant);
    const from = await this.location(
      ui,
      api,
      stocked,
      "from-location-id",
      "From",
      flags["from-location-id"],
    );
    const to = await this.location(
      ui,
      api,
      stocked,
      "to-location-id",
      "To",
      flags["to-location-id"],
    );

    if (from.id === to.id) {
      throw new EufaturoError("Stock can't be moved to where it already is.", {
        code: "invalid_input",
        exitCode: 2,
      });
    }

    const quantity = await this.quantity(
      ui,
      "quantity",
      "Quantity",
      flags.quantity,
    );

    const movement = await ui.spin("Transferring stock...", () =>
      api.create(`${stocked.path}/movements/transfer`, {
        from_location_id: from.id,
        to_location_id: to.id,
        quantity,
        observation: flags.observation,
      }),
    );

    this.respond(movement);

    ui.success(
      `${quantity} of \`${stocked.name}\` moved from \`${from.name}\` to \`${to.name}\`.`,
    );
  }
}
