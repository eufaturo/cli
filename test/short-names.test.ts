import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { BaseCommand } from "@laravel/baton/oclif";
import { renderCommand } from "@laravel/baton/testing";
import { commandsFor } from "../src/core/short-names.js";
import { COMMAND_NOT_FOUND, COMMANDS } from "../src/index.js";

const ran: unknown[] = [];

/** What oclif does with a name that is no command, with the one it runs in the end written down. */
class Typed extends BaseCommand {
  static override strict = false;

  async run(): Promise<void> {
    const [id = "", ...argv] = this.argv;
    const config = Object.create(this.config, {
      commands: {
        value: Object.keys(COMMANDS).map((id) => ({
          id,
          aliases: [],
          hidden: false,
        })),
      },
      commandIDs: { value: Object.keys(COMMANDS) },
      runCommand: {
        value: async (...command: unknown[]) => {
          ran.push(command);
        },
      },
    });

    await COMMAND_NOT_FOUND.call(
      {
        config,
        debug: () => {},
        error: this.error,
        exit: this.exit,
        log: this.log,
        warn: this.warn,
      } as unknown as ThisParameterType<typeof COMMAND_NOT_FOUND>,
      { id, argv, config, context: undefined as never },
    );
  }
}

test("a short name means the commands it is the start of", () => {
  const ids = Object.keys(COMMANDS);

  for (const [typed, meant] of [
    ["self-u", ["self-update"]],
    ["d:fin", ["document:finalize"]],
    ["D:FIN", ["document:finalize"]],
    ["doc:cr", ["document:create", "document:credit-note"]],
    // A word written in full is that word, and not the start of a longer one.
    ["product:l", ["product:list"]],
    ["product-v:l", ["product-variant:list"]],
    ["document", []],
    ["doc:", []],
    [":list", []],
    ["nothing:list", []],
  ] as const) {
    assert.deepEqual(commandsFor(typed, ids), meant, typed);
  }
});

test("a person runs a command by a short name, with what follows it", async () => {
  ran.length = 0;

  const one = await renderCommand(Typed, ["d:fin", "2026/3", "--force"]);

  assert.equal(one.exitCode, 0, one.output + one.stderr);
  assert.deepEqual(ran, [["document:finalize", ["2026/3", "--force"]]]);
});

test("a name that could be several commands runs none, and lists them", async () => {
  ran.length = 0;

  const { exitCode, output, stderr } = await renderCommand(Typed, ["doc:cr"]);

  assert.notEqual(exitCode, 0);
  assert.match(output + stderr, /`doc:cr` could be more than one command\./);
  assert.match(output, /document:create/);
  assert.match(output, /document:credit-note/);
  assert.deepEqual(ran, []);
});

test("a script has to spell the command out", () => {
  const run = spawnSync(
    process.execPath,
    ["--import", "tsx", "bin/dev.ts", "self-u"],
    { encoding: "utf8", timeout: 30_000 },
  );

  assert.notEqual(run.status, 0);
  assert.match(run.stdout + run.stderr, /command_not_found/);
});
