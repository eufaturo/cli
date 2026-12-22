import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import {
  observationFlag,
  productArg,
  StockCommand,
  variantFlags,
} from "../../core/stock-command.js";

export default class StockAdd extends StockCommand {
  static override description = "Add to a product's stock";

  static override examples = cli(
    "stock:add",
    'stock:add "My Product" --location-id="My Warehouse" --quantity=10',
  );

  static override args = productArg;

  static override flags = {
    ...variantFlags,
    "location-id": Flags.string({
      description: "The warehouse or store it goes into, by ID or name",
    }),
    quantity: Flags.string({ description: "How many units, such as 2 or 1.5" }),
    ...observationFlag,
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(StockAdd);
    const ui = this.open("Add Stock", flags);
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
    const quantity = await this.quantity(
      ui,
      "quantity",
      "Quantity",
      flags.quantity,
    );

    const movement = await ui.spin("Adding stock...", () =>
      api.create(`${stocked.path}/movements`, {
        type: "in",
        location_id: location.id,
        quantity,
        observation: flags.observation,
      }),
    );

    this.respond(movement);

    ui.success(
      `${quantity} of \`${stocked.name}\` added to \`${location.name}\`.`,
    );
  }
}
