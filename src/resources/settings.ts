import { type FlatRecord, recordIn, textOf, words } from "../core/records.js";
import type { Field, Resource } from "../core/resource.js";

const name = (what: string): Field => ({
  key: "name",
  label: "Name",
  description: `The ${what}'s name`,
  required: true,
});

const active = (what: string): Field => ({
  key: "is_active",
  kind: "boolean",
  label: "Active?",
  description: `Whether the ${what} can be chosen on new documents`,
  required: true,
  fallback: "true",
});

const dates = ["created_at", "updated_at"] as const;

export const timestamps = (record: Record<string, unknown>) =>
  dates.map((key) => ({
    label: key === "created_at" ? "Created" : "Updated",
    value: textOf(record[key]).replace("T", " "),
  }));

export const brands: Resource = {
  topic: "brand",
  path: "/v1/brands",
  noun: "brand",
  plural: "brands",
  name: (brand) => textOf(brand.name),
  columns: {
    headers: ["ID", "Name"],
    row: (brand) => [brand.id, textOf(brand.name)],
  },
  details: (brand) => [
    { label: "Name", value: textOf(brand.name), suffix: brand.id },
    ...timestamps(brand),
  ],
  fields: [name("brand")],
};

export const categories: Resource = {
  topic: "category",
  path: "/v1/categories",
  noun: "category",
  plural: "categories",
  name: (category) => textOf(category.name),
  columns: {
    headers: ["ID", "Name", "Sorting"],
    row: (category) => [
      category.id,
      textOf(category.name),
      words(category.sorting_type),
    ],
  },
  details: (category) => [
    { label: "Name", value: textOf(category.name), suffix: category.id },
    { label: "Sorting", value: words(category.sorting_type) },
    ...timestamps(category),
  ],
  fields: [
    name("category"),
    {
      key: "sorting_type",
      kind: "choice",
      label: "Sorting",
      description: "How the category's products are ordered",
      options: {
        name_asc: "Name, A to Z",
        name_desc: "Name, Z to A",
        date_added_desc: "Newest first",
        date_added_asc: "Oldest first",
        custom: "Custom",
      },
      required: true,
      fallback: "name_asc",
    },
  ],
};

export const suppliers: Resource = {
  topic: "supplier",
  path: "/v1/suppliers",
  noun: "supplier",
  plural: "suppliers",
  name: (supplier) => textOf(supplier.name),
  columns: {
    headers: ["ID", "Name", "Language"],
    row: (supplier) => [
      supplier.id,
      textOf(supplier.name),
      textOf(supplier.language),
    ],
  },
  details: (supplier) => [
    { label: "Name", value: textOf(supplier.name), suffix: supplier.id },
    { label: "Language", value: textOf(supplier.language) },
    ...timestamps(supplier),
  ],
  fields: [
    name("supplier"),
    {
      key: "language",
      kind: "choice",
      label: "Language",
      description: "The supplier's language",
      options: { pt: "Portuguese", en: "English" },
    },
  ],
};

export const priceGroups: Resource = {
  topic: "price-group",
  path: "/v1/price-groups",
  noun: "price group",
  plural: "price groups",
  name: (group) => textOf(group.name),
  columns: {
    headers: ["ID", "Name", "Default"],
    row: (group) => [group.id, textOf(group.name), textOf(group.is_default)],
  },
  details: (group) => [
    { label: "Name", value: textOf(group.name), suffix: group.id },
    { label: "Default", value: textOf(group.is_default) },
    ...timestamps(group),
  ],
  fields: [
    name("price group"),
    {
      key: "is_default",
      kind: "boolean",
      label: "Make it the default?",
      description: "Whether new customers buy at this price group",
      required: true,
      fallback: "false",
    },
  ],
};

export const paymentConditions: Resource = {
  topic: "payment-condition",
  path: "/v1/payment-conditions",
  noun: "payment condition",
  plural: "payment conditions",
  name: (condition) => textOf(condition.name),
  columns: {
    headers: ["ID", "Name", "Days", "Active"],
    row: (condition) => [
      condition.id,
      textOf(condition.name),
      textOf(condition.days),
      textOf(condition.is_active),
    ],
  },
  details: (condition) => [
    { label: "Name", value: textOf(condition.name), suffix: condition.id },
    { label: "Days", value: textOf(condition.days) },
    { label: "Active", value: textOf(condition.is_active) },
    ...timestamps(condition),
  ],
  fields: [
    name("payment condition"),
    {
      key: "days",
      kind: "integer",
      label: "Days until due",
      description: "How many days after the document date payment is due",
      required: true,
    },
    active("payment condition"),
  ],
};

export const paymentMethods: Resource = {
  topic: "payment-method",
  path: "/v1/payment-methods",
  noun: "payment method",
  plural: "payment methods",
  name: (method) => textOf(method.name),
  columns: {
    headers: ["ID", "Name", "Type", "Active", "Default"],
    row: (method) => [
      method.id,
      textOf(method.name),
      words(method.type),
      textOf(method.is_active),
      textOf(method.is_default),
    ],
  },
  details: (method) => [
    { label: "Name", value: textOf(method.name), suffix: method.id },
    { label: "Type", value: words(method.type) },
    { label: "Active", value: textOf(method.is_active) },
    { label: "Default", value: textOf(method.is_default) },
    ...timestamps(method),
  ],
  fields: [
    {
      key: "type",
      kind: "choice",
      label: "Type",
      description: "The kind of payment",
      options: {
        cash: "Cash",
        card: "Card",
        cheque: "Cheque",
        bank_transfer: "Bank transfer",
        multibanco: "Multibanco",
        mb_way: "MB WAY",
        gift_card: "Gift card",
        social_voucher: "Meal or education voucher",
        other: "Other",
      },
      required: true,
      only: "create",
    },
    name("payment method"),
    active("payment method"),
    {
      key: "is_default",
      kind: "boolean",
      label: "Make it the default?",
      description: "Makes it the default payment method",
    },
  ],
};

export const sequences: Resource = {
  topic: "sequence",
  path: "/v1/sequences",
  noun: "sequence",
  plural: "sequences",
  name: (sequence) => textOf(sequence.name),
  columns: {
    headers: ["ID", "Name", "Kind", "Default"],
    row: (sequence) => [
      sequence.id,
      textOf(sequence.name),
      words(sequence.kind),
      textOf(sequence.is_default),
    ],
  },
  details: (sequence) => [
    { label: "Name", value: textOf(sequence.name), suffix: sequence.id },
    { label: "Kind", value: words(sequence.kind) },
    { label: "Default", value: textOf(sequence.is_default) },
    ...timestamps(sequence),
  ],
  fields: [
    { ...name("sequence"), only: "create" },
    {
      key: "kind",
      kind: "choice",
      label: "Kind",
      description:
        "A recovery sequence only holds documents issued outside the program",
      options: { normal: "Normal", recovery: "Recovery" },
      only: "create",
    },
    {
      key: "is_default",
      kind: "boolean",
      label: "Make it the default?",
      description: "Makes it the default sequence",
    },
  ],
};

export const vehicles: Resource = {
  topic: "vehicle",
  path: "/v1/vehicles",
  noun: "vehicle",
  plural: "vehicles",
  name: (vehicle) => textOf(vehicle.name),
  alsoKnownAs: (vehicle) => [textOf(vehicle.license_plate)],
  columns: {
    headers: ["ID", "Name", "License plate", "Active"],
    row: (vehicle) => [
      vehicle.id,
      textOf(vehicle.name),
      textOf(vehicle.license_plate),
      textOf(vehicle.is_active),
    ],
  },
  details: (vehicle) => [
    { label: "Name", value: textOf(vehicle.name), suffix: vehicle.id },
    { label: "License plate", value: textOf(vehicle.license_plate) },
    { label: "Active", value: textOf(vehicle.is_active) },
    ...timestamps(vehicle),
  ],
  fields: [
    name("vehicle"),
    {
      key: "license_plate",
      label: "License plate",
      description: "The vehicle's license plate",
    },
    active("vehicle"),
  ],
};

const inAddress = (warehouse: FlatRecord, key: string): string =>
  textOf(recordIn(warehouse, "address")?.[key]);

export const warehouses: Resource = {
  topic: "warehouse",
  path: "/v1/warehouses",
  noun: "warehouse",
  plural: "warehouses",
  name: (warehouse) => textOf(warehouse.name),
  columns: {
    headers: ["ID", "Name", "City", "Country"],
    row: (warehouse) => [
      warehouse.id,
      textOf(warehouse.name),
      inAddress(warehouse, "city"),
      inAddress(warehouse, "country"),
    ],
  },
  details: (warehouse) => [
    { label: "Name", value: textOf(warehouse.name), suffix: warehouse.id },
    { label: "Address", value: inAddress(warehouse, "address_line1") },
    { label: "Postal code", value: inAddress(warehouse, "postal_code") },
    { label: "City", value: inAddress(warehouse, "city") },
    { label: "Country", value: inAddress(warehouse, "country") },
    { label: "Email", value: textOf(warehouse.email) },
    { label: "Phone", value: inAddress(warehouse, "phone") },
    ...timestamps(warehouse),
  ],
  fields: [
    name("warehouse"),
    {
      key: "address",
      current: (warehouse) => inAddress(warehouse, "address_line1"),
      label: "Address",
      description: "The street address",
      required: true,
    },
    {
      key: "postal_code",
      current: (warehouse) => inAddress(warehouse, "postal_code"),
      label: "Postal code",
      description: "The postal code",
      required: true,
    },
    {
      key: "city",
      current: (warehouse) => inAddress(warehouse, "city"),
      label: "City",
      description: "The city or town",
      required: true,
    },
    {
      key: "country",
      current: (warehouse) => inAddress(warehouse, "country"),
      label: "Country",
      description: "The country, as a two-letter code",
      required: true,
      fallback: "PT",
    },
    {
      key: "email",
      label: "Email",
      description: "The warehouse's email address",
    },
    {
      key: "phone",
      current: (warehouse) => inAddress(warehouse, "phone"),
      label: "Phone",
      description: "The phone number, with its country code",
    },
  ],
};

export const shippingMethods: Resource = {
  topic: "shipping-method",
  path: "/v1/shipping-methods",
  noun: "shipping method",
  plural: "shipping methods",
  name: (method) => textOf(method.name),
  alsoKnownAs: (method) => [textOf(method.identifier)],
  columns: {
    headers: ["ID", "Name", "Identifier", "Active"],
    row: (method) => [
      method.id,
      textOf(method.name),
      textOf(method.identifier),
      textOf(method.is_active),
    ],
  },
  details: (method) => [
    { label: "Name", value: textOf(method.name), suffix: method.id },
    { label: "Identifier", value: textOf(method.identifier) },
    { label: "Type", value: words(method.type) },
    { label: "Rates by", value: words(method.rate_basis) },
    { label: "Active", value: textOf(method.is_active) },
    ...timestamps(method),
  ],
  data: true,
};

export const currencies: Resource = {
  topic: "currency",
  path: "/v1/currencies",
  noun: "currency",
  plural: "currencies",
  numbered: true,
  name: (currency) => textOf(currency.name),
  alsoKnownAs: (currency) => [textOf(currency.iso_code)],
  columns: {
    headers: ["ID", "Name", "Code", "Symbol", "Active"],
    row: (currency) => [
      currency.id,
      textOf(currency.name),
      textOf(currency.iso_code),
      textOf(currency.symbol),
      textOf(currency.is_active),
    ],
  },
  details: (currency) => [
    { label: "Name", value: textOf(currency.name), suffix: currency.id },
    { label: "Code", value: textOf(currency.iso_code) },
    { label: "Symbol", value: textOf(currency.symbol) },
    { label: "Active", value: textOf(currency.is_active) },
  ],
};

const percent = (value: unknown): string =>
  typeof value === "number" ? `${value}%` : "";

export const taxes: Resource = {
  topic: "tax",
  path: "/v1/taxes",
  noun: "tax",
  plural: "taxes",
  numbered: true,
  name: (tax) => textOf(tax.name),
  alsoKnownAs: (tax) => [textOf(tax.tax_code)],
  columns: {
    headers: ["ID", "Name", "Code", "Rate", "Country", "Active"],
    row: (tax) => [
      tax.id,
      textOf(tax.name),
      textOf(tax.tax_code),
      percent(tax.value),
      textOf(tax.country_code),
      textOf(tax.is_active),
    ],
  },
  details: (tax) => [
    { label: "Name", value: textOf(tax.name), suffix: tax.id },
    { label: "Code", value: textOf(tax.tax_code) },
    { label: "Rate", value: percent(tax.value) },
    { label: "Country", value: textOf(tax.country_code) },
    { label: "Active", value: textOf(tax.is_active) },
  ],
};

export const units: Resource = {
  topic: "unit",
  path: "/v1/units",
  noun: "unit",
  plural: "units",
  name: (unit) => textOf(unit.name),
  alsoKnownAs: (unit) => [textOf(unit.symbol)],
  columns: {
    headers: ["ID", "Name", "Symbol", "Active"],
    row: (unit) => [
      unit.id,
      textOf(unit.name),
      textOf(unit.symbol),
      textOf(unit.is_active),
    ],
  },
  details: (unit) => [
    { label: "Name", value: textOf(unit.name), suffix: unit.id },
    { label: "Symbol", value: textOf(unit.symbol) },
    { label: "Active", value: textOf(unit.is_active) },
  ],
};

export const stockMovements: Resource = {
  topic: "stock",
  path: "/v1/stock/movements",
  noun: "stock movement",
  plural: "stock movements",
  name: (movement) => words(movement.type),
  columns: {
    headers: ["ID", "Type", "Quantity", "Location", "Note", "Created"],
    row: (movement) => [
      movement.id,
      words(movement.type),
      textOf(movement.quantity),
      textOf(movement.location),
      textOf(movement.observation),
      textOf(movement.created_at).replace("T", " "),
    ],
  },
  details: () => [],
  include: ["location"],
};
