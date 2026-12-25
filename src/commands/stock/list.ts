import { cli, listFlags } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { StockCommand } from "../../core/stock-command.js";
import { variantFlags } from "../../core/variant-command.js";
import { stockMovements } from "../../resources/settings.js";

export default class StockList extends StockCommand {
  static override description =
    "List stock movements, of every product or one of them";

  static override examples = cli(
    "stock:list",
    'stock:list --product="My Product" --json',
  );

  static override flags = {
    ...variantFlags,
    ...listFlags,
    product: Flags.string({
      description: "Only this product's, by ID, name or code",
    }),
    variant: Flags.string({
      description:
        "Only this variant of the product, by ID, name, SKU or barcode",
      dependsOn: ["product"],
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(StockList);
    const ui = this.open("Stock Movements", flags);
    const api = this.records(ui, flags.company);

    const path =
      flags.product === undefined
        ? stockMovements.path
        : `${(await this.stocked(ui, api, flags.product, flags.variant)).path}/movements`;

    await this.browse(ui, this.pages(api, path, { include: "location" }), {
      label: "Stock movement",
      fetching: "Fetching stock movements...",
      empty: "No stock movements yet.",
      id: ({ id }) => id,
      columns: stockMovements.columns,
    });
  }
}
