/** A record as the CLI prints it: its id beside its attributes, with nothing nested that needn't be. */
export type FlatRecord = { id: string; [key: string]: unknown };

type Resource = {
  type?: unknown;
  id?: unknown;
  attributes?: Record<string, unknown> | undefined;
  relationships?: unknown;
};

type Reference = { type: string; id: string };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function flatten(
  resource: Resource,
  included: readonly Resource[] = [],
): FlatRecord {
  const related = new Map(
    included.map((item) => [`${item.type}:${item.id}`, item]),
  );

  return flattenWith(resource, related, new Set());
}

function flattenWith(
  resource: Resource,
  related: Map<string, Resource>,
  seen: Set<string>,
): FlatRecord {
  const flat: FlatRecord = { id: String(resource.id ?? "") };

  for (const [key, value] of Object.entries(resource.attributes ?? {})) {
    flat[key] = flattenValue(value);
  }

  if (!isObject(resource.relationships)) {
    return flat;
  }

  const inside = new Set(seen).add(`${resource.type}:${resource.id}`);

  const follow = (reference: Reference): FlatRecord => {
    const key = `${reference.type}:${reference.id}`;
    const found = related.get(key);

    return found === undefined || inside.has(key)
      ? { id: reference.id }
      : flattenWith(found, related, inside);
  };

  for (const [name, relationship] of Object.entries(resource.relationships)) {
    const data = isObject(relationship) ? relationship.data : undefined;

    if (data !== undefined) {
      flat[snakeCase(name)] = Array.isArray(data)
        ? data.map(follow)
        : data === null
          ? null
          : follow(data as Reference);
    }
  }

  return flat;
}

export function flattenValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(flattenValue);
  }

  if (!isObject(value)) {
    return value;
  }

  if (value.type === "dates" && isObject(value.attributes)) {
    const { local } = value.attributes;

    return typeof local === "string" ? local.replace(/T00:00:00$/, "") : null;
  }

  if (value.type === "money" && isObject(value.attributes)) {
    return value.attributes;
  }

  // A record held inside another's attributes, such as a warehouse's address.
  if (typeof value.type === "string" && isObject(value.attributes)) {
    return flatten(value);
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, flattenValue(inner)]),
  );
}

const snakeCase = (name: string): string =>
  name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/** A value as one line of text, for a table cell or a detail. */
export function textOf(value: unknown): string {
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }

  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }

  if (!isObject(value)) {
    return "";
  }

  for (const key of ["formatted", "number", "name", "pt", "en"]) {
    if (typeof value[key] === "string" && value[key] !== "") {
      return value[key];
    }
  }

  return "";
}

/** A money value's amount in cents. */
export const inCents = (value: unknown): number =>
  Number((value as { in_cents?: unknown } | null | undefined)?.in_cents ?? 0);

/** `thirty_days` as `Thirty days`. */
export const words = (value: unknown): string => {
  const text = textOf(value).replaceAll("_", " ");

  return text.charAt(0).toUpperCase() + text.slice(1);
};

export const recordIn = (
  record: FlatRecord,
  key: string,
): FlatRecord | undefined => {
  const value = record[key];

  return isObject(value) && typeof value.id === "string"
    ? (value as FlatRecord)
    : undefined;
};

export const recordsIn = (
  record: FlatRecord,
  key: string,
): readonly FlatRecord[] => {
  const value = record[key];

  return Array.isArray(value) ? (value as FlatRecord[]) : [];
};
