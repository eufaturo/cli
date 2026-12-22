import {
  type FlatRecord,
  recordIn,
  recordsIn,
  textOf,
  words,
} from "../core/records.js";
import type { Resource } from "../core/resource.js";
import { taxes, timestamps, units } from "./settings.js";

/** `Red / M (TS-R-M)`. A product without options has one variant, which says nothing of its own. */
const variantsOf = (product: FlatRecord): string => {
  const variants = recordsIn(product, "variants");

  return variants.length < 2
    ? ""
    : variants
        .map((variant) => {
          const sku = textOf(variant.sku);

          return `${textOf(variant.name)}${sku === "" ? "" : ` (${sku})`}`;
        })
        .join("\n");
};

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
    { label: "Variants", value: variantsOf(product) },
    { label: "Brands", value: names(recordsIn(product, "brands")) },
    { label: "Categories", value: names(recordsIn(product, "categories")) },
    { label: "Suppliers", value: names(recordsIn(product, "suppliers")) },
    ...timestamps(product),
  ],
  include: ["unit", "variants", "brands", "categories", "suppliers"],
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
      key: "status",
      kind: "choice",
      label: "Status",
      description: "A draft is not sold until it is activated",
      options: { active: "Active", draft: "Draft" },
      only: "create",
    },
  ],
};
