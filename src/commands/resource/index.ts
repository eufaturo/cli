import { EXIT_CODES } from "@laravel/baton/core";
import type { Ui } from "@laravel/baton/headless";
import { cli, listFlags } from "@laravel/baton/oclif";
import { Args, Flags } from "@oclif/core";
import { ApiError } from "../../api/errors.js";
import type { Query, RecordsApi } from "../../api/records.js";
import { companyFlag } from "../../core/command.js";
import { EufaturoError } from "../../core/errors.js";
import { askFor, currentValue, flagsFor, valueFor } from "../../core/fields.js";
import { cents, dataFlag, readData } from "../../core/input.js";
import {
  askForOptions,
  mergeOptions,
  optionsOf,
  readOptions,
  writeOptions,
} from "../../core/options.js";
import type { FlatRecord } from "../../core/records.js";
import {
  type Field,
  fieldsFor,
  flagOf,
  has,
  put,
  type Resource,
  sentence,
  titleCase,
} from "../../core/resource.js";
import { pathOf, ResourceCommand } from "../../core/resource-command.js";

/**
 * The commands every kind of record shares. Each function makes one command for one resource, so
 * what differs between a brand and a vehicle is their definition and nothing else.
 */

type Given = Record<string, string | undefined>;

const an = (noun: string): string =>
  `${/^[aeio]/.test(noun) ? "an" : "a"} ${noun}`;

type ArgMap = Record<string, ReturnType<typeof Args.string>>;

type FlagMap = Record<string, ReturnType<typeof Flags.string>>;

/** `price group` as the argument `price-group`. */
const argName = ({ noun }: Resource): string => noun.replaceAll(" ", "-");

const arg = (resource: Resource, by = "by ID or name"): ArgMap => ({
  [argName(resource)]: Args.string({
    description: `The ${resource.noun}, ${by}`,
  }),
});

const parentArg = ({ parent }: Resource): ArgMap =>
  parent === undefined ? {} : arg(parent);

const recordArgs = (resource: Resource, by?: string): ArgMap => ({
  ...parentArg(resource),
  ...arg(resource, by),
});

/** The flags as a form takes them: one text each, with a repeatable flag's on lines of their own. */
const typed = (flags: Record<string, unknown>): Given =>
  Object.fromEntries(
    Object.entries(flags).map(([name, value]) => [
      name,
      Array.isArray(value) ? value.join("\n") : value,
    ]),
  ) as Given;

/** The parent and the record as they were typed. */
const named = (
  resource: Resource,
  args: Given,
): { parent: string | undefined; record: string | undefined } => ({
  parent:
    resource.parent === undefined ? undefined : args[argName(resource.parent)],
  record: args[argName(resource)],
});

const filterFlags = (filters: readonly ListFilter[]): FlagMap =>
  Object.fromEntries(
    filters.map(({ flag, description, options }) => [
      flag,
      options === undefined
        ? Flags.boolean({ description, allowNo: true })
        : Flags.string({
            description,
            options: [...options],
            multiple: true,
          }),
    ]),
  ) as unknown as FlagMap;

const example = (resource: Resource, verb: string, rest = ""): string =>
  [
    `${resource.topic}:${verb}`,
    ...(resource.parent === undefined
      ? []
      : [`"My ${titleCase(resource.parent.noun)}"`]),
    rest,
  ]
    .filter((part) => part !== "")
    .join(" ");

export type ListFilter = {
  flag: string;
  description: string;
  query: string;
  /** Repeatable. Without any, the filter is a yes or no. */
  options?: readonly string[];
  /** The API takes one value alone, so the last one given counts. */
  single?: boolean;
};

export function listCommand(
  resource: Resource,
  filters: readonly ListFilter[] = [],
  { query: fixed = {}, opens = true }: { query?: Query; opens?: boolean } = {},
) {
  return class List extends ResourceCommand {
    static override description = `List ${resource.plural}`;

    static override examples = cli(
      example(resource, "list"),
      example(resource, "list", "--json"),
    );

    static override args: ArgMap = parentArg(resource);

    static override flags = {
      ...companyFlag,
      ...listFlags,
      ...filterFlags(filters),
    };

    async run(): Promise<void> {
      const { args, flags } = await this.parse(List);
      const ui = this.open(titleCase(resource.plural), flags);
      const api = this.records(ui, flags.company);
      const given = flags as Record<string, unknown>;

      const { path, parentId } = await this.pathFor(
        ui,
        api,
        resource,
        named(resource, args).parent,
      );

      const query: Query = { ...fixed };

      for (const { flag, query: name, single } of filters) {
        const value = given[flag] as boolean | string[] | undefined;
        const last = Array.isArray(value) ? value.at(-1) : undefined;

        if (value !== undefined) {
          query[name] = single === true && last !== undefined ? last : value;
        }
      }

      await this.browse(ui, this.pages(api, path, query), {
        label: sentence(resource.noun),
        fetching: `Fetching ${resource.plural}...`,
        empty: `No ${resource.plural} yet.`,
        id: ({ id }) => id,
        columns: resource.columns,
        ...(opens
          ? {
              opens: `${resource.topic}:get`,
              scope: [
                ...(flags.company === undefined
                  ? []
                  : [`--company=${flags.company}`]),
                ...(parentId === undefined ? [] : [parentId]),
              ],
            }
          : {}),
      });
    }
  };
}

export function getCommand(resource: Resource) {
  return class Get extends ResourceCommand {
    static override description = `Show ${an(resource.noun)}`;

    static override examples = cli(
      example(resource, "get"),
      example(resource, "get", "<id> --json"),
    );

    static override args: ArgMap = recordArgs(resource);

    static override flags = companyFlag;

    async run(): Promise<void> {
      const { args, flags } = await this.parse(Get);
      const ui = this.open(`${titleCase(resource.noun)} Details`, flags);
      const api = this.records(ui, flags.company);
      const wanted = named(resource, args);
      const { path } = await this.pathFor(ui, api, resource, wanted.parent);
      const record = await this.find(
        ui,
        api,
        resource,
        path,
        wanted.record,
        "shows",
      );

      this.respond(record);

      ui.details(resource.details(record));
    }
  };
}

/** Everything `create` and `update` do alike: picking references and reading `--data`. */
abstract class WriteCommand extends ResourceCommand {
  protected async ask(
    ui: Ui,
    api: RecordsApi,
    field: Field,
    current: string | undefined,
    path: string,
  ): Promise<string> {
    if (field.kind === "options") {
      // The options are on the product the variant is under.
      const product = await ui.spin("Fetching product...", () =>
        api.get(path.slice(0, path.lastIndexOf("/")), { include: "options" }),
      );

      return writeOptions(
        await askForOptions(
          ui,
          product,
          current === undefined || current === "" ? [] : readOptions(current),
        ),
      );
    }

    if (field.kind !== "reference") {
      return askFor(ui, field, current);
    }

    const to = field.to();

    return (await this.pick(ui, api, to, to.path)).id;
  }

  /** A reference named by a word becomes its id, unless the API takes the word itself. */
  protected async settle(
    ui: Ui,
    api: RecordsApi,
    field: Field,
    raw: string,
  ): Promise<unknown> {
    if (field.kind === "price") {
      return this.defaultPrice(ui, api, field.in(), raw);
    }

    if (field.kind !== "reference" || raw === "" || field.takesCode === true) {
      return valueFor(field, raw);
    }

    const to = field.to();

    return this.idOf(ui, api, to, to.path, raw);
  }

  private async defaultPrice(
    ui: Ui,
    api: RecordsApi,
    groups: Resource,
    raw: string,
  ): Promise<unknown> {
    const price = cents(raw);
    const group = await ui.spin(`Fetching ${groups.plural}...`, () =>
      api
        .list(groups.path, groups.plural)
        .find(({ is_default }) => is_default === true),
    );

    if (group === undefined) {
      throw new EufaturoError(
        `There is no default ${groups.noun} to set the price in.`,
        { code: "invalid_input" },
      );
    }

    return [{ price_group_id: group.id, price }];
  }

  /** With nobody to ask, a reference with no flag is the company's default one, if it has one. */
  protected async fallbackFor(
    api: RecordsApi,
    field: Field,
  ): Promise<string | undefined> {
    if (field.fallback !== undefined || field.kind !== "reference") {
      return field.fallback;
    }

    const to = field.to();

    return (
      await api
        .list(to.path, to.plural)
        .find(({ is_default }) => is_default === true)
    )?.id;
  }
}

export function createCommand(resource: Resource) {
  const fields = fieldsFor(resource, "create");

  return class Create extends WriteCommand {
    static override description = `Create ${an(resource.noun)}`;

    static override examples = cli(
      ...(resource.data === true
        ? [example(resource, "create", `--data=@${resource.topic}.json`)]
        : [
            example(resource, "create"),
            example(
              resource,
              "create",
              fields
                .filter(
                  ({ required, fallback, kind }) =>
                    required === true &&
                    fallback === undefined &&
                    kind !== "reference",
                )
                .map((field) => `--${flagOf(field)}=<value>`)
                .join(" "),
            ),
          ]),
    );

    static override args: ArgMap = parentArg(resource);

    static override flags = {
      ...companyFlag,
      ...flagsFor(fields),
      ...((resource.data === true ? dataFlag : {}) as FlagMap),
    };

    async run(): Promise<void> {
      const { args, flags } = await this.parse(Create);
      const ui = this.open(`Create ${titleCase(resource.noun)}`, flags);
      const given = typed(flags);
      const data = requestFrom(resource, given.data);
      const api = this.records(ui, flags.company);
      const { path } = await this.pathFor(
        ui,
        api,
        resource,
        named(resource, args).parent,
      );
      const form = this.form(ui, { flags: given });

      const record = await form.submit(async () => {
        const body = structuredClone(data);

        for (const field of fields) {
          const flag = flagOf(field);

          const raw =
            field.required === true
              ? await form.field<string>(field.key, {
                  flag,
                  prompt: (current) => this.ask(ui, api, field, current, path),
                  fallback: () => this.fallbackFor(api, field),
                })
              : form.declare(field.key, { flag });

          if (raw !== undefined) {
            put(body, field.key, await this.settle(ui, api, field, raw));
          }
        }

        return ui.spin(`Creating ${resource.noun}...`, () =>
          api.create(path, body),
        );
      });

      this.respond(record);

      ui.success(
        `${sentence(resource.noun)} \`${resource.name(record)}\` created.`,
      );
    }
  };
}

export function updateCommand(resource: Resource) {
  const fields = fieldsFor(resource, "update");

  return class Update extends WriteCommand {
    static override description = `Update ${an(resource.noun)}`;

    static override examples = cli(
      resource.data === true
        ? example(resource, "update", `<id> --data=@${resource.topic}.json`)
        : example(resource, "update"),
      ...(fields[0] === undefined || resource.data === true
        ? []
        : [example(resource, "update", `<id> --${flagOf(fields[0])}=<value>`)]),
    );

    static override args: ArgMap = recordArgs(resource);

    static override flags = {
      ...companyFlag,
      ...flagsFor(fields),
      ...((resource.data === true ? dataFlag : {}) as FlagMap),
      force: Flags.boolean({ description: "Skip confirmation" }),
    };

    async run(): Promise<void> {
      const { args, flags } = await this.parse(Update);
      const ui = this.open(`Update ${titleCase(resource.noun)}`, flags);
      const given = typed(flags);
      const data = requestFrom(resource, given.data);
      const api = this.records(ui, flags.company);
      const wanted = named(resource, args);
      const { path } = await this.pathFor(ui, api, resource, wanted.parent);
      const before = await this.find(
        ui,
        api,
        resource,
        path,
        wanted.record,
        "shows",
      );

      const chosen =
        resource.data === true
          ? { fields: [], fromFlags: true }
          : await this.fieldsToChange(
              ui,
              given,
              fields.map((field) => ({ ...field, flag: flagOf(field) })),
              ({ label }) => label.replace(/\?$/, ""),
            );

      const form = this.form(ui, { flags: given });
      let confirmed = false;

      const record = await form.submit(async () => {
        const body = structuredClone(data);

        for (const field of chosen.fields) {
          const raw = await form.field<string>(field.key, {
            flag: field.flag,
            prompt: (current) =>
              this.ask(
                ui,
                api,
                field,
                current ?? currentValue(field, before),
                path,
              ),
          });

          put(
            body,
            field.key,
            field.kind === "options"
              ? mergeOptions(optionsOf(before), readOptions(raw))
              : await this.settle(ui, api, field, raw),
          );
        }

        keepSiblings(body, fields, before);

        if (!confirmed) {
          await this.confirmUpdate(ui, resource.noun, chosen.fromFlags);
          confirmed = true;
        }

        return ui.spin(`Updating ${resource.noun}...`, () =>
          api.update(pathOf(path, before.id), body),
        );
      });

      this.respond(record);

      ui.success(
        `${sentence(resource.noun)} \`${resource.name(record)}\` updated.`,
      );
    }
  };
}

/**
 * The API replaces a group such as `billing_preferences` whole, so changing one field in it sends
 * the others along as they are.
 */
function keepSiblings(
  body: Record<string, unknown>,
  fields: readonly Field[],
  before: FlatRecord,
): void {
  const changed = new Set(Object.keys(body));

  for (const field of fields) {
    const [group = "", inner] = field.key.split(".");

    if (inner !== undefined && changed.has(group) && !has(body, field.key)) {
      const value = currentValue(field, before);

      if (value === "" && field.required === true) {
        throw new EufaturoError(
          `Could not read the ${field.label.toLowerCase()} set now, which has to be sent along. Pass \`--${flagOf(field)}\`.`,
          { code: "invalid_input", exitCode: 2 },
        );
      }

      put(body, field.key, valueFor(field, value));
    }
  }
}

function requestFrom(
  resource: Resource,
  raw: string | undefined,
): Record<string, unknown> {
  if (resource.data === true && raw === undefined) {
    throw new EufaturoError(
      `Pass the ${resource.noun} as JSON with \`--data\`: inline, \`@file.json\`, or \`-\` for stdin.`,
      { code: "invalid_input", exitCode: 2 },
    );
  }

  return readData(raw);
}

/** Deletes a record the API may only archive, when it was used, and says which of the two it did. */
export function removeCommand(resource: Resource) {
  return class Remove extends ResourceCommand {
    static override description =
      `Delete ${an(resource.noun)}, or archive one that was used`;

    static override examples = cli(
      example(resource, "delete"),
      example(resource, "delete", "<id> --force"),
    );

    static override args: ArgMap = recordArgs(resource);

    static override flags = {
      ...companyFlag,
      force: Flags.boolean({ description: "Skip confirmation" }),
    };

    async run(): Promise<void> {
      const { args, flags } = await this.parse(Remove);
      const ui = this.open(`Delete ${titleCase(resource.noun)}`, flags);
      const api = this.records(ui, flags.company);
      const wanted = named(resource, args);
      const { path } = await this.pathFor(ui, api, resource, wanted.parent);
      const record = await this.find(
        ui,
        api,
        resource,
        path,
        wanted.record,
        "ignores",
      );
      const name = resource.name(record);

      await this.confirmDestructive(ui, `Delete ${resource.noun} \`${name}\`?`);

      const removed = await ui.spin(`Deleting ${resource.noun}...`, () =>
        api.remove(pathOf(path, record.id)),
      );

      this.respond(removed);

      ui.success(
        `${sentence(resource.noun)} \`${name}\` ${removed.archived === true ? "archived, as it was used" : "deleted"}.`,
      );

      if (removed.archived === true) {
        ui.info(
          `Bring it back with \`eufaturo ${resource.topic}:unarchive\` and its ID, \`${record.id}\`.`,
        );
      }
    }
  };
}

export function deleteCommand(resource: Resource) {
  return class Delete extends ResourceCommand {
    static override description = `Delete ${an(resource.noun)}`;

    static override examples = cli(
      example(resource, "delete"),
      example(resource, "delete", "<id> --force"),
    );

    static override args: ArgMap = recordArgs(resource);

    static override flags = {
      ...companyFlag,
      force: Flags.boolean({ description: "Skip confirmation" }),
    };

    async run(): Promise<void> {
      const { args, flags } = await this.parse(Delete);
      const ui = this.open(`Delete ${titleCase(resource.noun)}`, flags);
      const api = this.records(ui, flags.company);
      const wanted = named(resource, args);
      const { path } = await this.pathFor(ui, api, resource, wanted.parent);
      const record = await this.find(
        ui,
        api,
        resource,
        path,
        wanted.record,
        "ignores",
      );
      const name = resource.name(record);

      await this.destroy(
        ui,
        {
          confirm: `Delete ${resource.noun} \`${name}\`?`,
          spinner: `Deleting ${resource.noun}...`,
          json: `${sentence(resource.noun)} deleted.`,
          done: `${sentence(resource.noun)} \`${name}\` deleted.`,
        },
        () => api.delete(pathOf(path, record.id)),
      );
    }
  };
}

export type RecordAction = {
  verb: string;
  /** How the success line says it: `archived`. */
  done: string;
  description: string;
  /** Asks first, and needs `--force` with nobody to ask. */
  confirm?: boolean;
  /** The record is out of the lists, so only its id will find it. */
  byIdOnly?: boolean;
  /** Something the API may refuse to go on without, which only a person can decide. */
  choice?: ActionChoice;
};

export type ActionChoice = {
  /** What the API calls it, in the request and when it refuses one without it. */
  key: string;
  flag: string;
  label: string;
  description: string;
  options: Record<string, (record: FlatRecord) => string>;
};

export const restoreCommand = (resource: Resource) =>
  actionCommand(resource, {
    verb: "restore",
    done: "restored",
    description: `Restore a deleted ${resource.noun}`,
    byIdOnly: true,
  });

export function actionCommand(resource: Resource, action: RecordAction) {
  const { verb, done, byIdOnly = false, confirm = false, choice } = action;

  return class Action extends ResourceCommand {
    static override description = action.description;

    static override examples = cli(example(resource, verb, "<id>"));

    static override args: ArgMap = recordArgs(
      resource,
      byIdOnly ? "by ID" : undefined,
    );

    static override flags = {
      ...companyFlag,
      ...(confirm
        ? { force: Flags.boolean({ description: "Skip confirmation" }) }
        : {}),
      ...(choice === undefined
        ? {}
        : {
            [choice.flag]: Flags.string({
              description: choice.description,
              options: Object.keys(choice.options),
            }),
          }),
    };

    async run(): Promise<void> {
      const { args, flags } = await this.parse(Action);
      const ui = this.open(
        `${titleCase(verb)} ${titleCase(resource.noun)}`,
        flags,
      );
      const { parent, record: wanted } = named(resource, args);

      if (byIdOnly && wanted === undefined) {
        throw new EufaturoError(`Say which ${resource.noun}, by ID.`, {
          code: "invalid_input",
          exitCode: 2,
        });
      }

      const api = this.records(ui, flags.company);
      const { path } = await this.pathFor(ui, api, resource, parent);
      const before: FlatRecord | undefined = byIdOnly
        ? undefined
        : await this.find(ui, api, resource, path, wanted, "ignores");
      const id = before?.id ?? wanted ?? "";
      const name = before === undefined ? id : resource.name(before);

      if (confirm) {
        await this.confirmDestructive(
          ui,
          `${sentence(verb)} ${resource.noun} \`${name}\`?`,
        );
      }

      const act = (body?: Record<string, string>) =>
        ui.spin(`${sentence(verb)}...`, () =>
          api.act(`${pathOf(path, id)}/${verb}`, body),
        );

      if (choice === undefined || before === undefined) {
        await act();
      } else {
        const chosen = (flags as Record<string, unknown>)[choice.flag];

        if (typeof chosen === "string") {
          await act({ [choice.key]: chosen });
        } else {
          try {
            await act();
          } catch (error) {
            const answer = await this.decide(ui, choice, before, error);

            await act({ [choice.key]: answer });
          }
        }
      }

      const after = await this.read(
        ui,
        api,
        resource,
        pathOf(path, id),
        "ignores",
      );

      this.respond(after);

      ui.success(
        `${sentence(resource.noun)} \`${resource.name(after)}\` ${done}.`,
      );
    }

    /** Asks for the choice the API refused to go on without. Any other error is thrown again. */
    async decide(
      ui: Ui,
      { key, flag, label, options }: ActionChoice,
      record: FlatRecord,
      error: unknown,
    ): Promise<string> {
      if (!(error instanceof ApiError) || error.fields?.[key] === undefined) {
        throw error;
      }

      const message = error.fields[key].join(" ");

      if (!this.isInteractive) {
        const flags = Object.keys(options).map(
          (value) => `\`--${flag}=${value}\``,
        );

        throw new EufaturoError(`${message} Use ${flags.join(" or ")}.`, {
          code: "validation_failed",
          exitCode: EXIT_CODES.validation,
          fields: error.fields,
        });
      }

      ui.warning(message);

      const { undecidedPrompt } = await import(
        "../../core/undecided-prompt.js"
      );

      return ui.ask(
        undecidedPrompt({
          label,
          options: Object.entries(options).map(([value, labelFor]) => ({
            value,
            label: labelFor(record),
          })),
        }),
      );
    }
  };
}
