import { valuesOf } from "../core/options.js";
import { textOf } from "../core/records.js";
import type { Resource } from "../core/resource.js";

/** The options the whole company shares. A product's own are read from the product. */
export const productOptions: Resource = {
  topic: "product-option",
  path: "/v1/product-options",
  noun: "product option",
  plural: "product options",
  name: (option) => textOf(option.name),
  columns: {
    headers: ["ID", "Name", "Values", "Shared"],
    row: (option) => [
      option.id,
      textOf(option.name),
      valuesOf(option)
        .map(({ value }) => value)
        .join(", "),
      textOf(option.shared),
    ],
  },
  details: (option) => [
    { label: "Name", value: textOf(option.name), suffix: option.id },
  ],
};
