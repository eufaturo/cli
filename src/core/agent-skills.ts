import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** Every agent that reads a folder of skills, and the folder it keeps its things in. */
export const AGENTS = {
  claude: { label: "Claude Code", folder: ".claude" },
  cursor: { label: "Cursor", folder: ".cursor" },
  junie: { label: "Junie", folder: ".junie" },
  github: { label: "GitHub Copilot", folder: ".github" },
  agents: { label: "Any other agent", folder: ".agents" },
} as const;

export type Agent = keyof typeof AGENTS;

export const AGENT_NAMES = Object.keys(AGENTS) as Agent[];

const SKILL = "eufaturo-cli";

/** The skill comes with the CLI, so it always describes the version that is installed. */
const SOURCE = new URL(`../../skills/${SKILL}/SKILL.md`, import.meta.url);

const baseOf = (project: boolean): string =>
  project ? process.cwd() : homedir();

export const detectAgents = (project: boolean): Agent[] =>
  AGENT_NAMES.filter((agent) =>
    existsSync(join(baseOf(project), AGENTS[agent].folder)),
  );

const pathFor = (agent: Agent, project: boolean): string =>
  join(baseOf(project), AGENTS[agent].folder, "skills", SKILL, "SKILL.md");

export const agentsWithSkill = (project: boolean): Agent[] =>
  AGENT_NAMES.filter((agent) => existsSync(pathFor(agent, project)));

export type Installed = {
  agent: Agent;
  path: string;
  /** `kept` is a file somebody changed, which only `--force` replaces. */
  status: "installed" | "updated" | "current" | "kept";
};

const SEAL =
  /\n<!-- Installed by `eufaturo skills:install`: ([0-9a-f]{64}) -->\n$/;

const digest = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

/** Ends the skill with its own checksum, which tells a copy nobody changed from one somebody did. */
export const sealed = (skill: string): string =>
  `${skill}\n<!-- Installed by \`eufaturo skills:install\`: ${digest(skill)} -->\n`;

function isUntouched(contents: string): boolean {
  const seal = SEAL.exec(contents);

  return seal !== null && digest(contents.slice(0, seal.index)) === seal[1];
}

export function installSkill(
  agent: Agent,
  { project, force }: { project: boolean; force: boolean },
): Installed {
  const path = pathFor(agent, project);
  const skill = sealed(readFileSync(SOURCE, "utf8"));
  const exists = existsSync(path);

  if (exists) {
    const contents = readFileSync(path, "utf8");

    if (contents === skill) {
      return { agent, path, status: "current" };
    }

    if (!force && !isUntouched(contents)) {
      return { agent, path, status: "kept" };
    }
  }

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, skill);

  return { agent, path, status: exists ? "updated" : "installed" };
}
