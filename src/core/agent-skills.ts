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

export type Installed = {
  agent: Agent;
  path: string;
  /** `kept` is a file that says something else, which only `--force` replaces. */
  status: "installed" | "current" | "kept";
};

export function installSkill(
  agent: Agent,
  { project, force }: { project: boolean; force: boolean },
): Installed {
  const path = join(
    baseOf(project),
    AGENTS[agent].folder,
    "skills",
    SKILL,
    "SKILL.md",
  );
  const skill = readFileSync(SOURCE, "utf8");

  if (existsSync(path)) {
    if (readFileSync(path, "utf8") === skill) {
      return { agent, path, status: "current" };
    }

    if (!force) {
      return { agent, path, status: "kept" };
    }
  }

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, skill);

  return { agent, path, status: "installed" };
}
