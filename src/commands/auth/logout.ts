import { cli } from "@laravel/baton/oclif";
import { revokeKey } from "../../api/sign-in.js";
import { currentAccount } from "../../core/accounts.js";
import { companyFlag, EufaturoCommand } from "../../core/command.js";

export default class AuthLogout extends EufaturoCommand {
  static override description = "Sign out of a company and revoke its key";

  static override aliases = ["logout"];

  static override examples = cli(
    "auth:logout",
    'auth:logout --company="My Company"',
  );

  static override flags = companyFlag;

  async run(): Promise<void> {
    const { flags } = await this.parse(AuthLogout);
    const ui = this.open("Sign Out", flags);
    const account = currentAccount(this.store, flags.company);

    const revoked = await ui.spin("Revoking the key...", () =>
      revokeKey(account.api_key),
    );

    this.store.remove(account.company.id);

    this.respond({ company: account.company, revoked });

    if (!revoked) {
      ui.warning(
        "The key could not be revoked, so it still works. Delete it in the app, under Settings > API Keys.",
      );
    }

    ui.success(`Signed out of \`${account.company.name}\`.`);
  }
}
