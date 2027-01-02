import { EXIT_CODES } from "@laravel/baton/core";
import { BaseCommand, BaseHelp, commandNotFound } from "@laravel/baton/oclif";
import type { Config, Hook, Interfaces } from "@oclif/core";

/**
 * The commands a shortened name could mean: `d:fin` is `document:finalize`. Each part is the start
 * of the command's own, and one written in full means only itself, so `product:l` is never
 * `product-variant:list`.
 */
export function commandsFor(typed: string, ids: readonly string[]): string[] {
  const parts = typed.toLowerCase().split(":");

  if (parts.includes("")) {
    return [];
  }

  let found = ids
    .map((id) => ({ id, parts: id.split(":") }))
    .filter((command) => command.parts.length === parts.length);

  for (const [index, part] of parts.entries()) {
    const exact = found.filter((command) => command.parts[index] === part);

    found =
      exact.length > 0
        ? exact
        : found.filter((command) => command.parts[index]?.startsWith(part));
  }

  return found.map(({ id }) => id).sort();
}

/** Stands in for the command that isn't known yet, to tell whether a person is there to see it. */
class Unknown extends BaseCommand {
  async run(): Promise<void> {}
}

const isPerson = (config: Interfaces.Config): boolean =>
  new Unknown(process.argv.slice(2), config as Config).isInteractive;

/** Only for a person: a script with a shortened name would break once another command matches it. */
const meantBy = (typed: string, config: Interfaces.Config): string[] =>
  isPerson(config)
    ? commandsFor(
        typed,
        config.commands.filter(({ hidden }) => !hidden).map(({ id }) => id),
      )
    : [];

export const shortNames: Hook.CommandNotFound = async function (options) {
  const { id, argv = [], config } = options;
  const [only, ...others] = meantBy(id, config);

  if (only === undefined) {
    return commandNotFound.call(this, options);
  }

  if (others.length === 0) {
    return config.runCommand(only, argv);
  }

  const ui = await import("@laravel/baton");
  const { bullets } = await import("@laravel/baton/callout");

  ui.error(`\`${id}\` could be more than one command.`);
  ui.callout("Did you mean one of these?", [
    bullets([only, ...others].map((name) => `\`${config.bin} ${name}\``)),
  ]);

  return this.exit(EXIT_CODES.notFound);
};

/** `eufaturo d:fin --help` is about the command it would run. */
export class Help extends BaseHelp {
  override async showHelp(argv: string[]): Promise<void> {
    const [typed = "", ...rest] = argv;
    const known =
      this.config.findCommand(typed) ?? this.config.findTopic(typed);
    const [only, ...others] =
      known === undefined ? meantBy(typed, this.config) : [];

    await super.showHelp(
      only !== undefined && others.length === 0 ? [only, ...rest] : argv,
    );
  }
}
