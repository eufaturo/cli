import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { renderCommand, runCommand } from "@laravel/baton/testing";
import SkillsInstall from "../src/commands/skills/install.js";
import { sealed } from "../src/core/agent-skills.js";
import { COMMANDS } from "../src/index.js";

const skill = readFileSync(
  new URL("../skills/eufaturo-cli/SKILL.md", import.meta.url),
  "utf8",
);

function home(t: TestContext): string {
  const folder = mkdtempSync(join(tmpdir(), "eufaturo-skills-"));
  const before = process.env.HOME;

  process.env.HOME = folder;
  t.after(() => {
    process.env.HOME = before;
    rmSync(folder, { recursive: true, force: true });
  });

  return folder;
}

test("installs for the agents it finds, and keeps a changed skill", async (t) => {
  const folder = home(t);
  const file = join(folder, ".claude/skills/eufaturo-cli/SKILL.md");
  const status = async (...flags: string[]) =>
    ((await runCommand(SkillsInstall, flags)).json as { status: string }[])[0]
      ?.status;

  mkdirSync(join(folder, ".claude"));

  assert.equal(await status(), "installed");
  assert.equal(readFileSync(file, "utf8"), sealed(skill));
  assert.equal(await status(), "current");

  writeFileSync(file, sealed("What an earlier version said.\n"));
  assert.equal(await status(), "updated");
  assert.equal(readFileSync(file, "utf8"), sealed(skill));

  const changed = sealed(skill).replace("# Eufaturo CLI", "# Ours");

  for (const mine of [changed, `${sealed(skill)}Ours.\n`, "Ours."]) {
    writeFileSync(file, mine);
    assert.equal(await status(), "kept");
    assert.equal(readFileSync(file, "utf8"), mine);
  }

  assert.equal(await status("--force"), "updated");

  // Only agents that have the skill, not every one on the computer.
  mkdirSync(join(folder, ".cursor"));
  writeFileSync(file, sealed("What an earlier version said.\n"));

  const { json } = await runCommand(SkillsInstall, ["--update"]);

  assert.deepEqual(
    (json as { agent: string; status: string }[]).map(({ agent, status }) => [
      agent,
      status,
    ]),
    [["claude", "updated"]],
  );
  assert.equal(readFileSync(file, "utf8"), sealed(skill));
});

test("asks which agents, and says when there are none to find", async (t) => {
  home(t);

  const none = await runCommand(SkillsInstall);

  assert.equal(none.error?.code, "invalid_input");

  const shown = await renderCommand(SkillsInstall, [], {
    answers: { Agents: ["cursor"] },
  });

  assert.match(shown.output, /Skill for Cursor installed/);
});

test("the skill only names commands and flags that exist", () => {
  const global = ["force", "json", "fields"];

  for (const [, id = "", rest = ""] of skill.matchAll(
    /eufaturo ([a-z-]+:[a-z-]+)((?:\\\n|[^\n`])*)/g,
  )) {
    const command = COMMANDS[id];

    assert.ok(command, `\`${id}\` is not a command.`);

    for (const [, flag = ""] of rest.matchAll(/ --([a-z-]+)/g)) {
      assert.ok(
        global.includes(flag) || flag in (command.flags ?? {}),
        `${id} has no --${flag}.`,
      );
    }
  }

  for (const [, id = ""] of skill.matchAll(/^- `([a-z-]+:[a-z-]+)`/gm)) {
    assert.ok(COMMANDS[id], `\`${id}\` is not a command.`);
  }
});
