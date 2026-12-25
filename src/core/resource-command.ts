import { feedFor, type Page, writeWarningJson } from "@laravel/baton/core";
import type { Ui } from "@laravel/baton/headless";
import { ApiError } from "../api/errors.js";
import { type Query, RecordsApi } from "../api/records.js";
import { EufaturoCommand } from "./command.js";
import { EufaturoError } from "./errors.js";
import { cents, complaint } from "./input.js";
import type { FlatRecord } from "./records.js";
import { type Resource, sentence } from "./resource.js";

export const looksLikeId = ({ numbered }: Resource, wanted: string): boolean =>
  (numbered === true ? /^\d+$/ : /^[0-9a-hjkmnp-tv-z]{26}$/i).test(wanted);

export const pathOf = (path: string, id: string): string =>
  `${path}/${encodeURIComponent(id)}`;

/**
 * What a command does with a record's related ones. The API refuses the whole request when the key
 * can't view one of them, so only a command that `needs` them lets that stop it.
 */
type Related = "needs" | "shows" | "ignores";

export abstract class ResourceCommand extends EufaturoCommand {
  protected records(ui: Ui, company?: string): RecordsApi {
    return new RecordsApi(this.connect(ui, company));
  }

  /** The record a person or a script named, by id or name, or picks from the list. */
  protected async find(
    ui: Ui,
    api: RecordsApi,
    resource: Resource,
    path: string,
    wanted: string | undefined,
    related: Related,
  ): Promise<FlatRecord> {
    const id =
      wanted === undefined
        ? (await this.pick(ui, api, resource, path)).id
        : await this.idOf(ui, api, resource, path, wanted);

    return this.read(ui, api, resource, pathOf(path, id), related);
  }

  protected async read(
    ui: Ui,
    api: RecordsApi,
    resource: Resource,
    address: string,
    related: Related,
  ): Promise<FlatRecord> {
    const fetching = `Fetching ${resource.noun}...`;

    if (resource.include === undefined || related === "ignores") {
      return ui.spin(fetching, () => api.get(address));
    }

    const include = resource.include.join(",");

    try {
      return await ui.spin(fetching, () => api.get(address, { include }));
    } catch (error) {
      if (
        related === "needs" ||
        !(error instanceof ApiError) ||
        error.status !== 403
      ) {
        throw error;
      }

      // Without them a key that can't view the record itself is still refused, and says so.
      const record = await ui.spin(fetching, () => api.get(address));
      const message = `Related records were left out. ${error.message}`;

      ui.warning(message);

      if (this.jsonEnabled()) {
        writeWarningJson(message);
      }

      return record;
    }
  }

  protected async idOf(
    ui: Ui,
    api: RecordsApi,
    resource: Resource,
    path: string,
    wanted: string,
  ): Promise<string> {
    if (looksLikeId(resource, wanted)) {
      return wanted;
    }

    const all = await ui.spin(`Finding ${resource.noun}...`, () =>
      api.list(path, resource.plural).all(),
    );

    const word = wanted.toLowerCase();
    const matches = all.filter((record) =>
      [resource.name(record), ...(resource.alsoKnownAs?.(record) ?? [])].some(
        (name) => name.toLowerCase() === word,
      ),
    );

    if (matches[0] === undefined) {
      throw new EufaturoError(`No ${resource.noun} called \`${wanted}\`.`, {
        code: "resource_not_found",
      });
    }

    if (matches.length > 1) {
      throw new EufaturoError(
        `More than one ${resource.noun} is called \`${wanted}\`. Use its ID: ${matches.map(({ id }) => `\`${id}\``).join(", ")}.`,
        { code: "resource_ambiguous" },
      );
    }

    return matches[0].id;
  }

  protected async pick(
    ui: Ui,
    api: RecordsApi,
    resource: Resource,
    path: string,
    query: Query = {},
  ): Promise<FlatRecord> {
    if (!this.isInteractive) {
      throw new EufaturoError(`Say which ${resource.noun}, by ID or name.`, {
        code: "invalid_input",
        exitCode: 2,
      });
    }

    const source = api.list(path, resource.plural, query);

    await ui.spin(`Fetching ${resource.plural}...`, () => source.more());

    if (source.items.length === 0) {
      throw new EufaturoError(`There are no ${resource.plural} yet.`, {
        code: "resource_not_found",
      });
    }

    const picked = await ui.dataTable({
      label: sentence(resource.noun),
      items: source.items,
      columns: resource.columns,
      feed: feedFor(source),
      describe: (record) => ({
        value: resource.name(record),
        info: record.id,
        title: sentence(resource.noun),
      }),
      announce: true,
    });

    if (picked === null) {
      throw new EufaturoError(`No ${resource.noun} chosen.`, {
        code: "invalid_input",
      });
    }

    return picked;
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

  /** An amount in cents, asked for when no flag gave it. */
  protected async amount(ui: Ui, flag: string, label: string): Promise<number> {
    if (!this.isInteractive) {
      throw new EufaturoError(`Pass the amount with \`--${flag}\`.`, {
        code: "invalid_input",
        exitCode: 2,
      });
    }

    return cents(
      await ui.text({
        label,
        placeholder: "12.50",
        required: true,
        validate: complaint(cents),
      }),
    );
  }

  /** Where a resource's records live: under the parent's record, when they have one. */
  protected async pathFor(
    ui: Ui,
    api: RecordsApi,
    resource: Resource,
    parent: string | undefined,
  ): Promise<{ path: string; parentId?: string }> {
    if (resource.parent === undefined) {
      return { path: resource.path };
    }

    const owner = resource.parent;
    const parentId =
      parent === undefined
        ? (await this.pick(ui, api, owner, owner.path)).id
        : await this.idOf(ui, api, owner, owner.path, parent);

    return {
      path: `${pathOf(owner.path, parentId)}${resource.path}`,
      parentId,
    };
  }

  protected pages(
    api: RecordsApi,
    path: string,
    query: Query,
  ): (page: number) => Promise<Page<FlatRecord>> {
    return (page) => api.page(path, page, query);
  }
}
