import { chmodSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Writes JSON only its owner can read, in one step, so a crash never leaves half a file. */
export function writePrivateFile(path: string, value: unknown): void {
  const directory = dirname(path);
  const temporary = `${path}.${process.pid}.tmp`;

  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, {
    mode: 0o600,
  });
  renameSync(temporary, path);
}
