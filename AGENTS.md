# Building a CLI with Baton

This CLI is built on Baton (`@laravel/baton`), a framework for command line applications that people, CI jobs and AI agents can all use from one code path. These are the rules for working on it. Each carries its reason, because most of them exist to stop a mistake that looks harmless.

## You can't see the human side, so test it

You are an agent, so Baton treats you as one: `pnpm dev <command>` answers you in JSON and never draws the timeline. That output is right, but it is only half the command.

- **Check both halves with `@laravel/baton/testing`.** `runCommand` returns what a script gets: `exitCode`, `json`, `error`. `renderCommand` answers the prompts from a script and returns the timeline as text, exactly as a person would see it. Read that text before calling a change to human output done.
- **Answer prompts by their label.** ``renderCommand(Deploy, [], { answers: { Environment: 'production', 'Deploy `shop`?': true } })``. A prompt asked twice, such as a name asked again after a rejection, takes `inOrder(first, second)`.
- **A missing answer fails the run** with `No answer for "…"`, naming the label. `unasked` lists answers nothing asked for, which usually means a typo in a label.
- **Scripted answers skip the prompt's own validation.** Test a refused value through a flag and `runCommand` instead.
- **Run `pnpm verify` before finishing.** It lints, checks types, builds and runs the tests. `test/auth.test.ts` shows the shape of a test.

## Entry points

Import from the entry that holds what you need.

| Entry                       | Holds                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `@laravel/baton/oclif`      | `BaseCommand`, `BaseHelp`, `Completions`, `commandNotFound`, `listFlags`, `booleanFlag`, `cli`, `Columns`          |
| `@laravel/baton/core`       | `CliError`, `CommandExit`, `EXIT_CODES`, `createForm`, `listing`, `allOf`, `feedFor`, `Page`, masking, `wantsJson` |
| `@laravel/baton/callout`    | `heading`, `bullets`, `steps`, `pairs`, `link`                                                                     |
| `@laravel/baton/markdown`   | `markdown`, `markdownDocument`: a markdown document as lines, with where its links and headings landed             |
| `@laravel/baton/utils`      | `truncate`, `relativeTime`, `printable`, sparklines                                                                |
| `@laravel/baton/highlight`  | `registerLanguage`                                                                                                 |
| `@laravel/baton/headless`   | `headlessUi`, the `Ui` type                                                                                        |
| `@laravel/baton/testing`    | `runCommand`, `renderCommand`, `inOrder`, `renderView`, `KEY`                                                      |
| `@laravel/baton`            | every prompt and block                                                                                             |
| `@laravel/baton/components` | pieces for views of your own, and every prompt as a value                                                          |

- **Reach the UI through `this.open()`, not a static import of `@laravel/baton`.** `open` loads the timeline only when someone is watching, so a JSON run never pays for it. `import type` is fine; types are erased.

## A command

```ts
import { BaseCommand, cli } from "@laravel/baton/oclif";
import { Args } from "@oclif/core";

export default class CacheGet extends BaseCommand {
  static override description = "Show a cache";

  static override examples = cli(
    "cache:get sessions",
    "cache:get sessions --json",
  );

  static override args = { name: Args.string({ required: true }) };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(CacheGet);
    const ui = this.open("Cache Details", flags);

    const cache = await ui.spin("Fetching cache...", () =>
      fetchCache(args.name),
    );

    this.respond(cache);

    ui.details([
      { label: "Name", value: cache.name, suffix: cache.id },
      { label: "Region", value: cache.region },
    ]);
  }
}
```

Then add it to `COMMANDS` in `src/index.ts`. The key there is the command's id.

- **`this.parse(ThisClass)` at the call site**, so the flags keep their types.
- **`this.open(title, flags)` first.** It records `--fields`, `--show-sensitive` and `--force` for everything after it, and draws the title before anything can ask a question.
- **`this.respond(data)` is the command's answer on a JSON run.** It writes the JSON and ends the run. For a person it does nothing, so the human output goes after it. Anything a JSON run needs must happen before it. It ends the run by throwing `CommandExit`: never put it inside a `try` whose `catch` doesn't rethrow that.
- **To fail, throw a `CliError`** with a `code` a script can branch on. Write the message for a person, backticks and all; the JSON copy drops them. Never call `process.exit` yourself.

  ```ts
  throw new CliError(`No cache named \`${name}\`.`, { code: 'not_found' })
  ```

- **Anything that costs a request says so** with `ui.spin('Fetching caches...', …)`.
- **JSON is masked by key by default** (`password`, `token`, `api_key`, …). When the keys don't say what is secret, set `static jsonModel`, a `{ mask(value, reveal) }` that replaces the default. `--show-sensitive` passes `reveal`.
- **Examples go through `cli(...)`**, which puts the binary in front of each line.
- **Never write with `console.log`.** Output that doesn't go through `ui`, `respond` or a thrown error is invisible to the tests, and breaks `--json`.

## Every command works headlessly

CI jobs and agents run with nobody to answer. Baton detects them and answers in JSON, and the command has to finish without a question.

- **Resolve every input with a form**, so a flag answers it, a person is asked, or a fallback stands in:

  ```ts
  const form = this.form(ui, { flags, args })

  const cache = await form.submit(async () => {
    const name = await form.field('name', {
      prompt: (current) => ui.text({ label: 'Name', defaultValue: current ?? '', required: true }),
      fallback: () => 'sessions',
    })

    return createCache({ name })
  })
  ```

- **The key is the API's field name** (`root_directory`), and the flag defaults to it with dashes (`--root-directory`).
- **A field keyed after a flag or argument takes its type.** Pass the parsed `flags` and `args` to `this.form`, not a `Record<string, unknown>`, or the types are lost. A field with no input of its own, or whose prompt answers with another type, names it: `form.field<number | null>('port', …)`.
- **When the API rejects a value, throw `new CliError(message, { rejected: true, fields: { name: ['is taken.'] } })`.** The form asks again for exactly those fields. Headlessly, it writes one JSON error, with the values sent, and exits with code 5.
- **Everything inside `submit` runs again after a rejection.** Keep the one request that can be rejected last, and make anything before it safe to repeat.
- **Mark a secret field `sensitive: true`**, in `field` or `declare`, so a headless error reports `*****` instead of the value. A key like `token`, `password` or `api_key` is sensitive already; one like `key` is not.
- **A destructive command confirms, and headlessly requires `--force`.** Use `this.destroy(ui, { confirm, spinner, json, done }, work)`.

## Views of your own

When Baton has no block or prompt for what you need, build one from `@laravel/baton/components`. Everything on the timeline is a function that returns lines of text, so there is nothing to mount and nothing to mock.

- **A block is a function returning `Lines`**, written with `ui.block(lines)`. `ui.writeAbove(lines)` adds to the last block instead, with no rail line between, for output that arrives in pieces. Compose it from `gutter`, `titledBox`, `codeSpans`, `prose`, `rule` and the width helpers (`boxWidth`, `contentColumns`).
- **Build every visible string with `paint`.** It strips the control sequences a hostile string could use to rewrite the user's terminal or clipboard. Wrap text the CLI built itself, escapes and all, in `raw()` first.
- **A live view is a `View`**: `{ state, render(state, columns), keypress?, start? }`, shown with `ui.show(view)`. `keypress(state, input, key, done)` returns the next state and calls `done(answer)` to finish. `start({ update, done, fail })` runs once for timers and work, and returns its cleanup.
- **A question is a `Prompt`**: a view with a `label`, asked with `ui.ask(prompt)`. Give it `answer` for the box it collapses into, `canceled` for what Ctrl-C leaves, and `headless` for what a JSON run answers. Draw its box with `promptFrame`.
- **Adjust a built-in prompt instead of writing one** when it is close: `ui.ask({ ...selectPrompt(options), answer: () => null })`.
- **Test a view with `renderView`** from `@laravel/baton/testing`: `press(KEY.down, KEY.enter)`, then read `frame()` and `result()`.
- **A view without `keypress` runs headlessly as written**; its `start` still runs to the end. A view with one is refused on a JSON run, so check `isInteractive` or use a form field with a fallback.

## Lists

A list command is `this.browse(ui, fetchPage, { label, fetching, empty, id, columns, opens })`. Spread `listFlags` into its flags for `--limit`.

- **A fetcher returns one `Page`** (`{ items, last, total }`) for the page it is given. Baton decides how far to go.
- **`Columns` describe every cell, the id first:** `{ headers: ['ID', 'Name'], row: (cache) => [cache.id, cache.name] }`. A pick collapses into the second cell.
- **`ui.dataTable({ items, columns })` returns the chosen item,** not its row.

## Copy

Human output is a timeline: one block after another down a rail. It reads well because every command follows the same rules.

- **The title is the command spelled out, in Title Case:** `Create Cache`, `Cache Details`, `Caches`.
- **A command's last line is ``Noun `name` verbed.``**: ``Cache `sessions` created.`` No "successfully"; the checkmark says it.
- **A confirmation names the resource the way the success line will:** ``Delete cache `sessions`?``
- **Backticks mark anything a person might type back:** names, paths, commands, flags.
- **Errors say "Could not…"**, never "Failed to…". Every message ends with a full stop.
- **A yes-or-no question is a verb phrase:** `Enable auto upgrade?`, not `Auto upgrade?`.
- **One line is `ui.info`, `ui.success`, `ui.warning` or `ui.error`.** More than a line is a `ui.callout`.

## Before you finish

- `pnpm verify` passes.
- The tests check the command's JSON with `runCommand`, and its timeline with `renderCommand`.
- The command works with `--json` and with no terminal: nothing waits for an answer.

## This repository

- Commands extend `EufaturoCommand` (`src/core/command.ts`), not `BaseCommand`. `this.connect(ui, flags.company)` gives the typed API client for the chosen company.
- Records are described in `src/resources`, and `src/commands/resource` makes their list, get, create, update, delete and restore commands from that. Add a field or a resource there, not a command file. `test/resources.test.ts` checks them against the generated API types.
- `src/core/updates.ts` only looks at npm once `private` is gone from `package.json`: until the name is ours there, anyone could publish under it.
- Publishing a GitHub release publishes to npm (`.github/workflows/publish.yml`). Its tag must be `v` and the version in `package.json`, so change the version first.
- `docs/sign-in.md` is the contract with the app for browser sign-in. Change it together with `src/api/sign-in.ts`.
- `src/api/schema.ts` is generated from the published API spec: run `pnpm api:generate`, never edit it. The spec itself is not committed: it is kept in `.cache`, and `pnpm verify` pulls it again once a day.
- Tests run against a local HTTP server (`test/helpers/api.ts`) with a home folder of their own.
- Never print an API key.
- No em-dashes in copy, commits or pull requests.
