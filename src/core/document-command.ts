import { CliError } from "@laravel/baton/core";
import type { Ui } from "@laravel/baton/headless";
import type { RecordsApi } from "../api/records.js";
import { documents } from "../resources/documents.js";
import { sequences } from "../resources/settings.js";
import { whereabouts } from "./accounts.js";
import { EufaturoError } from "./errors.js";
import type { FlatRecord } from "./records.js";
import type { Resource } from "./resource.js";
import { ResourceCommand } from "./resource-command.js";

export abstract class DocumentCommand extends ResourceCommand {
  /** Asks before something permanent, naming the company and whether it is the real one. */
  protected async confirmPermanent(
    ui: Ui,
    action: string,
    flags: { company?: string | undefined; force: boolean },
  ): Promise<void> {
    const question = `${action} in ${whereabouts(this.store, flags.company)}? This can't be undone.`;

    if (!flags.force && !this.isInteractive) {
      throw new CliError(`${question} Pass \`--force\` to confirm.`, {
        code: "force_required",
      });
    }

    await this.confirmDestructive(ui, question);
  }

  protected document(
    ui: Ui,
    api: RecordsApi,
    wanted: string | undefined,
  ): Promise<FlatRecord> {
    return this.find(ui, api, documents, documents.path, wanted, "needs");
  }

  /** The one named, the company's default one, or the one picked when there is no default. */
  protected async chosenOrDefault(
    ui: Ui,
    api: RecordsApi,
    resource: Resource,
    flag: string,
    wanted: string | undefined,
  ): Promise<string> {
    if (wanted !== undefined) {
      return this.idOf(ui, api, resource, resource.path, wanted);
    }

    const all = await ui.spin(`Fetching ${resource.plural}...`, () =>
      api.list(resource.path, resource.plural).all(),
    );

    const usual =
      all.find(({ is_default }) => is_default === true) ??
      (all.length === 1 ? all[0] : undefined);

    if (usual !== undefined) {
      return usual.id;
    }

    if (!this.isInteractive) {
      throw new EufaturoError(
        `There is no default ${resource.noun}. Pass one with \`--${flag}\`.`,
        { code: "invalid_input", exitCode: 2 },
      );
    }

    return (await this.pick(ui, api, resource, resource.path)).id;
  }

  protected sequence(
    ui: Ui,
    api: RecordsApi,
    wanted: string | undefined,
  ): Promise<string> {
    return this.chosenOrDefault(ui, api, sequences, "sequence-id", wanted);
  }
}
