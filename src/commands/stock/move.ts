import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { observationFlag, StockCommand } from "../../core/stock-command.js";
import { productArg, variantFlags } from "../../core/variant-command.js";

type Movement = {
  verb: "add" | "remove";
  type: "in" | "out";
  title: string;
  description: string;
  where: string;
  spinner: string;
  done: (quantity: number, product: string, location: string) => string;
};

/** Adding stock and taking it out differ only in their direction and their words. */
function moveCommand(movement: Movement) {
  return class Move extends StockCommand {
    static override description = movement.description;

    static override examples = cli(
      `stock:${movement.verb}`,
      `stock:${movement.verb} "My Product" --location-id="My Warehouse" --quantity=10`,
    );

    static override args = productArg;

    static override flags = {
      ...variantFlags,
      "location-id": Flags.string({ description: movement.where }),
      quantity: Flags.string({
        description: "How many units, such as 2 or 1.5",
      }),
      ...observationFlag,
    };

    async run(): Promise<void> {
      const { args, flags } = await this.parse(Move);
      const ui = this.open(movement.title, flags);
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

      const record = await ui.spin(movement.spinner, () =>
        api.create(`${stocked.path}/movements`, {
          type: movement.type,
          location_id: location.id,
          quantity,
          observation: flags.observation,
        }),
      );

      this.respond(record);

      ui.success(movement.done(quantity, stocked.name, location.name));
    }
  };
}

export const StockAdd = moveCommand({
  verb: "add",
  type: "in",
  title: "Add Stock",
  description: "Add to a product's stock",
  where: "The warehouse or store it goes into, by ID or name",
  spinner: "Adding stock...",
  done: (quantity, product, location) =>
    `${quantity} of \`${product}\` added to \`${location}\`.`,
});

export const StockRemove = moveCommand({
  verb: "remove",
  type: "out",
  title: "Remove Stock",
  description: "Take from a product's stock",
  where: "The warehouse or store it comes out of, by ID or name",
  spinner: "Removing stock...",
  done: (quantity, product, location) =>
    `${quantity} of \`${product}\` removed from \`${location}\`.`,
});
