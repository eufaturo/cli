import { type Prompt, selectPrompt } from "@laravel/baton/components";

type SelectOptions = Parameters<typeof selectPrompt>[0];

/** A select that starts on none of its options, so that Enter alone never decides. */
export function undecidedPrompt(
  options: Pick<SelectOptions, "label" | "options">,
): Prompt<ReturnType<typeof selectPrompt>["state"], string> {
  const prompt = selectPrompt(options);

  return { ...prompt, state: { ...prompt.state, highlighted: -1 } };
}
