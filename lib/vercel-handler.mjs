import {
  beginRequest,
  getRequestState,
  handleApi,
} from "./app.mjs";
import { createDefaultState, normalizeLoadedState } from "./store.mjs";
import {
  createSupabaseStore,
  StorageUnavailableError,
} from "./store-supabase.mjs";

const SUPABASE_URL = String(process.env.SUPABASE_URL || "").trim();
const SUPABASE_SERVICE_ROLE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const PARTY_ID = String(process.env.PARTY_ID || "default").trim() || "default";

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
}

const store = createSupabaseStore({
  url: SUPABASE_URL,
  key: SUPABASE_SERVICE_ROLE_KEY,
  partyId: PARTY_ID,
});

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

class ConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConflictError";
  }
}

class ResponseCapture {
  constructor() {
    this.statusCode = 200;
    this.headers = new Map();
    this.chunks = [];
    this.headersSent = false;
    this.finished = false;
  }

  setHeader(name, value) {
    this.headers.set(String(name).toLowerCase(), { name: String(name), value });
  }

  getHeader(name) {
    return this.headers.get(String(name).toLowerCase())?.value;
  }

  hasHeader(name) {
    return this.headers.has(String(name).toLowerCase());
  }

  removeHeader(name) {
    this.headers.delete(String(name).toLowerCase());
  }

  writeHead(statusCode, statusMessage, headers) {
    this.statusCode = statusCode;
    this.headersSent = true;
    let source = headers;
    if (typeof statusMessage === "string") {
      this.statusMessage = statusMessage;
    } else {
      source = statusMessage;
    }
    if (source && typeof source === "object") {
      for (const [name, value] of Object.entries(source)) this.setHeader(name, value);
    }
    return this;
  }

  write(chunk) {
    if (chunk !== undefined && chunk !== null) {
      this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }
    return true;
  }

  end(chunk) {
    if (chunk !== undefined && chunk !== null) this.write(chunk);
    this.finished = true;
    return this;
  }
}

function flush(capture, res) {
  res.statusCode = capture.statusCode;
  for (const { name, value } of capture.headers.values()) {
    try {
      res.setHeader(name, value);
    } catch {
      // Ignore a malformed header rather than dropping the whole response.
    }
  }
  res.end(Buffer.concat(capture.chunks));
}

async function bufferBody(req) {
  if (!MUTATING_METHODS.has(req.method)) return;
  if (req.body !== undefined) return;

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      throw Object.assign(new Error("Request body is too large."), { statusCode: 413 });
    }
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) {
    req.body = {};
    return;
  }
  try {
    req.body = JSON.parse(raw);
  } catch {
    throw Object.assign(new Error("Could not read the request."), { statusCode: 400 });
  }
}

async function processRequest(req, res) {
  let url;
  try {
    url = new URL(req.url || "/", `https://${req.headers.host || "localhost"}`);
  } catch {
    url = new URL("http://localhost/");
  }

  // The vercel.json rewrite sends /api/:path+ to /api and Vercel appends the
  // captured path as ?path=... . Rebuild the original URL, preserving query
  // parameters such as ?format=csv.
  const rewrittenPath = req.query?.path;
  if (rewrittenPath !== undefined) {
    const path = (Array.isArray(rewrittenPath) ? rewrittenPath.join("/") : String(rewrittenPath))
      .replace(/^\/+/, "");
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(req.query || {})) {
      if (key === "path") continue;
      if (Array.isArray(value)) {
        for (const item of value) params.append(key, item);
      } else if (value !== undefined && value !== null) {
        params.append(key, String(value));
      }
    }
    const query = params.toString();
    url = new URL(
      `/api/${path}${query ? `?${query}` : ""}`,
      `https://${req.headers.host || "localhost"}`
    );
  }

  if (!url.pathname.startsWith("/api/")) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "not_found", message: "Not found" }));
    return;
  }

  try {
    await bufferBody(req);
  } catch (error) {
    res.statusCode = error.statusCode || 400;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "bad_request", message: error.message }));
    return;
  }

  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      let loaded = await store.load();
      if (!loaded) {
        await store.createIfMissing(createDefaultState());
        loaded = await store.load();
      }
      if (!loaded) {
        throw new StorageUnavailableError("The party state is missing from Supabase.");
      }

      beginRequest(normalizeLoadedState(loaded.state));
      const capture = new ResponseCapture();
      await handleApi(req, capture, url);

      const { state, dirty, backupReason, originalState } = getRequestState();
      if (!dirty) {
        flush(capture, res);
        return;
      }

      if (backupReason) {
        await store.backup(originalState, backupReason);
      }

      const committed = await store.commit(state, loaded.updatedAt);
      if (!committed) {
        lastError = new ConflictError("The party changed while this request was running.");
        continue;
      }

      flush(capture, res);
      return;
    } catch (error) {
      lastError = error;
      if (error instanceof StorageUnavailableError) break;
      break;
    }
  }

  const unavailable = lastError instanceof StorageUnavailableError;
  const conflict = lastError instanceof ConflictError;
  res.statusCode = unavailable ? 503 : conflict ? 409 : 500;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(
    JSON.stringify({
      error: unavailable
        ? "storage_unavailable"
        : conflict
          ? "storage_conflict"
          : "server_error",
      message: unavailable
        ? "The party database is unreachable. Check the connection and try again."
        : conflict
          ? "The party was updated by another request. Try again."
          : "Something went wrong on the server.",
    })
  );
}

let queue = Promise.resolve();

export default function handler(req, res) {
  const run = queue.then(() => processRequest(req, res));
  queue = run.catch(() => {});
  return run;
}