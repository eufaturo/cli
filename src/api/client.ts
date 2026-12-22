import createClient, { type Client } from "openapi-fetch";
import { apiUrl } from "../core/settings.js";
import { ApiError } from "./errors.js";
import { jsonFrom, request } from "./http.js";
import type { paths } from "./schema.js";

export type ApiClient = Client<paths>;

export function createApiClient(apiKey: string): ApiClient {
  const client = createClient<paths>({
    baseUrl: apiUrl(),
    fetch: request,
    headers: {
      Accept: "application/vnd.api+json",
      Authorization: `Bearer ${apiKey}`,
    },
  });

  client.use({
    async onResponse({ response }) {
      const body = await jsonFrom(response.clone());

      if (!response.ok) {
        throw new ApiError(response.status, body);
      }
    },
  });

  return client;
}
