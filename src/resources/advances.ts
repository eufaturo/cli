import type { Columns } from "@laravel/baton/oclif";
import type { RecordsApi } from "../api/records.js";
import { type FlatRecord, flattenValue, textOf } from "../core/records.js";
import { pathOf } from "../core/resource-command.js";
import { customers } from "./customers.js";

export const advancesPath = (customerId: string): string =>
  `${pathOf(customers.path, customerId)}/advances`;

/** What the customer paid in advance and is still to be deducted. The API sends it in one page. */
export const advancesOf = async (
  api: RecordsApi,
  customerId: string,
): Promise<FlatRecord[]> =>
  (await api.rows(advancesPath(customerId))).map(
    (row) => flattenValue(row) as FlatRecord,
  );

/** Its amounts are before VAT. */
export const advanceColumns: Columns<FlatRecord> = {
  headers: ["ID", "Document", "Date", "Paid", "Left", "VAT rate"],
  row: (advance) => [
    advance.id,
    textOf((advance.document as { identifier?: unknown } | null)?.identifier),
    textOf(advance.date),
    textOf(advance.amount),
    textOf(advance.remaining),
    advance.tax_rate === null ? "" : `${textOf(advance.tax_rate)}%`,
  ],
};
