import { CliError } from "@laravel/baton/core";
import type { Ui } from "@laravel/baton/headless";
import type { RecordsApi } from "../api/records.js";
import { documents } from "../resources/documents.js";
import { sequences } from "../resources/settings.js";
import { whereabouts } from "./accounts.js";
import type { FlatRecord } from "./records.js";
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

  protected sequence(
    ui: Ui,
    api: RecordsApi,
    wanted: string | undefined,
  ): Promise<string> {
    return this.chosenOrDefault(ui, api, sequences, "sequence-id", wanted);
  }
}
