import { cli } from "@laravel/baton/oclif";
import {
  accountOutput,
  currentAccount,
  environmentLabel,
  environmentOf,
} from "../../core/accounts.js";
import { EufaturoCommand } from "../../core/command.js";
import { signIns } from "../../core/config-store.js";
import {
  API_KEY_ENV_VAR,
  apiKeyFromEnvironment,
  apiUrl,
} from "../../core/settings.js";

export default class AuthStatus extends EufaturoCommand {
  static override description =
    "List the companies you are signed in to, and the one commands use";

  static override aliases = ["auth:list", "whoami"];

  static override examples = cli("auth:status", "auth:status --json");

  async run(): Promise<void> {
    const { flags } = await this.parse(AuthStatus);
    const ui = this.open("Sign-in Status", flags);
    const key = apiKeyFromEnvironment();
    const usesEnvironment = key !== null;
    const environment = key === null ? undefined : environmentOf(key);
    const host = apiUrl();
    const accounts = signIns().map((signIn) => ({
      ...signIn,
      current: signIn.current && !usesEnvironment,
    }));

    if (!usesEnvironment && accounts.length === 0) {
      currentAccount(this.store);
    }

    this.respond({
      host,
      source: usesEnvironment ? "environment" : "config",
      ...(environment === undefined ? {} : { environment }),
      accounts: accounts.map((account) => ({
        ...accountOutput(account),
        host: account.host,
        current: account.current,
      })),
    });

    if (usesEnvironment) {
      ui.info(
        `Commands use the key in \`${API_KEY_ENV_VAR}\`${environment === undefined ? "" : ` (${environmentLabel({ environment })})`}.`,
      );
    }

    if (accounts.length > 0) {
      const elsewhere = accounts.some((account) => account.host !== host);

      // Not a table, which cuts off what tells a company from its sandbox.
      ui.details(
        accounts.map((account) => ({
          label: account.current ? "In use" : "Signed in",
          value: [
            { value: account.company.name, suffix: account.company.id },
            `${environmentLabel(account)}${elsewhere ? ` on ${new URL(account.host).host}` : ""}`,
            account.expires_at === null
              ? "Key never expires"
              : `Key expires ${account.expires_at.slice(0, 10)}`,
          ],
        })),
      );
    }

    if (!usesEnvironment && !accounts.some(({ current }) => current)) {
      ui.info(
        "Commands have no company to use. Run `eufaturo auth:switch` to choose one.",
      );
    }
  }
}
