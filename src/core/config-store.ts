import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import { apiUrl, DEFAULT_API_URL } from "./settings.js";

const AccountSchema = z.object({
  api_key: z.string().min(1),
  expires_at: z.string().nullable(),
  company: z.object({ id: z.string().min(1), name: z.string() }),
  environment: z.enum(["live", "test"]),
});

const ConfigSchema = z.object({
  default_company: z.string().nullable().default(null),
  accounts: z.array(AccountSchema).default([]),
});

export type Account = z.infer<typeof AccountSchema>;
type Config = z.infer<typeof ConfigSchema>;

export function configPath(): string {
  const url = apiUrl();
  const file =
    url === DEFAULT_API_URL
      ? "config.json"
      : `${new URL(url).host.replace(/[^a-z0-9]+/gi, "-")}-config.json`;

  return join(homedir(), ".config", "eufaturo", file);
}

export class ConfigStore {
  constructor(readonly path = configPath()) {}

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

    try {
      return ConfigSchema.parse(JSON.parse(contents));
    } catch {
      throw new Error(
        `\`${this.path}\` could not be read. Fix or delete it, then try again.`,
      );
    }
  }

  private write(config: Config): void {
    const directory = dirname(this.path);
    const temporary = `${this.path}.${process.pid}.tmp`;

    mkdirSync(directory, { recursive: true, mode: 0o700 });
    chmodSync(directory, 0o700);
    writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, {
      mode: 0o600,
    });
    renameSync(temporary, this.path);
  }
}
