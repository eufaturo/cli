import { fileURLToPath } from "node:url";
import ts from "typescript";

/** The API as `src/api/schema.ts` types it, read back so a test can walk through it. */

const file = fileURLToPath(new URL("../../src/api/schema.ts", import.meta.url));
const program = ts.createProgram([file], { strict: true, noEmit: true });
const checker = program.getTypeChecker();
const source = program.getSourceFile(file);
const paths = source?.statements.find(
  (statement): statement is ts.InterfaceDeclaration =>
    ts.isInterfaceDeclaration(statement) && statement.name.text === "paths",
);

if (paths === undefined) {
  throw new Error("src/api/schema.ts has no `paths`.");
}

const at: ts.Node = paths;

/** A property's own type, with `null` and `undefined` set aside. */
function property(type: ts.Type | undefined, name: string) {
  const symbol = type?.getProperty(name);

  return symbol === undefined
    ? undefined
    : {
        symbol,
        type: checker.getNonNullableType(checker.getTypeOfSymbol(symbol)),
      };
}

const typeAt = (type: ts.Type | undefined, ...names: string[]) =>
  names.reduce((inner, name) => property(inner, name)?.type, type);

/** Every address, with its ids left open: `/v1/customers/{}/addresses`. */
const addresses = new Map(
  checker
    .getTypeAtLocation(paths)
    .getProperties()
    .map((symbol) => [
      symbol.name.replace(/\{[^}]+\}/g, "{}"),
      checker.getTypeOfSymbolAtLocation(symbol, at),
    ]),
);

type Method = "get" | "post" | "patch" | "delete";

function operation(address: string, method: Method): ts.Type | undefined {
  const type = typeAt(addresses.get(address), method);

  // A method the address doesn't take is typed `never`, or as nothing at all.
  return type === undefined || type.flags & ts.TypeFlags.Never
    ? undefined
    : type;
}

export const hasOperation = (address: string, method: Method): boolean =>
  operation(address, method) !== undefined;

export const bodyOf = (address: string, method: Method): ts.Type | undefined =>
  typeAt(operation(address, method), "requestBody", "content")
    ?.getProperties()
    .map((symbol) => checker.getTypeOfSymbol(symbol))[0];

export const fieldAt = (body: ts.Type | undefined, key: string) =>
  typeAt(body, ...key.split("."));

/** The words a field takes, when it takes only some. */
export function choicesOf(type: ts.Type): string[] {
  const parts = type.isUnion() ? type.types : [type];

  return parts.flatMap((part) => (part.isStringLiteral() ? [part.value] : []));
}

export function requiredIn(type: ts.Type | undefined, prefix = ""): string[] {
  return (type?.getProperties() ?? []).flatMap((symbol) => {
    if (symbol.flags & ts.SymbolFlags.Optional) {
      return [];
    }

    const inner = checker.getNonNullableType(checker.getTypeOfSymbol(symbol));
    const isObject =
      inner.flags & ts.TypeFlags.Object && !checker.isArrayType(inner);

    return isObject
      ? requiredIn(inner, `${prefix}${symbol.name}.`)
      : [`${prefix}${symbol.name}`];
  });
}

export function allowedIncludes(address: string): string[] {
  const query = typeAt(operation(address, "get"), "parameters", "query");
  const tag = property(query, "include")
    ?.symbol.getJsDocTags(checker)
    .find(({ name }) => name === "description");
  const comment = ts.displayPartsToString(tag?.text);

  return comment.split("Allowed: ")[1]?.trim().split(", ") ?? [];
}
