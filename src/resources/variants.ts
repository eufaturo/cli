import { optionsOf, writeOptions } from "../core/options.js";
import { type FlatRecord, recordsIn, textOf } from "../core/records.js";
import type { Resource } from "../core/resource.js";
import { pricesOf, products } from "./products.js";
import { priceGroups, timestamps } from "./settings.js";

const SELLABLE: Record<string, string> = {
  in_stock: "While there is stock",
  backorder: "Also once it runs out",
  always: "Whatever the stock",
};

const withUnit = (value: unknown, unit: unknown): string =>
  value == null ? "" : `${textOf(value)} ${textOf(unit)}`;

const sizeOf = (variant: FlatRecord): string =>
  [variant.length, variant.width, variant.height].every((side) => side == null)
    ? ""
    : `${[variant.length, variant.width, variant.height]
        .map((side) => (side == null ? "?" : textOf(side)))
        .join(" × ")} ${textOf(variant.dimension_unit)}`;

export const productVariants: Resource = {
  topic: "product-variant",
  path: "/variants",
  parent: products,
  noun: "product variant",
  plural: "product variants",
  name: (variant) => textOf(variant.name),
  alsoKnownAs: (variant) => [textOf(variant.sku), textOf(variant.barcode)],
  columns: {
    headers: ["ID", "Name", "SKU", "Barcode", "Prices", "Default"],
    row: (variant) => [
      variant.id,
      textOf(variant.name),
      textOf(variant.sku),
      textOf(variant.barcode),
      pricesOf(variant),
      textOf(variant.is_default),
    ],
  },
  details: (variant) => [
    { label: "Name", value: textOf(variant.name), suffix: variant.id },
    {
      label: "Options",
      value: optionsOf(variant)
        .map(({ name, value }) => `${name}: ${value}`)
        .join("\n"),
    },
    { label: "Default", value: textOf(variant.is_default) },
    { label: "SKU", value: textOf(variant.sku) },
    { label: "Barcode", value: textOf(variant.barcode) },
    { label: "GTIN", value: textOf(variant.gtin) },
    { label: "MPN", value: textOf(variant.mpn) },
    { label: "Dimensions", value: sizeOf(variant) },
    { label: "Weight", value: withUnit(variant.weight, variant.weight_unit) },
    {
      label: "When it can be sold",
      value: SELLABLE[textOf(variant.purchasable_mode)] ?? "",
    },
    {
      label: "Deposit containers",
      value: textOf(variant.deposit_container_count),
    },
    { label: "Low stock below", value: textOf(variant.low_stock_threshold) },
    {
      label: "Prices",
      value: recordsIn(variant, "prices")
        .map(
          ({ price_group, price }) => `${textOf(price_group)} ${textOf(price)}`,
        )
        .join("\n"),
    },
    { label: "Archived", value: textOf(variant.archived_at) },
    ...timestamps(variant),
  ],
  fields: [
    {
      key: "option_values",
      kind: "options",
      flag: "option",
      label: "Options",
      description:
        "Its value of one of the product's options, as `Size=XL`. Repeatable",
      required: true,
      current: (variant) => writeOptions(optionsOf(variant)),
    },
    {
      key: "sku",
      label: "SKU",
      description: "Its own code, which no other variant of the product has",
    },
    {
      key: "barcode",
      label: "Barcode",
      description: "The barcode scanned to sell it",
    },
    {
      key: "gtin",
      label: "GTIN",
      description: "Its GTIN, of 8, 12, 13 or 14 digits",
    },
    {
      key: "mpn",
      label: "MPN",
      description: "The manufacturer's part number",
    },
    {
      key: "prices",
      kind: "price",
      in: () => priceGroups,
      flag: "price",
      label: "Price",
      description:
        "Its price in the default price group, with its cents, such as 12.50",
      only: "create",
    },
    {
      key: "length",
      kind: "decimal",
      label: "Length",
      description: "Its length, in the dimension unit",
    },
    {
      key: "width",
      kind: "decimal",
      label: "Width",
      description: "Its width, in the dimension unit",
    },
    {
      key: "height",
      kind: "decimal",
      label: "Height",
      description: "Its height, in the dimension unit",
    },
    {
      key: "dimension_unit",
      kind: "choice",
      label: "Dimension unit",
      description: "The unit of its length, width and height. Default: cm",
      options: { cm: "cm", mm: "mm", m: "m", in: "in" },
    },
    {
      key: "weight",
      kind: "decimal",
      label: "Weight",
      description: "Its weight, in the weight unit",
    },
    {
      key: "weight_unit",
      kind: "choice",
      label: "Weight unit",
      description: "The unit of its weight. Default: kg",
      options: { kg: "kg", g: "g", lb: "lb", oz: "oz" },
    },
    {
      key: "purchasable_mode",
      kind: "choice",
      label: "When it can be sold",
      description:
        "`in_stock` only while there is stock, `backorder` also once it runs out, `always` whatever the stock",
      options: SELLABLE,
    },
    {
      key: "deposit_container_count",
      kind: "integer",
      label: "Deposit containers",
      description:
        "How many drink containers with a deposit (Volta) each unit has: 1 for a bottle, 6 for a pack of six",
    },
    {
      key: "low_stock_threshold",
      kind: "decimal",
      label: "Low stock below",
      description:
        "The stock below which the company is warned. An empty value uses the company's",
    },
    {
      key: "is_default",
      kind: "boolean",
      flag: "default",
      label: "Default variant?",
      description:
        "`true` makes it the one sold when none is chosen, in place of the current one",
      only: "update",
    },
  ],
};
