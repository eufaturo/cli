import { cli } from "@laravel/baton/oclif";
import {
  accountOutput,
  currentAccount,
  environmentLabel,
  environmentOf,
} from "../../core/accounts.js";
import { EufaturoCommand } from "../../core/command.js";
import {
  API_KEY_ENV_VAR,
  apiKeyFromEnvironment,
  apiUrl,
} from "../../core/settings.js";

export default class AuthStatus extends EufaturoCommand {
  static override description = "Show the companies you are signed in to";

  static override aliases = ["whoami"];

  static override examples = cli("auth:status", "auth:status --json");

  async run(): Promise<void> {
    const { flags } = await this.parse(AuthStatus);
    const ui = this.open("Sign-in Status", flags);
    const key = apiKeyFromEnvironment();
    const usesEnvironment = key !== null;
    const environment = key === null ? undefined : environmentOf(key);
    const accounts = this.store.accounts();

    if (!usesEnvironment && accounts.length === 0) {
      currentAccount(this.store);
    }

    const current = usesEnvironment ? null : this.store.defaultAccount();
    const isCurrent = (id: string) => current?.company.id === id;

    this.respond({
      host: apiUrl(),
      source: usesEnvironment ? "environment" : "config",
      ...(environment === undefined ? {} : { environment }),
      accounts: accounts.map((account) => ({
        ...accountOutput(account),
        current: isCurrent(account.company.id),
      })),
    });

    if (usesEnvironment) {
      ui.info(
        `Commands use the key in \`${API_KEY_ENV_VAR}\`${environment === undefined ? "" : ` (${environmentLabel({ environment })})`}.`,
      );
    }

    if (accounts.length > 0) {
      ui.table({
        headers: ["Company", "ID", "Environment", "Key expires", "Current"],
        rows: accounts.map((account) => [
          account.company.name,
          account.company.id,
          environmentLabel(account),
          account.expires_at?.slice(0, 10) ?? "Never",
          isCurrent(account.company.id) ? "Yes" : "",
        ]),
      });
    }
  }
}
