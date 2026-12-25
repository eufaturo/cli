import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { observationFlag, StockCommand } from "../../core/stock-command.js";
import { productArg, variantFlags } from "../../core/variant-command.js";

export default class StockAdjust extends StockCommand {
  static override description =
    "Set a product's stock in one place to what was counted there";

  static override examples = cli(
    "stock:adjust",
    'stock:adjust "My Product" --location-id="My Warehouse" --counted-quantity=8',
  );

  static override args = productArg;

  static override flags = {
    ...variantFlags,
    "location-id": Flags.string({
      description: "The warehouse or store that was counted, by ID or name",
    }),
    "counted-quantity": Flags.string({
      description: "How many units are there, such as 8 or 1.5",
    }),
    ...observationFlag,
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(StockAdjust);
    const ui = this.open("Adjust Stock", flags);
    const api = this.records(ui, flags.company);
    const stocked = await this.stocked(ui, api, args.product, flags.variant);
    const location = await this.location(
      ui,
      api,
      stocked,
      "location-id",
      "Location",
      flags["location-id"],
    );
    const counted = await this.quantity(
      ui,
      "counted-quantity",
      "Counted quantity",
      flags["counted-quantity"],
    );

    const movement = await ui.spin("Adjusting stock...", () =>
      api.act(`${stocked.path}/movements/adjust`, {
        location_id: location.id,
        counted_quantity: counted,
        observation: flags.observation,
      }),
    );

    // No movement is made when the count is what the stock already was.
    this.respond(movement ?? null);

    if (movement === undefined) {
      ui.info(
        `Stock of \`${stocked.name}\` at \`${location.name}\` was already ${counted}.`,
      );

      return;
    }

    ui.success(
      `Stock of \`${stocked.name}\` at \`${location.name}\` set to ${counted}.`,
    );
  }
}
