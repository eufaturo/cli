import { cli } from "@laravel/baton/oclif";
import { Args } from "@oclif/core";
import {
  accountOutput,
  currentAccount,
  environmentLabel,
  findAccount,
} from "../../core/accounts.js";
import { EufaturoCommand } from "../../core/command.js";
import { EufaturoError } from "../../core/errors.js";

export default class AuthSwitch extends EufaturoCommand {
  static override description = "Choose the company commands use";

  static override examples = cli("auth:switch", 'auth:switch "My Company"');

  static override args = {
    company: Args.string({ description: "The company, by ID or name" }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(AuthSwitch);
    const ui = this.open("Switch Company", flags);
    const accounts = this.store.accounts();

    if (accounts.length === 0) {
      currentAccount(this.store);
    }

    if (args.company === undefined && !this.isInteractive) {
      throw new EufaturoError("Say which company to use, by ID or name.");
    }

    const wanted =
      args.company ??
      (await ui.select({
        label: "Company",
        options: accounts.map((account) => ({
          value: account.company.id,
          label: `${account.company.name} (${environmentLabel(account)})`,
        })),
      }));

    const account = findAccount(accounts, wanted);

    this.store.setDefault(account.company.id);

    this.respond(accountOutput(account));

    ui.success(
      `Now using \`${account.company.name}\` (${environmentLabel(account)}).`,
    );
  }
}
