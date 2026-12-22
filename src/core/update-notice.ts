import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isNewer, isVersion, type Release } from "./updates.js";

const DAY = 24 * 60 * 60 * 1000;

/** Runs on its own after the command has ended, so nobody waits for npm. */
const CHECK = `
const { writeFileSync } = await import("node:fs");
const [url, file] = process.argv.slice(1);
const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
if (response.ok) {
  const { version } = await response.json();
  if (typeof version === "string") writeFileSync(file, version);
}`;

/**
 * The newer version to mention, at most once a day. It is the one found by an earlier command's
 * check, and this may start the next check.
 */
export function updateNotice(
  cacheDir: string,
  { url, current }: Release,
): string | null {
  const latestFile = join(cacheDir, "latest-version");
  const checkedFile = join(cacheDir, "update-checked");
  const mentionedFile = join(cacheDir, "update-mentioned");

  try {
    mkdirSync(cacheDir, { recursive: true });

    if (isOld(checkedFile)) {
      // Before the check, so one that fails waits a day as well.
      writeFileSync(checkedFile, "");
      check(url, latestFile);
    }

    const latest = readFileSync(latestFile, { encoding: "utf8", flag: "a+" });

    if (
      !isVersion(latest) ||
      !isNewer(latest, current) ||
      !isOld(mentionedFile)
    ) {
      return null;
    }

    writeFileSync(mentionedFile, "");

    return latest;
  } catch {
    // A reminder is never a reason for a command to fail.
    return null;
  }
}

function isOld(file: string): boolean {
  const at = statSync(file, { throwIfNoEntry: false })?.mtimeMs;

  return at === undefined || Date.now() - at > DAY;
}

function check(url: string, file: string): void {
  const child = spawn(
    process.execPath,
    ["--input-type=module", "--eval", CHECK, url, file],
    { detached: true, stdio: "ignore", windowsHide: true },
  );

  child.on("error", () => {});
  child.unref();
}
