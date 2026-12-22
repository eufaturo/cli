import { BaseCommand, cli } from "@laravel/baton/oclif";
import { EufaturoError } from "../core/errors.js";
import {
  installCommand,
  installerOf,
  isNewer,
  latestVersion,
  launchPaths,
  releaseOf,
  run,
} from "../core/updates.js";

export default class SelfUpdate extends BaseCommand {
  static override description = "Update the Eufaturo CLI to its latest version";

  static override examples = cli("self-update", "self-update --json");

  static override flags = {};

  async run(): Promise<void> {
    const { flags } = await this.parse(SelfUpdate);
    const ui = this.open("Update Eufaturo CLI", flags);
    const { bin } = this.config;
    const release = releaseOf(this.config);

    if (release === null) {
      throw new EufaturoError(
        "This copy of the CLI was not installed from npm, so there is nothing to update it from.",
        { code: "update_unavailable" },
      );
    }

    const previous = release.current;
    const latest = await ui.spin("Looking for a newer version...", () =>
      latestVersion(release),
    );

    if (!isNewer(latest, previous)) {
      this.respond({ previous, latest, current: previous, updated: false });

      ui.info(`Version \`${previous}\` is already the latest.`);

      return;
    }

    const installer = installerOf(launchPaths(), release.name);

    if (installer === null) {
      throw new EufaturoError(
        `Version \`${latest}\` is available, but this copy is not a global install. Update \`${release.name}\` the way you installed it.`,
        { code: "update_unavailable" },
      );
    }

    const command = installCommand(installer, release.name, latest);
    const typed = command.join(" ");
    const installed = await ui.spin(`Updating with ${installer}...`, () =>
      run(command),
    );

    if (!installed.ok) {
      const reason = installed.output.trim().split("\n").slice(-10).join("\n");

      throw new EufaturoError(
        `Could not update with \`${typed}\`.${reason === "" ? "" : `\n\n${reason}`}`,
        { code: "update_failed" },
      );
    }

    // Asks the CLI that runs next, which is not always the one just installed.
    const { stdout } = await run([bin, "--version"]);
    const current = /\/(\d+\.\d+\.\d+\S*)/.exec(stdout)?.[1] ?? null;

    if (current !== latest) {
      throw new EufaturoError(
        `Version \`${latest}\` was installed, but \`${bin}\` still runs ${current === null ? "something else" : `\`${current}\``}. Look for another copy of it on your \`PATH\`.`,
        { code: "update_failed" },
      );
    }

    const skills = await ui.spin("Updating agent skills...", () =>
      run([bin, "skills:install", "--update", "--json"]),
    );

    this.respond({
      previous,
      latest,
      current,
      updated: true,
      skills: skillsIn(skills.stdout),
    });

    ui.success(`Eufaturo CLI \`${current}\` installed.`);

    if (!skills.ok) {
      ui.warning(
        `Could not update your agent skills. Run \`${bin} skills:install\` to try again.`,
      );
    }
  }
}

function skillsIn(stdout: string): unknown {
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}
