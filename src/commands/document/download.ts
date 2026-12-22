import { existsSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { cli } from "@laravel/baton/oclif";
import { Args, Flags } from "@oclif/core";
import type { RecordsApi } from "../../api/records.js";
import { companyFlag } from "../../core/command.js";
import { DocumentCommand } from "../../core/document-command.js";
import { EufaturoError } from "../../core/errors.js";
import { type FlatRecord, textOf } from "../../core/records.js";
import { pathOf } from "../../core/resource-command.js";
import { isSafeUrl } from "../../core/settings.js";
import { documents } from "../../resources/documents.js";

const POLL_MS = 1_500;
const DOWNLOAD_TIMEOUT_MS = 60_000;

export default class DocumentDownload extends DocumentCommand {
  static override description = "Download a document's PDF";

  static override examples = cli(
    "document:download",
    "document:download <id> --output=invoice.pdf",
  );

  static override args = {
    document: Args.string({ description: "The document, by ID or number" }),
  };

  static override flags = {
    ...companyFlag,
    output: Flags.string({
      char: "o",
      description: "Where to save it. Default: its own name, in this folder",
    }),
    wait: Flags.integer({
      description: "Seconds to wait for the PDF to be made",
      default: 60,
      min: 0,
    }),
    force: Flags.boolean({ description: "Replace a file already there" }),
  };

  async run(): Promise<void> {
    const { args, flags } = await this.parse(DocumentDownload);
    const ui = this.open("Download Document", flags);
    const api = this.records(ui, flags.company);

    const id =
      args.document === undefined
        ? (await this.pick(ui, api, documents, documents.path)).id
        : await this.idOf(ui, api, documents, documents.path, args.document);

    const file = await ui.spin("Preparing PDF...", () =>
      ready(api, id, flags.wait * 1_000),
    );

    // The name comes from the server, so only its last part may choose where the file goes.
    const path = resolve(
      flags.output ?? (basename(textOf(file.filename)) || `${id}.pdf`),
    );

    if (existsSync(path) && !flags.force) {
      throw new EufaturoError(
        `\`${path}\` already exists. Pass \`--force\` to replace it.`,
        { code: "invalid_input" },
      );
    }

    const pdf = await ui.spin("Downloading PDF...", () =>
      download(textOf(file.url)),
    );

    writeFileSync(path, pdf, { flag: flags.force ? "w" : "wx" });

    this.respond({ id, path, bytes: pdf.byteLength });

    ui.success(`Saved to \`${path}\`.`);
  }
}

async function ready(
  api: RecordsApi,
  id: string,
  wait: number,
): Promise<FlatRecord> {
  const until = Date.now() + wait;

  for (;;) {
    const file = await api.get(`${pathOf(documents.path, id)}/download`);

    if (file.status === "ready") {
      return file;
    }

    if (Date.now() + POLL_MS > until) {
      throw new EufaturoError(
        "The PDF is still being made. Run the command again in a moment.",
        { code: "download_not_ready" },
      );
    }

    await sleep(POLL_MS);
  }
}

/** The address is signed, so it is fetched without the API key. */
async function download(url: string): Promise<Uint8Array> {
  if (!isSafeUrl(url)) {
    throw new EufaturoError(
      "Could not download the PDF: its address is not secure.",
    );
  }

  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });

    if (response.ok) {
      return new Uint8Array(await response.arrayBuffer());
    }
  } catch (error) {
    throw new EufaturoError("Could not download the PDF.", {
      code: "connection_failed",
      cause: error,
    });
  }

  throw new EufaturoError("Could not download the PDF.");
}
