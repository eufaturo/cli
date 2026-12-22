import type { Account, ConfigStore } from "./config-store.js";
import { authRequired, EufaturoError } from "./errors.js";
import { API_KEY_ENV_VAR, apiKeyFromEnvironment } from "./settings.js";

export const environmentLabel = ({
  environment,
}: Pick<Account, "environment">): string =>
  environment === "live" ? "Production" : "Sandbox";

export const accountOutput = (account: Account) => ({
  company: account.company,
  environment: account.environment,
  expires_at: account.expires_at,
});

export function findAccount(
  accounts: readonly Account[],
  wanted: string,
): Account {
  const byId = accounts.find(({ company }) => company.id === wanted);

  if (byId !== undefined) {
    return byId;
  }

  const named = accounts.filter(
    ({ company }) => company.name.toLowerCase() === wanted.toLowerCase(),
  );

  if (named[0] !== undefined && named.length === 1) {
    return named[0];
  }

  if (named.length > 1) {
    throw new EufaturoError(
      `More than one company is called \`${wanted}\`. Use its ID: ${named.map(({ company }) => `\`${company.id}\``).join(", ")}.`,
      { code: "company_not_found" },
    );
  }

  throw new EufaturoError(
    `You are not signed in to a company called \`${wanted}\`. Run \`eufaturo auth\` to add it.`,
    { code: "company_not_found" },
  );
}

export function currentAccount(store: ConfigStore, wanted?: string): Account {
  const accounts = store.accounts();

  if (accounts.length === 0) {
    throw authRequired(
      `You are not signed in. Run \`eufaturo auth\`, or set \`${API_KEY_ENV_VAR}\`.`,
    );
  }

  if (wanted !== undefined) {
    return findAccount(accounts, wanted);
  }

  const account = store.defaultAccount();

  if (account === null) {
    throw authRequired(
      "No company is chosen. Run `eufaturo auth:switch`, or pass `--company`.",
    );
  }

  return account;
}

/** The API doesn't say whose key it is, but the key itself says which environment. */
export const environmentOf = (
  key: string,
): Account["environment"] | undefined =>
  /^ek_(live|test)_/.exec(key)?.[1] as Account["environment"] | undefined;

/** Where a change is about to happen, as a person would say it. */
export function whereabouts(store: ConfigStore, wanted?: string): string {
  const key = apiKeyFromEnvironment();

  if (key === null) {
    const account = currentAccount(store, wanted);

    return `\`${account.company.name}\` (${environmentLabel(account)})`;
  }

  const environment = environmentOf(key);
  const company = `the company of \`${API_KEY_ENV_VAR}\``;

  return environment === undefined
    ? company
    : `${company} (${environmentLabel({ environment })})`;
}
