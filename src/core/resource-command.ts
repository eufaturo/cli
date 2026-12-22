import { feedFor, type Page } from "@laravel/baton/core";
import type { Ui } from "@laravel/baton/headless";
import { type Query, RecordsApi } from "../api/records.js";
import { EufaturoCommand } from "./command.js";
import { EufaturoError } from "./errors.js";
import type { FlatRecord } from "./records.js";
import { type Resource, sentence } from "./resource.js";

const looksLikeId = ({ numbered }: Resource, wanted: string): boolean =>
  (numbered === true ? /^\d+$/ : /^[0-9a-hjkmnp-tv-z]{26}$/i).test(wanted);

export const pathOf = (path: string, id: string): string =>
  `${path}/${encodeURIComponent(id)}`;

export const includes = ({ include }: Resource): Query =>
  include === undefined ? {} : { include: include.join(",") };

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
  ): Promise<FlatRecord> {
    const id =
      wanted === undefined
        ? (await this.pick(ui, api, resource, path)).id
        : await this.idOf(ui, api, resource, path, wanted);

    return ui.spin(`Fetching ${resource.noun}...`, () =>
      api.get(pathOf(path, id), includes(resource)),
    );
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
