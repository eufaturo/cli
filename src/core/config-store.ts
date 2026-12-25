import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { EufaturoError } from "./errors.js";
import { writePrivateFile } from "./private-file.js";
import {
  apiUrl,
  configDirectory,
  DEFAULT_API_URL,
  hostUrl,
} from "./settings.js";

const AccountSchema = z.object({
  api_key: z.string().min(1),
  expires_at: z.string().nullable(),
  company: z.object({ id: z.string().min(1), name: z.string() }),
  environment: z.enum(["live", "test"]),
});

const ConfigSchema = z.object({
  /** Files from before 0.3.0 don't say it. */
  host: z.string().optional(),
  default_company: z.string().nullable().default(null),
  accounts: z.array(AccountSchema).default([]),
});

export type Account = z.infer<typeof AccountSchema>;
export type SignIn = Account & { host: string; current: boolean };
type Config = z.infer<typeof ConfigSchema>;

const PRODUCTION_FILE = "config.json";

const fileOf = (host: string): string =>
  host === DEFAULT_API_URL
    ? PRODUCTION_FILE
    : `${new URL(host).host.replace(/[^a-z0-9]+/gi, "-")}-${PRODUCTION_FILE}`;

export class ConfigStore {
  readonly path: string;

  constructor(readonly host = apiUrl()) {
    this.path = join(configDirectory(), fileOf(host));
  }

  accounts(): Account[] {
    return this.load().accounts;
  }

  defaultAccount(): Account | null {
    const { accounts, default_company: id } = this.load();

    return accounts.find(({ company }) => company.id === id) ?? null;
  }

  save(account: Account): void {
    const { accounts } = this.load();

    this.write({
      default_company: account.company.id,
      accounts: [
        ...accounts.filter(({ company }) => company.id !== account.company.id),
        account,
      ],
    });
  }

  setDefault(companyId: string): void {
    this.write({ ...this.load(), default_company: companyId });
  }

  remove(companyId: string): void {
    const config = this.load();
    const accounts = config.accounts.filter(
      ({ company }) => company.id !== companyId,
    );
    const only = accounts.length === 1 ? accounts[0] : undefined;

    this.write({
      default_company:
        config.default_company === companyId
          ? (only?.company.id ?? null)
          : config.default_company,
      accounts,
    });
  }

  private load(): Config {
    let contents: string;

    try {
      contents = readFileSync(this.path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return { default_company: null, accounts: [] };
      }

      throw error;
    }

    const config = parse(this.path, contents);

    // Two hosts can share a file name, and a key must never reach another host than its own.
    if (config.host !== undefined && config.host !== this.host) {
      throw new EufaturoError(
        `The sign-ins in \`${this.path}\` are for \`${config.host}\`, not \`${this.host}\`. Move or delete that file to sign in here.`,
        { code: "invalid_host" },
      );
    }

    return config;
  }

  private write(config: Config): void {
    writePrivateFile(this.path, { ...config, host: this.host });
  }
}

function parse(path: string, contents: string): Config {
  try {
    return ConfigSchema.parse(JSON.parse(contents));
  } catch {
    throw new Error(
      `\`${path}\` could not be read. Fix or delete it, then try again.`,
    );
  }
}

/** Every sign-in on this computer, those of the host in use first. */
export function signIns(): SignIn[] {
  const inUse = apiUrl();
  const others = storedHosts().filter((host) => host !== inUse);

  return [inUse, ...others].flatMap((host) => {
    const store = new ConfigStore(host);
    const chosen = host === inUse ? store.defaultAccount()?.company.id : null;

    return store.accounts().map((account) => ({
      ...account,
      host,
      current: account.company.id === chosen,
    }));
  });
}

/** A file that doesn't name its host is left out: its keys can't be sent anywhere for sure. */
function storedHosts(): string[] {
  const directory = configDirectory();
  let files: string[];

  try {
    files = readdirSync(directory).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }

    throw error;
  }

  return files.flatMap((file) => {
    if (file === PRODUCTION_FILE) {
      return [DEFAULT_API_URL];
    }

    if (!file.endsWith(`-${PRODUCTION_FILE}`)) {
      return [];
    }

    const path = join(directory, file);
    const { host } = parse(path, readFileSync(path, "utf8"));

    // Only a host the CLI could have chosen itself, in the file it would have used.
    return host !== undefined && hostUrl(host) === host && fileOf(host) === file
      ? [host]
      : [];
  });
}
