import { cli } from "@laravel/baton/oclif";
import { Args } from "@oclif/core";
import {
  accountOutput,
  currentAccount,
  environmentLabel,
  findSignIn,
} from "../../core/accounts.js";
import { EufaturoCommand } from "../../core/command.js";
import { ConfigStore, type SignIn, signIns } from "../../core/config-store.js";
import { EufaturoError } from "../../core/errors.js";
import { chooseHost, currentHost } from "../../core/settings.js";

export default class AuthSwitch extends EufaturoCommand {
  static override description =
    "Choose the company commands use, on any host you are signed in to";

  static override examples = cli("auth:switch", 'auth:switch "My Company"');

  static override args = {
    company: Args.string({ description: "The company, by ID or name" }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(AuthSwitch);
    const ui = this.open("Switch Company", flags);
    const host = currentHost();
    // A host set in the environment stays in use, so a company on another one could not be.
    const choices = signIns().filter(
      (signIn) => host.source !== "environment" || signIn.host === host.url,
    );

    if (choices.length === 0) {
      currentAccount(this.store);
    }

    if (args.company === undefined && !this.isInteractive) {
      throw new EufaturoError("Say which company to use, by ID or name.");
    }

    // The same company can be signed in on two hosts, so its ID alone doesn't say which.
    const choiceOf = (signIn: SignIn) =>
      signIn.host === host.url
        ? signIn.company.id
        : `${signIn.host}/${signIn.company.id}`;

    const chosen =
      args.company ??
      (await ui.select({
        label: "Company",
        options: choices.map((signIn) => ({
          value: choiceOf(signIn),
          label: `${signIn.company.name} (${environmentLabel(signIn)})${signIn.host === host.url ? "" : ` on ${signIn.host}`}`,
        })),
      }));

    const account =
      choices.find((signIn) => choiceOf(signIn) === chosen) ??
      findSignIn(choices, chosen, host.url);

    new ConfigStore(account.host).setDefault(account.company.id);

    if (account.host !== host.url) {
      chooseHost(account.host);
    }

    this.respond({ ...accountOutput(account), host: account.host });

    ui.success(
      `Now using \`${account.company.name}\` (${environmentLabel(account)})${account.host === host.url ? "" : ` on \`${account.host}\``}.`,
    );
  }
}
