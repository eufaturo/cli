import type { RecordsApi } from "../api/records.js";
import { products } from "../resources/products.js";
import { EufaturoError } from "./errors.js";
import { type FlatRecord, inCents, recordsIn } from "./records.js";
import { pathOf } from "./resource-command.js";
import type { NamedVariant } from "./variant-command.js";

export type Price = {
  price_group_id: string;
  price: number;
  compare_price: number | null;
};

/** The prices a variant has, as the API takes them back. */
export function currentPrices({ name, variant }: NamedVariant): Price[] {
  // Without knowing them, changing one price would erase the others.
  if (!Array.isArray(variant.prices)) {
    throw new EufaturoError(
      `Could not read the prices \`${name}\` has now, which have to be sent along.`,
      { code: "unreadable_response" },
    );
  }

  return recordsIn(variant, "prices").map((price) => ({
    price_group_id: String(price.price_group_id),
    price: inCents(price.price),
    compare_price:
      price.compare_price == null ? null : inCents(price.compare_price),
  }));
}

/**
 * Gives each variant its new list of prices, which replaces the one it has. The API takes one
 * variant at a time, so a failure says which ones were already changed.
 */
export async function replacePrices(
  api: RecordsApi,
  changes: readonly (NamedVariant & { prices: Price[] })[],
): Promise<FlatRecord[]> {
  const updated: FlatRecord[] = [];

  for (const { name, variant, prices } of changes) {
    try {
      updated.push(
        await api.update(`${pathOf(products.path, variant.id)}/prices`, {
          prices,
        }),
      );
    } catch (error) {
      if (updated.length === 0 || !(error instanceof EufaturoError)) {
        throw error;
      }

      const done = changes
        .slice(0, updated.length)
        .map(({ name }) => `\`${name}\``)
        .join(", ");

      throw new EufaturoError(
        `Could not change the price of \`${name}\`: ${error.message} Already changed: ${done}.`,
        {
          ...(error.code === "command_failed" ? {} : { code: error.code }),
          exitCode: error.exitCode,
        },
      );
    }
  }

  return updated;
}
