import type { Ui } from "@laravel/baton/headless";
import { Flags } from "@oclif/core";
import type { RecordsApi } from "../api/records.js";
import { products } from "../resources/products.js";
import { warehouses } from "../resources/settings.js";
import { EufaturoError } from "./errors.js";
import { complaint, decimal } from "./input.js";
import { type FlatRecord, textOf } from "./records.js";
import { looksLikeId, pathOf } from "./resource-command.js";
import { onlyOne, VariantCommand } from "./variant-command.js";

export const observationFlag = {
  observation: Flags.string({
    description: "A note kept with the movement",
  }),
};

/** What stock is kept of: a product, or one of its variants, and where the API keeps it. */
export type Stocked = { name: string; path: string };

type Location = { id: string; name: string };

export abstract class StockCommand extends VariantCommand {
  protected async stocked(
    ui: Ui,
    api: RecordsApi,
    wanted: string | undefined,
    variant: string | undefined,
  ): Promise<Stocked> {
    const { name, variant: chosen } = await this.variant(
      ui,
      api,
      wanted,
      variant,
    );

    return { name, path: `${pathOf(products.path, chosen.id)}/stock` };
  }

  /**
   * A warehouse, or a store the product already has stock in: the API lists no others, so any
   * other store goes by its ID.
   */
  protected async location(
    ui: Ui,
    api: RecordsApi,
    stocked: Stocked,
    flag: string,
    label: string,
    wanted: string | undefined,
  ): Promise<Location> {
    if (wanted === undefined && !this.isInteractive) {
      throw new EufaturoError(
        `Pass the ${label.toLowerCase()} with \`--${flag}\`.`,
        { code: "invalid_input", exitCode: 2 },
      );
    }

    const known = await ui.spin("Fetching locations...", () =>
      this.locations(api, stocked),
    );

    if (wanted === undefined) {
      if (known.length === 0) {
        throw new EufaturoError(
          "There are no warehouses yet. Create one with `eufaturo warehouse:create`.",
          { code: "resource_not_found" },
        );
      }

      const id = await ui.select({
        label,
        options: known.map(({ id, name }) => ({ value: id, label: name })),
      });

      return known.find((location) => location.id === id) as Location;
    }

    if (looksLikeId(warehouses, wanted)) {
      return (
        known.find(({ id }) => id === wanted) ?? { id: wanted, name: wanted }
      );
    }

    const word = wanted.toLowerCase();

    return onlyOne(
      known.filter(({ name }) => name.toLowerCase() === word),
      "location",
      wanted,
    );
  }

  private async locations(
    api: RecordsApi,
    stocked: Stocked,
  ): Promise<Location[]> {
    const [all, rows] = await Promise.all([
      api.list(warehouses.path, warehouses.plural).all(),
      api.rows(`${stocked.path}/balance`),
    ]);

    const found = new Map<string, Location>();

    for (const { id, name } of [
      ...all,
      ...rows.map(({ location }) => location as FlatRecord),
    ]) {
      found.set(id, { id, name: textOf(name) });
    }

    return [...found.values()];
  }

  protected async quantity(
    ui: Ui,
    flag: string,
    label: string,
    given: string | undefined,
  ): Promise<number> {
    if (given === undefined && !this.isInteractive) {
      throw new EufaturoError(
        `Pass the ${label.toLowerCase()} with \`--${flag}\`.`,
        { code: "invalid_input", exitCode: 2 },
      );
    }

    return decimal(
      given ??
        (await ui.text({
          label,
          required: true,
          validate: complaint(decimal),
        })),
    );
  }
}
