import type { Ui } from "@laravel/baton/headless";
import { Args } from "@oclif/core";
import type { RecordsApi } from "../api/records.js";
import { products } from "../resources/products.js";
import { EufaturoError } from "./errors.js";
import { sameName, valuesOf } from "./options.js";
import { type FlatRecord, recordsIn, textOf } from "./records.js";
import { sentence } from "./resource.js";
import { pathOf, ResourceCommand } from "./resource-command.js";
import { onlyOne, productArg } from "./variant-command.js";

export const optionArgs = {
  ...productArg,
  option: Args.string({ description: "The option, by ID or name" }),
};

export const valueArgs = {
  ...optionArgs,
  value: Args.string({ description: "The value, by ID or as it reads" }),
};

type Choice = { id: string; text: string };

/** For a product's options, such as its sizes, which are read from the product itself. */
export abstract class OptionCommand extends ResourceCommand {
  protected async product(
    ui: Ui,
    api: RecordsApi,
    wanted: string | undefined,
  ): Promise<FlatRecord> {
    const id =
      wanted === undefined
        ? (await this.pick(ui, api, products, products.path)).id
        : await this.idOf(ui, api, products, products.path, wanted);

    return ui.spin("Fetching product...", () =>
      api.get(pathOf(products.path, id), { include: "options" }),
    );
  }

  protected async option(
    ui: Ui,
    product: FlatRecord,
    wanted: string | undefined,
  ): Promise<{ name: string; path: string; option: FlatRecord }> {
    const options = recordsIn(product, "options");
    const { id, text } = await this.choose(
      ui,
      options.map(({ id, name }) => ({ id, text: textOf(name) })),
      "option",
      `\`${textOf(product.name)}\``,
      wanted,
    );

    return {
      name: text,
      path: pathOf(`${pathOf(products.path, product.id)}/options`, id),
      option: options.find((option) => option.id === id) as FlatRecord,
    };
  }

  protected async value(
    ui: Ui,
    option: FlatRecord,
    wanted: string | undefined,
  ): Promise<Choice> {
    return this.choose(
      ui,
      valuesOf(option).map(({ id, value }) => ({ id, text: value })),
      "value",
      `\`${textOf(option.name)}\``,
      wanted,
    );
  }

  private async choose(
    ui: Ui,
    choices: readonly Choice[],
    noun: string,
    owner: string,
    wanted: string | undefined,
  ): Promise<Choice> {
    if (wanted !== undefined) {
      return onlyOne(
        choices.filter(
          ({ id, text }) => id === wanted || sameName(text, wanted),
        ),
        `${noun} of ${owner}`,
        wanted,
      );
    }

    if (choices.length === 0) {
      throw new EufaturoError(`${owner} has no ${noun}s.`, {
        code: "resource_not_found",
      });
    }

    if (!this.isInteractive) {
      throw new EufaturoError(`Say which ${noun}, by ID or name.`, {
        code: "invalid_input",
        exitCode: 2,
      });
    }

    const id = await ui.select({
      label: sentence(noun),
      options: choices.map(({ id, text }) => ({ value: id, label: text })),
    });

    return choices.find((choice) => choice.id === id) as Choice;
  }
}
