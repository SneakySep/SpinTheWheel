import crypto from "node:crypto";

import {
  buildGroupedAssignments,
  nameKey,
  normalizeGroup,
  normalizeName,
  MAX_NAME_LENGTH,
} from "./draw.mjs";
import {
  createDefaultState,
  normalizeLoadedState,
  normalizeWishlist,
} from "./store.mjs";

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET;
const APP_URL = String(process.env.APP_URL || "").trim();

if (!ADMIN_PASSWORD) {
  throw new Error("ADMIN_PASSWORD is required.");
}

if (!SESSION_SECRET) {
  throw new Error("SESSION_SECRET is required.");
}

if (ADMIN_PASSWORD.length < 8) {
  console.warn("Heads up: ADMIN_PASSWORD is shorter than 8 characters.");
}

const ADMIN_SALT = crypto.randomBytes(16);
const ADMIN_HASH = crypto.scryptSync(ADMIN_PASSWORD, ADMIN_SALT, 64);
const GUEST_SESSION_TTL = 8 * 60 * 60 * 1000;
const ADMIN_SESSION_TTL = 2 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const COOKIE_GUEST = "xmas_guest";
const COOKIE_ADMIN = "xmas_admin";
const COOKIE_SECURE =
  process.env.VERCEL_ENV === "production" ||
  process.env.VERCEL_ENV === "preview" ||
  process.env.NODE_ENV === "production";

const appUrl = (APP_URL || "http://localhost:3000").replace(/\/+$/, "");
let currentRequest = null;

function currentAppUrl() {
  if (APP_URL) return appUrl;
  const host =
    currentRequest?.headers?.["x-forwarded-host"] || currentRequest?.headers?.host;
  if (!host) return appUrl;
  const proto =
    currentRequest?.headers?.["x-forwarded-proto"] ||
    (/^(localhost|127\.0\.0\.1|\[::1\])/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}
const lanUrls = [];
const serverStartedAt = new Date().toISOString();

// One request is processed at a time per function instance. The Vercel adapter
// loads the party row, calls beginRequest, runs handleApi, then commits with an
// updated_at compare-and-swap. A conflict reloads and retries the request.
let state = null;
let dirty = false;
let backupReason = null;
let originalState = null;

export function beginRequest(nextState) {
  state = nextState;
  dirty = false;
  backupReason = null;
  originalState = structuredClone(nextState);
}

export function markDirty() {
  dirty = true;
}

export function requestBackup(reason) {
  backupReason = reason;
}

export function getRequestState() {
  return { state, dirty, backupReason, originalState };
}

/* ------------------------------- Utilities ------------------------------- */

function nowIso() {
  return new Date().toISOString();
}

function newId(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function guestById(id) {
  return state.guests.find((guest) => guest.id === id) || null;
}

function groupOf(guestOrId) {
  const guest = typeof guestOrId === "string" ? guestById(guestOrId) : guestOrId;
  return normalizeGroup(guest?.group);
}

function groupLabel(group) {
  return normalizeGroup(group) === "kid" ? "Kids" : "Adults";
}

function remainingRecipientIds(group = null) {
  const used = new Set(state.draws.map((draw) => draw.recipientId));
  return state.guests
    .filter(
      (guest) =>
        !used.has(guest.id) && (group === null || groupOf(guest) === normalizeGroup(group))
    )
    .map((guest) => guest.id);
}

function eligibleRecipientIds(guest) {
  return state.roundMode === "combined"
    ? remainingRecipientIds()
    : remainingRecipientIds(groupOf(guest));
}

function unplayedGuests() {
  const played = new Set(state.draws.map((draw) => draw.spinnerId));
  return state.guests.filter((guest) => !played.has(guest.id));
}

function reassignRemaining() {
  const spinners = unplayedGuests().map((guest) => guest.id);
  const recipients = remainingRecipientIds();
  const result = buildGroupedAssignments(spinners, recipients, (id) => groupOf(id));
  state.assignments = Object.fromEntries(result.assignments);
  state.roundMode = result.mode;
  return result.assignments;
}

function clearAssignments() {
  state.assignments = {};
  state.roundMode = "separated";
}

function groupSummary() {
  const playedSpinners = new Set(state.draws.map((draw) => draw.spinnerId));
  const drawnRecipients = new Set(state.draws.map((draw) => draw.recipientId));
  const summary = {};

  for (const group of ["adult", "kid"]) {
    const members = state.guests.filter((guest) => groupOf(guest) === group);
    const played = members.filter((guest) => playedSpinners.has(guest.id)).length;
    const remaining = members.filter((guest) => !drawnRecipients.has(guest.id)).length;
    summary[group] = {
      total: members.length,
      checkedIn: members.filter((guest) => Boolean(guest.lastSeenAt)).length,
      played,
      remaining,
      unplayed: members.length - played,
    };
  }

  return summary;
}

function mergeSummary() {
  if (state.roundMode !== "combined" || state.guests.length < 2) return null;

  const groups = groupSummary();
  const adults = groups.adult.total;
  const kids = groups.kid.total;
  let reason = "unbalanced";
  let message =
    "The groups could not finish as separate draws, so Adults and Kids are drawing together for the rest of this round.";

  if (adults === 1 && kids === 1) {
    reason = "single_both";
    message = "There is only one adult and one kid, so they are drawing together this round.";
  } else if (kids === 1) {
    reason = "single_kid";
    message = "There is only one kid, so Kids are drawing with Adults this round.";
  } else if (adults === 1) {
    reason = "single_adult";
    message = "There is only one adult, so Adults are drawing with Kids this round.";
  }

  return {
    active: true,
    reason,
    message,
    groups: ["adult", "kid"],
  };
}

function drawsForCurrentRound() {
  return [...state.draws].sort((a, b) => new Date(a.at) - new Date(b.at));
}

function lastDraw() {
  const draws = drawsForCurrentRound();
  return draws.length ? draws[draws.length - 1] : null;
}

function guestStatus(guest) {
  if (!guest) return null;
  const played = state.draws.find((draw) => draw.spinnerId === guest.id) || null;
  const eligible = eligibleRecipientIds(guest);
  const assignment = state.assignments[guest.id];
  const assignmentAvailable = Boolean(assignment && eligible.includes(assignment));
  const merge = mergeSummary();
  let canSpin = false;
  let reason = "ready";

  if (played) {
    reason = "played";
  } else if (state.settings.wheelLocked) {
    reason = "wheel_locked";
  } else if (!assignmentAvailable) {
    reason = "not_ready";
  } else {
    canSpin = true;
  }

  return {
    id: guest.id,
    name: guest.name,
    group: groupOf(guest),
    wishlist: guest.wishlist || "",
    hasPlayed: Boolean(played),
    drawnName: played ? played.recipientName : null,
    drawnWishlist: played ? guestById(played.recipientId)?.wishlist || "" : null,
    drawnAt: played ? played.at : null,
    canSpin,
    reason,
    wheelCount: eligible.length,
    totalGuests: state.guests.length,
    roundMode: state.roundMode,
    mergeMessage: merge?.message || null,
  };
}

function publicSettings() {
  return {
    eventTitle: state.settings.eventTitle,
    welcomeText: state.settings.welcomeText,
    checkInOpen: state.settings.checkInOpen,
    selfRegistration: state.settings.selfRegistration,
    wheelLocked: state.settings.wheelLocked,
    maxGuests: state.settings.maxGuests,
    round: state.round,
  };
}

function guestKeyTaken(key, exceptId = null) {
  return state.guests.some((guest) => guest.nameKey === key && guest.id !== exceptId);
}

function pendingFor(key) {
  return state.pending.find((request) => request.nameKey === key) || null;
}

function adminGuestRows() {
  const playedMap = new Map(state.draws.map((draw) => [draw.spinnerId, draw]));
  const drawnByMap = new Map(state.draws.map((draw) => [draw.recipientId, draw]));
  return state.guests.map((guest) => {
    const played = playedMap.get(guest.id) || null;
    const drawnBy = drawnByMap.get(guest.id) || null;
    return {
      id: guest.id,
      name: guest.name,
      group: groupOf(guest),
      wishlist: guest.wishlist || "",
      addedAt: guest.addedAt,
      lastSeenAt: guest.lastSeenAt,
      checkedIn: Boolean(guest.lastSeenAt),
      hasPlayed: Boolean(played),
      drawnName: played ? played.recipientName : null,
      drawnAt: played ? played.at : null,
      drawnByName: drawnBy ? drawnBy.spinnerName : null,
      drawnByAt: drawnBy ? drawnBy.at : null,
    };
  });
}

function adminState() {
  const baseUrl = currentAppUrl();
  const draws = drawsForCurrentRound();
  const playedCount = draws.length;
  const remaining = remainingRecipientIds();
  const groups = groupSummary();

  return {
    serverStartedAt,
    appUrl: baseUrl,
    joinUrl: `${baseUrl}/`,
    lanUrls,
    round: state.round,
    roundMode: state.roundMode,
    settings: { ...state.settings },
    guests: adminGuestRows(),
    pending: [...state.pending].sort((a, b) => new Date(a.requestedAt) - new Date(b.requestedAt)),
    draws,
    pastRounds: state.pastRounds,
    groups,
    merge: mergeSummary(),
    stats: {
      totalGuests: state.guests.length,
      checkedIn: state.guests.filter((guest) => Boolean(guest.lastSeenAt)).length,
      played: playedCount,
      remaining: remaining.length,
      pending: state.pending.length,
      allPlayed: state.guests.length > 0 && playedCount >= state.guests.length,
      groups,
    },
  };
}

function stageState() {
  const latest = lastDraw();
  const playedCount = state.draws.length;
  const remaining = remainingRecipientIds();

  return {
    serverStartedAt,
    round: state.round,
    roundMode: state.roundMode,
    eventTitle: state.settings.eventTitle,
    welcomeText: state.settings.welcomeText,
    checkInOpen: state.settings.checkInOpen,
    wheelLocked: state.settings.wheelLocked,
    selfRegistration: state.settings.selfRegistration,
    stageReveal: state.settings.stageReveal,
    totalGuests: state.guests.length,
    checkedIn: state.guests.filter((guest) => Boolean(guest.lastSeenAt)).length,
    playedCount,
    remainingCount: remaining.length,
    allPlayed: state.guests.length > 0 && playedCount >= state.guests.length,
    groups: groupSummary(),
    merge: mergeSummary(),
    joinUrl: `${currentAppUrl()}/`,
    latest: latest
      ? {
          id: latest.id,
          at: latest.at,
          spinnerName: state.settings.stageReveal ? latest.spinnerName : null,
          recipientName: state.settings.stageReveal ? latest.recipientName : null,
          spinnerGroup: latest.spinnerGroup,
          recipientGroup: latest.recipientGroup,
          winnerIndex: latest.winnerIndex,
          wheelCountBefore: latest.wheelCountBefore,
        }
      : null,
  };
}

/* --------------------------------- HTTP ---------------------------------- */

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

function sendJson(res, status, data, headers = {}) {
  send(res, status, JSON.stringify(data), {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
}

function sendError(res, status, code, message, extra = {}) {
  sendJson(res, status, { error: code, message, ...extra });
}

async function readBody(req) {
  // Vercel parses JSON bodies before invoking the function.
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "string") {
      const text = req.body.trim();
      if (!text) return {};
      try {
        return JSON.parse(text);
      } catch (error) {
        throw Object.assign(new Error("Could not read the request."), { statusCode: 400 });
      }
    }
    if (Buffer.isBuffer(req.body)) {
      try {
        return JSON.parse(req.body.toString("utf8"));
      } catch (error) {
        throw Object.assign(new Error("Could not read the request."), { statusCode: 400 });
      }
    }
    return req.body;
  }

  return new Promise((resolvePromise, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Request body is too large."), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) {
        resolvePromise({});
        return;
      }
      try {
        resolvePromise(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(Object.assign(new Error("Could not read the request."), { statusCode: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const cookies = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (name) cookies[name] = decodeURIComponent(value);
  }
  return cookies;
}

function base64url(value) {
  return Buffer.from(value).toString("base64url");
}

function sign(value) {
  return crypto.createHmac("sha256", SESSION_SECRET).update(value).digest("base64url");
}

function createToken(payload) {
  const body = base64url(JSON.stringify(payload));
  return `${body}.${sign(body)}`;
}

function verifyToken(token) {
  if (typeof token !== "string") return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;
  const expected = sign(body);
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length) return null;
  if (!crypto.timingSafeEqual(actualBuffer, expectedBuffer)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload || typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    return payload;
  } catch (error) {
    return null;
  }
}

function setCookie(res, name, value, maxAgeSeconds) {
  const secure = COOKIE_SECURE ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict${secure}; Max-Age=${maxAgeSeconds}`
  );
}

function clearCookie(res, name) {
  const secure = COOKIE_SECURE ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${name}=; Path=/; HttpOnly; SameSite=Strict${secure}; Max-Age=0`
  );
}

function guestSession(req) {
  const token = parseCookies(req)[COOKIE_GUEST];
  const payload = verifyToken(token);
  if (!payload || payload.t !== "guest") return null;
  const guest = guestById(payload.id);
  if (!guest) return null;
  return guest;
}

function adminSession(req) {
  const token = parseCookies(req)[COOKIE_ADMIN];
  const payload = verifyToken(token);
  if (!payload || payload.t !== "admin") return null;
  return payload;
}

function requestOriginOk(req) {
  if (!["POST", "PATCH", "PUT", "DELETE"].includes(req.method)) return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  try {
    return new URL(origin).host === host;
  } catch (error) {
    return false;
  }
}

/* ------------------------------ Rate limits ------------------------------ */

const loginAttempts = new Map();
const genericLimits = new Map();

function loginLimit(ip) {
  const now = Date.now();
  let entry = loginAttempts.get(ip);
  if (!entry || now - entry.first > 10 * 60 * 1000) {
    entry = { count: 0, first: now, blockedUntil: 0 };
    loginAttempts.set(ip, entry);
  }
  if (entry.blockedUntil > now) {
    return { ok: false, retryAfter: Math.ceil((entry.blockedUntil - now) / 1000) };
  }
  entry.count += 1;
  if (entry.count > 5) {
    entry.blockedUntil = now + 5 * 60 * 1000;
    return { ok: false, retryAfter: 300 };
  }
  return { ok: true };
}

function clearLoginLimit(ip) {
  loginAttempts.delete(ip);
}

function genericLimit(key, limit, windowMs) {
  const now = Date.now();
  let entry = genericLimits.get(key);
  if (!entry || now - entry.first > windowMs) {
    entry = { count: 0, first: now };
    genericLimits.set(key, entry);
  }
  entry.count += 1;
  return entry.count <= limit;
}

function clientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

/* --------------------------------- Stage --------------------------------- */

function broadcastStage() {
  // Vercel deployments poll /api/stage/state instead of holding an SSE stream.
}

/* --------------------------------- Draws --------------------------------- */

function drawForGuest(guestId) {
  return state.draws.find((draw) => draw.spinnerId === guestId) || null;
}

/* -------------------------------- Handlers ------------------------------- */

async function handleApi(req, res, url) {
  currentRequest = req;
  if (!requestOriginOk(req)) {
    sendError(res, 403, "origin", "This request did not come from the party page.");
    return;
  }

  const pathname = url.pathname;
  const method = req.method;

  if (method === "GET" && pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      storage: "supabase",
      storageOk: true,
      partyId: String(process.env.PARTY_ID || "default"),
    });
    return;
  }

  if (method === "GET" && pathname === "/api/public") {
    sendJson(res, 200, publicSettings());
    return;
  }

  /* ------------------------------- Guest API ------------------------------ */

  if (method === "POST" && pathname === "/api/guest/check-in") {
    if (!genericLimit(`checkin:${clientIp(req)}`, 120, 10 * 60 * 1000)) {
      sendError(res, 429, "rate_limited", "Too many check-ins. Wait a moment and try again.");
      return;
    }

    const body = await readBody(req);
    const name = normalizeName(body.name);
    const requestedGroup =
      body.group === undefined || body.group === null ? null : normalizeGroup(body.group);
    if (!name) {
      sendError(res, 400, "empty_name", "Type your name first.");
      return;
    }

    const key = nameKey(name);
    const guest = state.guests.find((item) => item.nameKey === key) || null;

    // Locking check-in stops new arrivals, but guests who already checked in
    // can still return to finish their turn (important for the shared tablet).
    if (!state.settings.checkInOpen && !(guest && guest.lastSeenAt)) {
      sendError(res, 409, "check_in_closed", "Check-in isn't open yet. Ask the host.");
      return;
    }

    if (guest && requestedGroup && requestedGroup !== groupOf(guest)) {
      sendError(
        res,
        409,
        "wrong_group",
        `${guest.name} is on the ${groupLabel(groupOf(guest))} list. Choose ${groupLabel(groupOf(guest))} and try again.`,
        { group: groupOf(guest) }
      );
      return;
    }

    if (!guest) {
      if (pendingFor(key)) {
        sendError(res, 409, "pending", "Your request is waiting for the host's approval.");
      } else {
        sendError(res, 404, "not_found", "That name isn't on the guest list. Ask the host to add you.");
      }
      return;
    }

    guest.lastSeenAt = nowIso();
    markDirty();
    broadcastStage();

    const token = createToken({ t: "guest", id: guest.id, exp: Date.now() + GUEST_SESSION_TTL });
    setCookie(res, COOKIE_GUEST, token, Math.floor(GUEST_SESSION_TTL / 1000));
    sendJson(res, 200, { guest: guestStatus(guest), settings: publicSettings() });
    return;
  }

  if (method === "POST" && pathname === "/api/guest/request-join") {
    if (!state.settings.selfRegistration) {
      sendError(res, 403, "self_registration_off", "Ask the host to add you to the guest list.");
      return;
    }
    if (!state.settings.checkInOpen) {
      sendError(res, 409, "check_in_closed", "Check-in isn't open yet. Ask the host.");
      return;
    }
    if (!genericLimit(`join:${clientIp(req)}`, 12, 10 * 60 * 1000)) {
      sendError(res, 429, "rate_limited", "Too many join requests. Wait a moment and try again.");
      return;
    }

    const body = await readBody(req);
    const name = normalizeName(body.name);
    const wishlist = normalizeWishlist(body.wishlist);
    const group = normalizeGroup(body.group);
    if (!name) {
      sendError(res, 400, "empty_name", "Type your name first.");
      return;
    }

    const key = nameKey(name);
    if (guestKeyTaken(key)) {
      sendError(res, 409, "already_on_list", "That name is already on the guest list. Try checking in.");
      return;
    }
    if (pendingFor(key)) {
      sendError(res, 409, "pending", "Your request is already waiting for the host.");
      return;
    }
    if (state.guests.length + state.pending.length >= state.settings.maxGuests) {
      sendError(res, 409, "full", "The guest list is full.");
      return;
    }

    state.pending.push({
      id: newId("pending"),
      name,
      nameKey: key,
      group,
      wishlist,
      requestedAt: nowIso(),
    });
    markDirty();
    sendJson(res, 200, {
      ok: true,
      message: "Request sent. Once the host approves you, check in with your name.",
    });
    return;
  }

  if (method === "GET" && pathname === "/api/guest/me") {
    const guest = guestSession(req);
    if (!guest) {
      clearCookie(res, COOKIE_GUEST);
      sendError(res, 401, "no_session", "Check in with your name.");
      return;
    }
    const lastSeen = guest.lastSeenAt ? new Date(guest.lastSeenAt).getTime() : 0;
    if (Date.now() - lastSeen > 60 * 1000) {
      guest.lastSeenAt = nowIso();
      markDirty();
    }
    sendJson(res, 200, { guest: guestStatus(guest), settings: publicSettings() });
    return;
  }

  if (method === "POST" && pathname === "/api/guest/leave") {
    clearCookie(res, COOKIE_GUEST);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (method === "POST" && pathname === "/api/guest/wishlist") {
    if (!genericLimit(`wishlist:${clientIp(req)}`, 60, 10 * 60 * 1000)) {
      sendError(res, 429, "rate_limited", "Too many wishlist updates. Wait a moment and try again.");
      return;
    }
    const guest = guestSession(req);
    if (!guest) {
      clearCookie(res, COOKIE_GUEST);
      sendError(res, 401, "no_session", "Check in with your name first.");
      return;
    }
    const body = await readBody(req);
    guest.wishlist = normalizeWishlist(body.wishlist);
    markDirty();
    broadcastStage();
    sendJson(res, 200, {
      ok: true,
      wishlist: guest.wishlist,
      guest: guestStatus(guest),
    });
    return;
  }

  if (method === "POST" && pathname === "/api/guest/spin") {
    const guest = guestSession(req);
    if (!guest) {
      clearCookie(res, COOKIE_GUEST);
      sendError(res, 401, "no_session", "Check in with your name first.");
      return;
    }
    if (state.settings.wheelLocked) {
      sendError(res, 409, "wheel_locked", "The wheel is paused. The host will reopen it shortly.");
      return;
    }

    const existingDraw = drawForGuest(guest.id);
    if (existingDraw) {
      sendJson(res, 409, {
        error: "already_played",
        message: "You already had your turn.",
        guest: guestStatus(guest),
      });
      return;
    }

    let available = eligibleRecipientIds(guest);
    let assignment = state.assignments[guest.id];

    if (!assignment || !available.includes(assignment)) {
      try {
        reassignRemaining();
      } catch (error) {
        sendError(res, 409, "not_ready", "Your draw isn't ready yet. Ask the host.");
        return;
      }
      available = eligibleRecipientIds(guest);
      assignment = state.assignments[guest.id];
    }

    if (!assignment || !available.includes(assignment)) {
      sendError(res, 409, "not_ready", "Your draw isn't ready yet. Ask the host.");
      return;
    }

    const recipient = guestById(assignment);
    if (!recipient) {
      sendError(res, 409, "not_ready", "Your draw isn't ready yet. Ask the host.");
      return;
    }

    const winnerIndex = available.indexOf(assignment);
    const draw = {
      id: newId("draw"),
      spinnerId: guest.id,
      spinnerName: guest.name,
      spinnerGroup: groupOf(guest),
      recipientId: recipient.id,
      recipientName: recipient.name,
      recipientGroup: groupOf(recipient),
      at: nowIso(),
      round: state.round,
      winnerIndex,
      wheelCountBefore: available.length,
    };

    state.draws.push(draw);
    delete state.assignments[guest.id];
    markDirty();
    broadcastStage();

    sendJson(res, 200, {
      winnerName: recipient.name,
      winnerWishlist: recipient.wishlist || "",
      winnerIndex,
      wheelCountBefore: available.length,
      remainingCount: available.length - 1,
      guest: guestStatus(guest),
    });
    return;
  }

  /* ------------------------------- Admin API ------------------------------ */

  if (method === "POST" && pathname === "/api/admin/login") {
    const limit = loginLimit(clientIp(req));
    if (!limit.ok) {
      sendError(res, 429, "rate_limited", "Too many attempts. Try again in a few minutes.", {
        retryAfter: limit.retryAfter,
      });
      return;
    }

    const body = await readBody(req);
    const password = typeof body.password === "string" ? body.password : "";
    const testHash = crypto.scryptSync(password, ADMIN_SALT, 64);
    if (!crypto.timingSafeEqual(testHash, ADMIN_HASH)) {
      sendError(res, 401, "bad_password", "That password isn't right.");
      return;
    }

    clearLoginLimit(clientIp(req));
    const token = createToken({ t: "admin", exp: Date.now() + ADMIN_SESSION_TTL });
    setCookie(res, COOKIE_ADMIN, token, Math.floor(ADMIN_SESSION_TTL / 1000));
    sendJson(res, 200, { ok: true });
    return;
  }

  const isAdminPath = pathname.startsWith("/api/admin/");
  if (isAdminPath && !adminSession(req)) {
    sendError(res, 401, "admin_required", "Host sign-in required.");
    return;
  }

  if (method === "POST" && pathname === "/api/admin/logout") {
    clearCookie(res, COOKIE_ADMIN);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (method === "GET" && pathname === "/api/admin/state") {
    sendJson(res, 200, adminState());
    return;
  }

  if (method === "POST" && pathname === "/api/admin/guests") {
    const body = await readBody(req);
    const batchGroup = normalizeGroup(body.group);
    const rawNames = Array.isArray(body.names) ? body.names : [body.name];
    const names = [];
    const seenInput = new Set();
    let tooLong = 0;
    let duplicates = 0;

    for (const raw of rawNames) {
      const source = String(raw ?? "").replace(/\s+/g, " ").trim();
      if (!source) continue;
      if (source.length > MAX_NAME_LENGTH) {
        tooLong += 1;
        continue;
      }
      const name = normalizeName(source);
      if (!name) continue;
      const key = nameKey(name);
      if (seenInput.has(key)) {
        duplicates += 1;
        continue;
      }
      seenInput.add(key);
      names.push({ name, key });
    }

    if (!names.length) {
      sendError(
        res,
        400,
        "empty_names",
        tooLong ? "That name is too long." : "Type at least one name."
      );
      return;
    }

    const snapshot = structuredClone(state);
    let added = 0;
    let skipped = 0;
    let overflow = 0;

    for (const { name, key } of names) {
      if (guestKeyTaken(key)) {
        skipped += 1;
        continue;
      }
      if (state.guests.length >= state.settings.maxGuests) {
        overflow += 1;
        continue;
      }
      const pendingIndex = state.pending.findIndex((request) => request.nameKey === key);
      const pendingRequest = pendingIndex === -1 ? null : state.pending[pendingIndex];
      const pendingWishlist = pendingRequest ? pendingRequest.wishlist || "" : "";
      state.guests.push({
        id: newId("guest"),
        name,
        nameKey: key,
        group: pendingRequest ? normalizeGroup(pendingRequest.group) : batchGroup,
        wishlist: pendingWishlist,
        addedAt: nowIso(),
        lastSeenAt: null,
      });
      added += 1;
      if (pendingIndex !== -1) state.pending.splice(pendingIndex, 1);
    }

    if (added > 0) {
      try {
        if (state.settings.checkInOpen && state.guests.length >= 2) reassignRemaining();
        markDirty();
        broadcastStage();
      } catch (error) {
        
        state = snapshot;
        sendError(
          res,
          409,
          "deal_blocked",
          "That addition would leave someone with only their own name. Reset the round or add another guest first."
        );
        return;
      }
    }

    sendJson(res, 200, { added, skipped, duplicates, overflow, tooLong, state: adminState() });
    return;
  }

  if (method === "PATCH" && /^\/api\/admin\/guests\/[^/]+$/.test(pathname)) {
    const id = decodeURIComponent(pathname.split("/").pop());
    const guest = guestById(id);
    if (!guest) {
      sendError(res, 404, "not_found", "That guest is no longer on the list.");
      return;
    }
    const body = await readBody(req);
    const name = normalizeName(body.name);
    if (!name) {
      sendError(res, 400, "empty_name", "The name cannot be empty.");
      return;
    }
    const key = nameKey(name);
    if (guestKeyTaken(key, id)) {
      sendError(res, 409, "duplicate", "Another guest already has that name.");
      return;
    }

    const snapshot = structuredClone(state);
    guest.name = name;
    guest.nameKey = key;
    if (body.wishlist !== undefined) guest.wishlist = normalizeWishlist(body.wishlist);
    if (body.group !== undefined) guest.group = normalizeGroup(body.group);
    for (const draw of state.draws) {
      if (draw.spinnerId === id) draw.spinnerName = name;
      if (draw.recipientId === id) draw.recipientName = name;
    }

    try {
      if (
        state.guests.length >= 2 &&
        (state.settings.checkInOpen || Object.keys(state.assignments).length > 0)
      ) {
        reassignRemaining();
      }
    } catch (error) {
      state = snapshot;
      sendError(res, 409, "deal_blocked", "That change would leave an impossible draw. Reset the round first.");
      return;
    }

    markDirty();
    broadcastStage();
    sendJson(res, 200, { ok: true, state: adminState() });
    return;
  }

  if (method === "DELETE" && /^\/api\/admin\/guests\/[^/]+$/.test(pathname)) {
    const id = decodeURIComponent(pathname.split("/").pop());
    const guest = guestById(id);
    if (!guest) {
      sendError(res, 404, "not_found", "That guest is no longer on the list.");
      return;
    }

    const participated = state.draws.some(
      (draw) => draw.spinnerId === id || draw.recipientId === id
    );
    if (participated) {
      sendError(
        res,
        409,
        "participated",
        `${guest.name} has already taken part in this round. Undo the draw or reset the round before removing them.`
      );
      return;
    }

    const snapshot = structuredClone(state);
    state.guests = state.guests.filter((item) => item.id !== id);
    delete state.assignments[id];
    for (const [spinnerId, recipientId] of Object.entries(state.assignments)) {
      if (recipientId === id) delete state.assignments[spinnerId];
    }

    try {
      if (state.guests.length >= 2 && (state.settings.checkInOpen || Object.keys(state.assignments).length > 0)) {
        reassignRemaining();
      } else if (state.guests.length < 2) {
        clearAssignments();
        state.settings.checkInOpen = false;
        state.settings.wheelLocked = false;
      }
      markDirty();
      broadcastStage();
    } catch (error) {
      
      state = snapshot;
      sendError(res, 409, "deal_blocked", "That removal would leave an impossible draw. Reset the round first.");
      return;
    }

    sendJson(res, 200, { ok: true, state: adminState() });
    return;
  }

  if (method === "POST" && /^\/api\/admin\/guests\/[^/]+\/reset$/.test(pathname)) {
    const id = decodeURIComponent(pathname.split("/")[4]);
    const guest = guestById(id);
    if (!guest) {
      sendError(res, 404, "not_found", "That guest is no longer on the list.");
      return;
    }
    const draw = drawForGuest(id);
    if (!draw) {
      sendError(res, 409, "not_played", `${guest.name} hasn't drawn yet.`);
      return;
    }

    const snapshot = structuredClone(state);
    state.draws = state.draws.filter((item) => item.spinnerId !== id);
    try {
      if (state.guests.length >= 2) reassignRemaining();
      markDirty();
      broadcastStage();
    } catch (error) {
      
      state = snapshot;
      sendError(res, 409, "deal_blocked", "That reset would leave an impossible draw. Reset the round instead.");
      return;
    }

    sendJson(res, 200, { ok: true, state: adminState() });
    return;
  }

  if (method === "POST" && /^\/api\/admin\/pending\/[^/]+\/(approve|reject)$/.test(pathname)) {
    const parts = pathname.split("/");
    const id = decodeURIComponent(parts[4]);
    const action = parts[5];

    if (method === "POST" && action === "reject") {
      state.pending = state.pending.filter((request) => request.id !== id);
      markDirty();
      sendJson(res, 200, { ok: true, state: adminState() });
      return;
    }

    const request = state.pending.find((item) => item.id === id);
    if (!request) {
      sendError(res, 404, "not_found", "That request is gone.");
      return;
    }
    if (state.guests.length >= state.settings.maxGuests) {
      sendError(res, 409, "full", "The guest list is full.");
      return;
    }
    if (guestKeyTaken(request.nameKey)) {
      state.pending = state.pending.filter((item) => item.id !== id);
      markDirty();
      sendError(res, 409, "duplicate", "That name is already on the guest list.");
      return;
    }

    const snapshot = structuredClone(state);
    state.pending = state.pending.filter((item) => item.id !== id);
    state.guests.push({
      id: newId("guest"),
      name: request.name,
      nameKey: request.nameKey,
      group: normalizeGroup(request.group),
      wishlist: request.wishlist || "",
      addedAt: nowIso(),
      lastSeenAt: null,
    });

    try {
      if (state.settings.checkInOpen && state.guests.length >= 2) reassignRemaining();
      markDirty();
      broadcastStage();
    } catch (error) {
      
      state = snapshot;
      sendError(res, 409, "deal_blocked", "The round is too close to finished. Reset it before adding this guest.");
      return;
    }

    sendJson(res, 200, { ok: true, state: adminState() });
    return;
  }

  if (method === "POST" && pathname === "/api/admin/settings") {
    const body = await readBody(req);
    const settings = state.settings;

    if (body.eventTitle !== undefined) {
      const title = normalizeName(body.eventTitle).slice(0, 80);
      if (!title) {
        sendError(res, 400, "empty_title", "Give the party a title.");
        return;
      }
      settings.eventTitle = title;
    }
    if (body.welcomeText !== undefined) {
      settings.welcomeText = String(body.welcomeText).replace(/\s+/g, " ").trim().slice(0, 240);
    }
    if (body.maxGuests !== undefined) {
      const max = Number(body.maxGuests);
      if (!Number.isInteger(max) || max < 2 || max > 60) {
        sendError(res, 400, "bad_max", "The guest limit must be between 2 and 60.");
        return;
      }
      if (max < state.guests.length) {
        sendError(res, 409, "below_count", `There are already ${state.guests.length} guests on the list.`);
        return;
      }
      settings.maxGuests = max;
    }
    if (body.selfRegistration !== undefined) settings.selfRegistration = body.selfRegistration === true;
    if (body.stageReveal !== undefined) settings.stageReveal = body.stageReveal === true;

    markDirty();
    broadcastStage();
    sendJson(res, 200, { ok: true, state: adminState() });
    return;
  }

  if (method === "POST" && pathname === "/api/admin/check-in") {
    const body = await readBody(req);
    const open = body.open === true;
    if (open) {
      if (state.guests.length < 2 && !state.settings.selfRegistration) {
        sendError(res, 409, "not_enough_guests", "Add at least two guests before opening check-in.");
        return;
      }
      const snapshot = structuredClone(state);
      try {
        if (state.guests.length >= 2) {
          const unplayed = unplayedGuests().length;
          if (Object.keys(state.assignments).length !== unplayed) reassignRemaining();
        }
      } catch (error) {
        state = snapshot;
        sendError(res, 409, "deal_blocked", "An impossible draw needs a reset before check-in can open.");
        return;
      }
      state.settings.checkInOpen = true;
    } else {
      state.settings.checkInOpen = false;
    }
    markDirty();
    broadcastStage();
    sendJson(res, 200, { ok: true, state: adminState() });
    return;
  }

  if (method === "POST" && pathname === "/api/admin/wheel-lock") {
    const body = await readBody(req);
    state.settings.wheelLocked = body.locked === true;
    markDirty();
    broadcastStage();
    sendJson(res, 200, { ok: true, state: adminState() });
    return;
  }

  if (method === "POST" && pathname === "/api/admin/draws/undo") {
    if (!state.draws.length) {
      sendError(res, 409, "no_draws", "There are no draws to undo.");
      return;
    }
    const snapshot = structuredClone(state);
    const removed = state.draws
      .slice()
      .sort((a, b) => new Date(a.at) - new Date(b.at))
      .pop();
    state.draws = state.draws.filter((draw) => draw.id !== removed.id);
    try {
      if (state.guests.length >= 2) reassignRemaining();
      markDirty();
      broadcastStage();
    } catch (error) {
      
      state = snapshot;
      sendError(res, 409, "deal_blocked", "That undo would leave an impossible draw. Reset the round instead.");
      return;
    }
    sendJson(res, 200, { ok: true, removed, state: adminState() });
    return;
  }

  if (method === "POST" && pathname === "/api/admin/round/reset") {
    requestBackup("before-round-reset");
    if (state.draws.length) {
      state.pastRounds.push({
        round: state.round,
        resetAt: nowIso(),
        draws: structuredClone(state.draws),
      });
    }
    state.round += 1;
    state.draws = [];
    state.assignments = {};
    state.roundMode = "separated";
    try {
      if (state.guests.length >= 2) reassignRemaining();
    } catch (error) {
      // A fresh round with fewer than two guests simply has no assignments.
      clearAssignments();
    }
    if (state.guests.length < 2) {
      state.settings.checkInOpen = false;
      state.settings.wheelLocked = false;
    }
    markDirty();
    broadcastStage();
    sendJson(res, 200, { ok: true, state: adminState() });
    return;
  }

  if (method === "POST" && pathname === "/api/admin/new-event") {
    requestBackup("before-new-event");
    state = createDefaultState();
    markDirty();
    broadcastStage();
    sendJson(res, 200, { ok: true, state: adminState() });
    return;
  }

  if (method === "POST" && pathname === "/api/admin/test-draw") {
    const demo = ["Holly", "Klaus", "Noel", "Ivy", "Clementine", "Marzipan"];
    const winnerIndex = crypto.randomInt(demo.length);
    sendJson(res, 200, {
      demo: true,
      winnerName: demo[winnerIndex],
      winnerIndex,
      wheelCount: demo.length,
    });
    return;
  }

  if (method === "GET" && pathname === "/api/admin/export") {
    const format = url.searchParams.get("format") || "json";
    const stamp = new Date().toISOString().slice(0, 10);

    if (format === "csv") {
      const rows = [["Round", "Giver", "Giver group", "Recipient", "Recipient group", "Drawn at"]];
      for (const round of state.pastRounds) {
        for (const draw of round.draws) {
          rows.push([
            round.round,
            draw.spinnerName,
            groupLabel(draw.spinnerGroup || groupOf(draw.spinnerId)),
            draw.recipientName,
            groupLabel(draw.recipientGroup || groupOf(draw.recipientId)),
            draw.at,
          ]);
        }
      }
      for (const draw of drawsForCurrentRound()) {
        rows.push([
          state.round,
          draw.spinnerName,
          groupLabel(draw.spinnerGroup || groupOf(draw.spinnerId)),
          draw.recipientName,
          groupLabel(draw.recipientGroup || groupOf(draw.recipientId)),
          draw.at,
        ]);
      }
      const csv = rows
        .map((row) =>
          row
            .map((value) => {
              const text = String(value ?? "");
              return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
            })
            .join(",")
        )
        .join("\r\n");
      send(res, 200, `\ufeff${csv}`, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="christmas-spin-draws-${stamp}.csv"`,
        "Cache-Control": "no-store",
      });
      return;
    }

    const payload = { ...state, exportedAt: nowIso(), appUrl: currentAppUrl() };
    send(res, 200, JSON.stringify(payload, null, 2), {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="christmas-spin-backup-${stamp}.json"`,
      "Cache-Control": "no-store",
    });
    return;
  }

  if (method === "POST" && pathname === "/api/admin/import") {
    const body = await readBody(req);
    if (
      !body ||
      typeof body !== "object" ||
      !Array.isArray(body.guests) ||
      !Array.isArray(body.draws)
    ) {
      sendError(res, 400, "bad_backup", "That doesn't look like a Christmas Spin backup.");
      return;
    }
    const imported = normalizeLoadedState(body);
    if (!imported.guests.length) {
      sendError(res, 400, "bad_backup", "That backup doesn't contain any guests.");
      return;
    }
    if (imported.guests.length > imported.settings.maxGuests) {
      imported.settings.maxGuests = Math.min(60, Math.max(imported.guests.length, 2));
    }

    const guestIds = new Set(imported.guests.map((guest) => guest.id));
    imported.draws = imported.draws.filter(
      (draw) => guestIds.has(draw.spinnerId) && guestIds.has(draw.recipientId)
    );
    imported.assignments = {};

    const snapshot = structuredClone(state);
    state = imported;
    try {
      if (state.guests.length >= 2) reassignRemaining();
      markDirty();
      broadcastStage();
    } catch (error) {
      
      state = snapshot;
      sendError(res, 409, "bad_backup", "The backup could not be restored because the draw is incomplete.");
      return;
    }

    sendJson(res, 200, { ok: true, state: adminState() });
    return;
  }

  /* ------------------------------- Stage API ------------------------------ */

  if (method === "GET" && pathname === "/api/stage/state") {
    sendJson(res, 200, stageState());
    return;
  }

  sendError(res, 404, "not_found", "That endpoint does not exist.");
}

export { handleApi };
