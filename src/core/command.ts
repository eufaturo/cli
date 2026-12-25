import type { Ui } from "@laravel/baton/headless";
import { BaseCommand } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import { type ApiClient, createApiClient } from "../api/client.js";
import { ApiError } from "../api/errors.js";
import { currentAccount } from "./accounts.js";
import { ConfigStore } from "./config-store.js";
import { authRequired, EufaturoError } from "./errors.js";
import {
  API_KEY_ENV_VAR,
  apiKeyFromEnvironment,
  currentHost,
} from "./settings.js";
import { updateNotice } from "./update-notice.js";
import { releaseOf } from "./updates.js";

export const companyFlag = {
  company: Flags.string({
    description: "The company to use, by ID or name",
    helpGroup: "GLOBAL",
  }),
};

export abstract class EufaturoCommand extends BaseCommand {
  private configStore: ConfigStore | undefined;

  protected get store(): ConfigStore {
    this.configStore ??= new ConfigStore();

    return this.configStore;
  }

  /**
   * Under the title, a person sees which host was chosen, unless it is production. It is also the
   * only place a newer version is mentioned.
   */
  override open(...[title, flags]: Parameters<BaseCommand["open"]>): Ui {
    const ui = super.open(title, flags);
    const newer = this.isInteractive
      ? updateNotice(this.config.cacheDir, releaseOf(this.config))
      : null;

    if (newer !== null) {
      ui.info(
        `Version \`${newer}\` is available. Run \`${this.config.bin} self-update\` to update.`,
      );
    }

    const host = currentHost();

    if (host.source === "config") {
      ui.value("Host", host.url);
    }

    return ui;
  }

  protected connect(ui: Ui, company?: string): ApiClient {
    const fromEnvironment = apiKeyFromEnvironment();

    if (fromEnvironment !== null) {
      if (company !== undefined) {
        throw new EufaturoError(
          `\`--company\` cannot be used while \`${API_KEY_ENV_VAR}\` is set, as that key already belongs to one company.`,
        );
      }

      return createApiClient(fromEnvironment);
    }

    const account = currentAccount(this.store, company);

    if (this.store.accounts().length > 1) {
      ui.value("Company", account.company.name);
    }

    return createApiClient(account.api_key);
  }

  override async catch(error: unknown): Promise<never> {
    if (error instanceof ApiError && error.status === 401) {
      const fix =
        apiKeyFromEnvironment() === null
          ? "Run `eufaturo auth` to sign in again."
          : `Check the key in \`${API_KEY_ENV_VAR}\`.`;

      return super.catch(authRequired(`${error.message} ${fix}`));
    }

    return super.catch(error);
  }
}
