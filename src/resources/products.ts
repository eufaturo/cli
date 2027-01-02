import { valuesOf } from "../core/options.js";
import {
  type FlatRecord,
  recordIn,
  recordsIn,
  textOf,
  words,
} from "../core/records.js";
import type { Resource } from "../core/resource.js";
import { priceGroups, taxes, timestamps, units } from "./settings.js";

/** `Retail €12.50, Wholesale €9.00`. */
export const pricesOf = (variant: FlatRecord): string =>
  recordsIn(variant, "prices")
    .map(({ price_group, price }) => `${textOf(price_group)} ${textOf(price)}`)
    .join(", ");

/** `Red / M (TS-R-M): Retail €12.50`. A product without options has one variant, which says nothing of its own. */
const variantsOf = (product: FlatRecord): string => {
  const variants = recordsIn(product, "variants");

  return variants.length < 2
    ? ""
    : variants
        .map((variant) => {
          const sku = textOf(variant.sku);
          const prices = pricesOf(variant);

          return `${textOf(variant.name)}${sku === "" ? "" : ` (${sku})`}${prices === "" ? "" : `: ${prices}`}`;
        })
        .join("\n");
};

/** `Size: S, M, L`. */
const optionText = (option: FlatRecord): string =>
  `${textOf(option.name)}: ${valuesOf(option)
    .map(({ value }) => value)
    .join(", ")}`;

const names = (records: ReturnType<typeof recordsIn>) =>
  records.map(textOf).join(", ");

export const products: Resource = {
  topic: "product",
  path: "/v1/products",
  noun: "product",
  plural: "products",
  name: (product) => textOf(product.name),
  alsoKnownAs: (product) => [textOf(product.code)],
  columns: {
    headers: ["ID", "Name", "Code", "Type", "Status"],
    row: (product) => [
      product.id,
      textOf(product.name),
      textOf(product.code),
      words(product.type),
      words(product.status),
    ],
  },
  details: (product) => [
    { label: "Name", value: textOf(product.name), suffix: product.id },
    { label: "Code", value: textOf(product.code) },
    { label: "Type", value: words(product.type) },
    { label: "Status", value: words(product.status) },
    { label: "Unit", value: textOf(product.unit) },
    { label: "Description", value: textOf(product.description) },
    // With more than one variant, each has a price of its own.
    ...(recordsIn(product, "variants").length > 1
      ? []
      : [
          {
            label: "Price",
            value: recordsIn(product, "variants").map(pricesOf).join(""),
          },
          {
            label: "Deposit containers",
            value: textOf(
              recordsIn(product, "variants")[0]?.deposit_container_count,
            ),
          },
        ]),
    { label: "Prices include VAT", value: textOf(product.prices_include_vat) },
    {
      label: "Options",
      value: recordsIn(product, "options").map(optionText).join("\n"),
    },
    { label: "Variants", value: variantsOf(product) },
    { label: "Brands", value: names(recordsIn(product, "brands")) },
    { label: "Categories", value: names(recordsIn(product, "categories")) },
    { label: "Suppliers", value: names(recordsIn(product, "suppliers")) },
    ...timestamps(product),
  ],
  include: ["unit", "options", "variants", "brands", "categories", "suppliers"],
  fields: [
    {
      key: "name",
      label: "Name",
      description: "The product's name, as printed on documents",
      required: true,
    },
    {
      key: "code",
      label: "Code",
      description: "The product's code, which no other product has",
      required: true,
    },
    {
      key: "type",
      kind: "choice",
      label: "Type",
      description: "The kind of item, which sets its product type in SAF-T",
      options: {
        product: "Product",
        service: "Service",
        other: "Other",
        tax: "Tax",
        special_tax: "Special tax",
      },
      required: true,
      fallback: "product",
    },
    {
      key: "tax_id",
      kind: "reference",
      to: () => taxes,
      takesCode: true,
      label: "Tax",
      description: "The tax, by ID or code, such as `IVA_NOR`",
      required: true,
    },
    {
      key: "unit_id",
      kind: "reference",
      to: () => units,
      takesCode: true,
      label: "Unit",
      description: "The unit, by ID or symbol, such as `un`",
      required: true,
      current: (product) => recordIn(product, "unit")?.id ?? "",
    },
    {
      key: "description",
      label: "Description",
      description: "A short description of the product",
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
      key: "prices_include_vat",
      kind: "boolean",
      label: "Prices include VAT?",
      description:
        "Whether its prices include VAT. Changing it leaves the numbers as they are",
    },
    {
      key: "status",
      kind: "choice",
      label: "Status",
      description: "A draft is not sold until it is activated",
      options: { active: "Active", draft: "Draft" },
      only: "create",
    },
  ],
};
