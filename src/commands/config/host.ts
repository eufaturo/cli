import { BaseCommand, cli } from "@laravel/baton/oclif";
import { Args, Flags } from "@oclif/core";
import { ConfigStore } from "../../core/config-store.js";
import { EufaturoError } from "../../core/errors.js";
import {
  API_KEY_ENV_VAR,
  API_URL_ENV_VAR,
  apiKeyFromEnvironment,
  chooseHost,
  currentHost,
  hostUrl,
} from "../../core/settings.js";

export default class ConfigHost extends BaseCommand {
  static override description =
    "Show or change the Eufaturo API host commands use";

  static override examples = cli(
    "config:host",
    "config:host api.example.com",
    "config:host --reset",
  );

  static override args = {
    host: Args.string({
      description: "The API's host, such as api.example.com",
    }),
  };

  static override flags = {
    reset: Flags.boolean({ description: "Go back to Eufaturo's own host" }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(ConfigHost);
    const ui = this.open("API Host", flags);
    const changes = args.host !== undefined || flags.reset;

    if (args.host !== undefined && flags.reset) {
      throw new EufaturoError("Pass a host or `--reset`, not both.", {
        code: "invalid_host",
      });
    }

    if (changes) {
      const url = args.host === undefined ? null : hostUrl(args.host);

      if (args.host !== undefined && url === null) {
        throw new EufaturoError(
          `\`${args.host}\` is not a host the CLI can use. It must be an https address, or a local one, with no path.`,
          { code: "invalid_host" },
        );
      }

      chooseHost(url);
    }

    const { url, source } = currentHost();
    const signedIn = new ConfigStore().accounts().length > 0;

    this.respond({ host: url, source, signed_in: signedIn });

    if (!changes) {
      ui.value("Host", url);
    }

    if (source === "environment") {
      ui.warning(
        `\`${API_URL_ENV_VAR}\` is set, so commands use \`${url}\` whichever host is chosen here.`,
      );
    }

    if (apiKeyFromEnvironment() !== null) {
      ui.warning(
        `\`${API_KEY_ENV_VAR}\` is set, so commands send that key to \`${url}\`.`,
      );
    } else if (!signedIn) {
      ui.info("You are not signed in there. Run `eufaturo auth`.");
    }

    if (changes && source !== "environment") {
      ui.success(`Host \`${url}\` chosen.`);
    }
  }
}
