import crypto from "node:crypto";

const REQUEST_TIMEOUT_MS = 10_000;

export class StorageUnavailableError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "StorageUnavailableError";
    this.statusCode = 503;
    this.code = "storage_unavailable";
  }
}

function normalizeBaseUrl(value) {
  return String(value || "").replace(/\/+$/, "");
}

async function request(url, key, { method = "GET", headers = {}, body } = {}) {
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new StorageUnavailableError("Could not reach Supabase.", { cause: error });
  }

  if (!response.ok) {
    let detail = "";
    try {
      detail = await response.text();
    } catch {
      // The status alone is enough.
    }
    const suffix = detail ? `: ${detail.slice(0, 180)}` : "";
    throw new StorageUnavailableError(`Supabase responded with ${response.status}${suffix}`);
  }

  return response;
}

function nextUpdatedAt(previous) {
  const previousMs = Date.parse(previous || "");
  const now = Date.now();
  const ms = Number.isFinite(previousMs) && now <= previousMs ? previousMs + 1 : now;
  // A microsecond suffix keeps the new stamp distinct even on a coarse clock.
  const micros = String(crypto.randomInt(0, 1000)).padStart(3, "0");
  return new Date(ms).toISOString().replace(/Z$/, `${micros}Z`);
}

/*
 * The whole party is one JSONB document. `updated_at` is the revision token:
 * a commit only succeeds if the row still has the timestamp we loaded. On a
 * conflict the caller reloads and retries the request, so concurrent serverless
 * invocations cannot overwrite each other's draws.
 */
export function createSupabaseStore({ url, key, partyId = "default" }) {
  const base = normalizeBaseUrl(url);
  const stateTable = `${base}/rest/v1/party_state`;
  const backupTable = `${base}/rest/v1/party_backups`;
  const encodedId = encodeURIComponent(partyId);

  return {
    async load() {
      const response = await request(
        `${stateTable}?id=eq.${encodedId}&select=state,updated_at`,
        key
      );
      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length === 0) return null;
      return {
        state: rows[0]?.state ?? null,
        updatedAt: rows[0]?.updated_at ?? null,
      };
    },

    async createIfMissing(state) {
      await request(`${stateTable}?on_conflict=id`, key, {
        method: "POST",
        headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify([{ id: partyId, state }]),
      });
    },

    async commit(state, expectedUpdatedAt) {
      if (!expectedUpdatedAt) {
        await this.createIfMissing(state);
        return true;
      }

      const updatedAt = nextUpdatedAt(expectedUpdatedAt);
      const filter = `id=eq.${encodedId}&updated_at=eq.${encodeURIComponent(expectedUpdatedAt)}`;
      const response = await request(`${stateTable}?${filter}`, key, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ state, updated_at: updatedAt }),
      });
      const rows = await response.json();
      return Array.isArray(rows) && rows.length > 0;
    },

    async backup(state, reason) {
      await request(backupTable, key, {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify([{ party_id: partyId, state, reason }]),
      });
    },
  };
}