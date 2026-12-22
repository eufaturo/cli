import { link, pairs } from "@laravel/baton/callout";
import { cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { revokeKey, startSignIn, waitForApproval } from "../api/sign-in.js";
import { accountOutput, environmentLabel } from "../core/accounts.js";
import { openInBrowser } from "../core/browser.js";
import { EufaturoCommand } from "../core/command.js";
import { API_KEY_ENV_VAR, apiKeyFromEnvironment } from "../core/settings.js";

export default class Auth extends EufaturoCommand {
  static override description = "Sign in to a company through the browser";

  static override aliases = ["login"];

  static override examples = cli("auth", "auth --no-browser");

  static override flags = {
    browser: Flags.boolean({
      allowNo: true,
      default: true,
      description: "Open the browser",
    }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(Auth);
    const ui = this.open("Sign In", flags);

    this.store.accounts();

    const code = await ui.spin("Starting sign-in...", startSignIn);

    if (this.jsonEnabled()) {
      this.emitJson({
        status: "pending",
        verification_uri: code.verification_uri_complete,
        user_code: code.user_code,
        expires_in: code.expires_in,
      });
    }

    ui.callout("Approve in the browser", [
      "Check that the browser shows this code, then choose a company.",
      pairs({
        Code: code.user_code,
        Address: link(code.verification_uri_complete),
      }),
    ]);

    if (flags.browser) {
      await openInBrowser(code.verification_uri_complete);
    }

    const account = await ui.spin("Waiting for your approval...", () =>
      waitForApproval(code),
    );

    const old = this.store
      .accounts()
      .find(({ company }) => company.id === account.company.id);

    this.store.save(account);

    // Only once the new key is safely stored, so a failure never leaves the person with neither.
    const revoked =
      old === undefined
        ? null
        : await ui.spin("Revoking the old key...", () =>
            revokeKey(old.api_key),
          );

    this.respond({
      status: "signed_in",
      ...accountOutput(account),
      old_key_revoked: revoked,
    });

    if (revoked === false) {
      ui.warning(
        "The old key could not be revoked, so it still works. Delete it in the app, under Settings > API Keys.",
      );
    }

    if (apiKeyFromEnvironment() !== null) {
      ui.warning(
        `\`${API_KEY_ENV_VAR}\` is set, so commands use that key instead. Unset it to use this sign-in.`,
      );
    }

    ui.success(
      `Signed in to \`${account.company.name}\` (${environmentLabel(account)}).`,
    );
  }
}
