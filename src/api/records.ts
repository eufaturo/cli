import { type Listing, listing, type Page } from "@laravel/baton/core";
import { type FlatRecord, flatten } from "../core/records.js";
import type { ApiClient } from "./client.js";
import { unreadable } from "./http.js";

export type Query = Record<string, string | number | boolean | string[]>;

type Method = "get" | "post" | "patch" | "delete";

type Body = {
  data?: unknown;
  included?: unknown;
  meta?: { page?: { lastPage?: number; total?: number } };
};

type Send = (
  method: Method,
  path: string,
  options: { params: { query: Query }; body?: unknown },
) => Promise<{ data?: Body }>;

const PAGE_SIZE = 100;

/** Records by address, for the commands every kind of record shares. */
export class RecordsApi {
  private readonly send: Send;

  constructor(client: ApiClient) {
    // The typed client wants each address spelled out where it is called; these are built from a
    // resource's definition, which `test/resources.test.ts` checks against the types instead.
    this.send = client.request as unknown as Send;
  }

  async page(
    path: string,
    page: number,
    query: Query = {},
  ): Promise<Page<FlatRecord>> {
    const { data: body } = await this.send("get", path, {
      params: {
        query: { ...query, "page[number]": page, "page[size]": PAGE_SIZE },
      },
    });

    if (!Array.isArray(body?.data)) {
      throw unreadable(200);
    }

    const { data, included, meta } = body;

    return {
      items: data.map((item) => flatten(item, listOf(included))),
      last: page >= (meta?.page?.lastPage ?? 1),
      total: meta?.page?.total ?? null,
    };
  }

  list(path: string, noun: string, query: Query = {}): Listing<FlatRecord> {
    return listing((page) => this.page(path, page, query), { noun });
  }

  async get(path: string, query: Query = {}): Promise<FlatRecord> {
    const { data: body } = await this.send("get", path, { params: { query } });

    return this.record(body);
  }

  /** Rows that are not records, such as a product's stock in each place. */
  async rows(path: string): Promise<Record<string, unknown>[]> {
    const { data: body } = await this.send("get", path, {
      params: { query: {} },
    });

    if (!Array.isArray(body?.data)) {
      throw unreadable(200);
    }

    return body.data;
  }

  async create(path: string, body: unknown): Promise<FlatRecord> {
    return this.write("post", path, body);
  }

  async update(path: string, body: unknown): Promise<FlatRecord> {
    return this.write("patch", path, body);
  }

  /** An action on a record, such as `/finalize`. Answers with whatever the API sent, if anything. */
  async act(path: string, body: unknown = {}): Promise<FlatRecord | undefined> {
    const { data } = await this.send("post", path, {
      params: { query: {} },
      body,
    });

    return data?.data == null ? undefined : this.record(data);
  }

  /** A delete whose answer says what became of the record. */
  async remove(path: string): Promise<FlatRecord> {
    const { data } = await this.send("delete", path, { params: { query: {} } });

    return this.record(data);
  }

  async delete(path: string): Promise<void> {
    await this.send("delete", path, { params: { query: {} } });
  }

  private async write(
    method: Method,
    path: string,
    body: unknown,
  ): Promise<FlatRecord> {
    const { data } = await this.send(method, path, {
      params: { query: {} },
      body,
    });

    return this.record(data);
  }

  private record(body: Body | undefined): FlatRecord {
    const data = body?.data;

    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      throw unreadable(200);
    }

    return flatten(data, listOf(body?.included));
  }
}

const listOf = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value : [];
