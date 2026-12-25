import { cli } from "@laravel/baton/oclif";
import { textOf } from "../../core/records.js";
import { StockCommand } from "../../core/stock-command.js";
import { productArg, variantFlags } from "../../core/variant-command.js";

export default class StockBalance extends StockCommand {
  static override description = "Show how much of a product is in each place";

  static override examples = cli(
    "stock:balance",
    'stock:balance "My Product" --json',
  );

  static override args = productArg;

  static override flags = variantFlags;

  async run(): Promise<void> {
    const { args, flags } = await this.parse(StockBalance);
    const ui = this.open("Stock Balance", flags);
    const api = this.records(ui, flags.company);
    const stocked = await this.stocked(ui, api, args.product, flags.variant);

    const rows = await ui.spin("Fetching stock...", () =>
      api.rows(`${stocked.path}/balance`),
    );

    this.respond(rows);

    if (rows.length === 0) {
      ui.info(`\`${stocked.name}\` has had no stock yet.`);

      return;
    }

    ui.details(
      rows.map((row) => ({
        label: textOf(row.location),
        value: `${textOf(row.quantity_in_stock)} (${textOf(row.quantity_in)} in, ${textOf(row.quantity_out)} out)`,
      })),
    );
  }
}
