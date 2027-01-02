import type { DetailEntry } from "@laravel/baton";
import type { Columns } from "@laravel/baton/oclif";
import type { FlatRecord } from "./records.js";

type FieldBase = {
  /** Where the value goes in the request, and what the API calls it when it refuses one. */
  key: string;
  /** Defaults to the last part of the key, with dashes. */
  flag?: string;
  label: string;
  description: string;
  /** Asked for when creating. Anything else is only sent when its flag is given. */
  required?: boolean;
  /** Sent when creating with nobody to ask, and offered to a person as the answer. */
  fallback?: string;
  /** Left out of the other command, when the API takes the field in only one. */
  only?: "create" | "update";
  /** The value a record has now, where it isn't under the field's own name. */
  current?: (record: FlatRecord) => string;
};

export type Field = FieldBase &
  (
    | { kind?: "text" | "integer" | "decimal" | "boolean" }
    | { kind: "choice"; options: Record<string, string> }
    | {
        kind: "reference";
        to: () => Resource;
        /** Words the API itself takes in place of an id, such as `EUR`. */
        takesCode?: boolean;
      }
    /** One value for each of the product's options. Its flag is `Size=XL`, and repeatable. */
    | { kind: "options" }
    /** An amount with its cents, sent as the price in the default one of these groups. */
    | { kind: "price"; in: () => Resource }
  );

export type Resource = {
  /** The command topic: `customer` in `customer:list`. */
  topic: string;
  path: string;
  /** In the middle of a sentence. */
  noun: string;
  plural: string;
  /** Its ids are plain numbers, not ULIDs. */
  numbered?: boolean;
  /** Where the records belong to another, such as a customer's addresses. */
  parent?: Resource;
  /** What a person calls one of them. */
  name: (record: FlatRecord) => string;
  /** Other words that find one, besides its id and name. */
  alsoKnownAs?: (record: FlatRecord) => string[];
  columns: Columns<FlatRecord>;
  details: (record: FlatRecord) => DetailEntry[];
  /** Related records to ask for with a single one. */
  include?: readonly string[];
  fields?: readonly Field[];
  /** Takes its whole request as JSON, being too involved for flags alone. */
  data?: boolean;
};

export const lastPart = (key: string): string =>
  key.slice(key.lastIndexOf(".") + 1);

export const flagOf = (field: Field): string =>
  field.flag ?? lastPart(field.key).replaceAll("_", "-");

export const fieldsFor = (
  resource: Resource,
  command: "create" | "update",
): Field[] =>
  (resource.fields ?? []).filter(
    ({ only }) => only === undefined || only === command,
  );

/** Puts a value at `billing_preferences.currency_id`, making the objects on the way. */
export function put(
  body: Record<string, unknown>,
  key: string,
  value: unknown,
): void {
  const [head = "", ...rest] = key.split(".");

  if (rest.length === 0) {
    body[head] = value;

    return;
  }

  const inner = { ...(body[head] as Record<string, unknown> | undefined) };

  put(inner, rest.join("."), value);
  body[head] = inner;
}

export const has = (body: Record<string, unknown>, key: string): boolean => {
  const [head = "", ...rest] = key.split(".");
  const value = body[head];

  if (rest.length === 0) {
    return value !== undefined;
  }

  return (
    typeof value === "object" &&
    value !== null &&
    has(value as Record<string, unknown>, rest.join("."))
  );
};

export const titleCase = (text: string): string =>
  text.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

export const sentence = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);
