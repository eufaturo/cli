import open from "open";

export async function openInBrowser(url: string): Promise<void> {
  try {
    const child = await open(url);

    child.on("error", () => undefined);
  } catch {
    return;
  }
}
