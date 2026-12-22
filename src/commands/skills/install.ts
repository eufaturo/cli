import { BaseCommand, cli } from "@laravel/baton/oclif";
import { Flags } from "@oclif/core";
import {
  AGENT_NAMES,
  AGENTS,
  type Agent,
  agentsWithSkill,
  detectAgents,
  installSkill,
} from "../../core/agent-skills.js";
import { EufaturoError } from "../../core/errors.js";

export default class SkillsInstall extends BaseCommand {
  static override description =
    "Teach your coding agents to use the Eufaturo CLI";

  static override examples = cli(
    "skills:install",
    "skills:install --agent=claude --project",
  );

  static override flags = {
    agent: Flags.option({
      description:
        "The agent to install for. Repeatable. Default: those found on this computer",
      options: AGENT_NAMES,
      multiple: true,
    })(),
    project: Flags.boolean({
      description: "Install in this folder, not for every project",
    }),
    update: Flags.boolean({
      description: "Only update the skills already installed",
      exclusive: ["agent"],
    }),
    force: Flags.boolean({ description: "Replace a skill that was changed" }),
  };

  async run(): Promise<void> {
    const { flags } = await this.parse(SkillsInstall);
    const ui = this.open("Install Agent Skills", flags);
    const found = flags.update
      ? agentsWithSkill(flags.project)
      : detectAgents(flags.project);
    let agents = flags.agent ?? found;

    if (flags.agent === undefined && !flags.update && this.isInteractive) {
      agents = (await ui.multiselect({
        label: "Agents",
        options: AGENT_NAMES.map((agent) => ({
          value: agent,
          label: AGENTS[agent].label,
        })),
        defaultValues: found,
        required: true,
      })) as Agent[];
    }

    if (agents.length === 0 && !flags.update) {
      throw new EufaturoError(
        "No coding agents found. Say which with `--agent`.",
        { code: "invalid_input", exitCode: 2 },
      );
    }

    const skills = agents.map((agent) =>
      installSkill(agent, { project: flags.project, force: flags.force }),
    );

    this.respond(skills);

    if (skills.length === 0) {
      ui.info("No agent skills are installed.");
    }

    for (const { agent, path, status } of skills) {
      const { label } = AGENTS[agent];

      if (status === "installed") {
        ui.success(`Skill for ${label} installed to \`${path}\`.`);
      } else if (status === "updated") {
        ui.success(`Skill for ${label} updated in \`${path}\`.`);
      } else if (status === "current") {
        ui.info(`The skill for ${label} is already up to date.`);
      } else {
        ui.warning(
          `\`${path}\` was changed, so it was kept. Pass \`--force\` to replace it.`,
        );
      }
    }
  }
}
