import { readFileSync } from "node:fs";
import { Flags } from "@oclif/core";
import { EufaturoError } from "./errors.js";

export const dataFlag = {
  data: Flags.string({
    description:
      "The request as JSON, with the API's field names: inline, `@file.json`, or `-` for stdin",
  }),
};

const invalid = (message: string): EufaturoError =>
  new EufaturoError(message, { code: "invalid_input", exitCode: 2 });

export function readData(raw: string | undefined): Record<string, unknown> {
  if (raw === undefined) {
    return {};
  }

  return jsonObject(contentsOf(raw), "--data");
}

function contentsOf(raw: string): string {
  if (raw !== "-" && !raw.startsWith("@")) {
    return raw;
  }

  try {
    return readFileSync(raw === "-" ? 0 : raw.slice(1), "utf8");
  } catch (error) {
    throw new EufaturoError(
      `Could not read \`${raw === "-" ? "stdin" : raw.slice(1)}\`.`,
      { code: "invalid_input", exitCode: 2, cause: error },
    );
  }
}

export function jsonObject(raw: string, flag: string): Record<string, unknown> {
  let value: unknown;

  try {
    value = JSON.parse(raw);
  } catch {
    throw invalid(`\`${flag}\` is not valid JSON.`);
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalid(`\`${flag}\` must be a JSON object.`);
  }

  return value as Record<string, unknown>;
}

/** Today where the documents are issued, whatever the computer's own timezone. */
export const today = (now = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Lisbon",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

/** `2026-12-22` as the `22/12/2026` the API takes, which is let through as it is. */
export function apiDate(raw: string): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);

  if (iso !== null) {
    return `${iso[3]}/${iso[2]}/${iso[1]}`;
  }

  if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) {
    return raw;
  }

  throw invalid(`\`${raw}\` is not a date. Write it as \`2026-12-31\`.`);
}

/**
 * `12.50` as 1250. The cents are required: the API counts in cents, so a bare `1250` could mean
 * either amount, and guessing wrong is a hundredfold mistake on a document.
 */
export function cents(raw: string): number {
  if (!/^\d{1,8}[.,]\d{2}$/.test(raw)) {
    throw invalid(
      `\`${raw}\` is not an amount. Write it with its cents, such as \`12.50\`.`,
    );
  }

  return Number(raw.replace(/[.,]/, ""));
}

export function decimal(raw: string): number {
  if (!/^\d+([.,]\d{1,3})?$/.test(raw)) {
    throw invalid(`\`${raw}\` is not a quantity, such as \`2\` or \`1.5\`.`);
  }

  return Number(raw.replace(",", "."));
}

/** What a prompt says about an answer `parse` refuses. */
export const complaint =
  (parse: (raw: string) => unknown) =>
  (raw: string): string | undefined => {
    try {
      parse(raw);

      return undefined;
    } catch (error) {
      return (error as Error).message.replaceAll("`", "");
    }
  };

export function integer(raw: string): number {
  if (!/^\d+$/.test(raw)) {
    throw invalid(`\`${raw}\` is not a whole number.`);
  }

  return Number(raw);
}
