import assert from "node:assert/strict";

process.env.ADMIN_PASSWORD = "test-password-123";
process.env.SESSION_SECRET = "test-session-secret-value";
process.env.APP_URL = "http://localhost:3000";

const { beginRequest, getRequestState, handleApi } = await import("../lib/app.mjs");
const { createDefaultState, normalizeLoadedState } = await import("../lib/store.mjs");

const ORIGIN = "http://localhost:3000";

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    chunks: [],
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value;
    },
    writeHead(statusCode, headers) {
      this.statusCode = statusCode;
      if (headers && typeof headers === "object") {
        for (const [name, value] of Object.entries(headers)) this.setHeader(name, value);
      }
      return this;
    },
    write(chunk) {
      if (chunk !== undefined && chunk !== null) this.chunks.push(Buffer.from(String(chunk)));
      return true;
    },
    end(chunk) {
      if (chunk !== undefined && chunk !== null) this.write(chunk);
      return this;
    },
    get body() {
      return Buffer.concat(this.chunks).toString("utf8");
    },
    get json() {
      return JSON.parse(this.body);
    },
    cookie(name) {
      const header = this.headers["set-cookie"];
      if (typeof header !== "string") return null;
      const match = header.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
      return match ? decodeURIComponent(match[1]) : null;
    },
  };
}

async function call(method, path, { body, cookie, host = "localhost:3000" } = {}) {
  const headers = { host, origin: `http://${host}` };
  if (cookie) headers.cookie = cookie;
  const req = { method, url: path, headers, body, socket: { remoteAddress: "127.0.0.1" } };
  const res = makeRes();
  await handleApi(req, res, new URL(path, ORIGIN));
  return res;
}

function stateWith(guests, overrides = {}) {
  return {
    ...createDefaultState(),
    settings: {
      ...createDefaultState().settings,
      checkInOpen: true,
      selfRegistration: true,
      ...(overrides.settings || {}),
    },
    guests: guests.map((guest, index) => ({
      id: guest.id || `g${index + 1}`,
      name: guest.name,
      nameKey: guest.name.toLocaleLowerCase("en-US"),
      group: guest.group,
      wishlist: guest.wishlist || "",
      addedAt: new Date().toISOString(),
      lastSeenAt: null,
    })),
    ...overrides,
  };
}

function reset(state) {
  beginRequest(normalizeLoadedState(state));
  return getRequestState().state;
}

async function adminCookie(state) {
  reset(state);
  const login = await call("POST", "/api/admin/login", {
    body: { password: process.env.ADMIN_PASSWORD },
  });
  assert.equal(login.statusCode, 200, "admin can sign in for the test");
  const cookie = login.cookie("xmas_admin");
  assert.ok(cookie, "admin login sets a session cookie");
  return `xmas_admin=${cookie}`;
}

/* ------------------------- Guest check-in group rules ---------------------- */

{
  const roster = [
    { id: "adult1", name: "Ada", group: "adult" },
    { id: "adult2", name: "Ben", group: "adult" },
    { id: "kid1", name: "Kim", group: "kid" },
  ];

  reset(stateWith(roster));
  const mismatch = await call("POST", "/api/guest/check-in", {
    body: { name: "Ada", group: "kid" },
  });
  assert.equal(mismatch.statusCode, 409);
  assert.equal(mismatch.json.error, "wrong_group");
  assert.equal(mismatch.json.group, "adult", "the server names the correct group");
  assert.equal(
    getRequestState().state.guests.find((guest) => guest.id === "adult1").lastSeenAt,
    null,
    "a wrong-group check-in does not check the guest in"
  );

  reset(stateWith(roster));
  const accepted = await call("POST", "/api/guest/check-in", {
    body: { name: "Ada", group: "adult" },
  });
  assert.equal(accepted.statusCode, 200);
  assert.equal(accepted.json.guest.group, "adult");
  assert.ok(accepted.cookie("xmas_guest"), "check-in sets the guest cookie");
}

/* --------------------------- Join request groups --------------------------- */

{
  reset(stateWith([]));
  const join = await call("POST", "/api/guest/request-join", {
    body: { name: "Zoe", group: "kid", wishlist: "Crayons" },
  });
  assert.equal(join.statusCode, 200);
  const pending = getRequestState().state.pending;
  assert.equal(pending.length, 1);
  assert.equal(pending[0].group, "kid");
  assert.equal(pending[0].wishlist, "Crayons");
}

/* --------------------- Admin batches keep the pending group ---------------- */

{
  const roster = [
    { id: "adult1", name: "Ada", group: "adult" },
    { id: "adult2", name: "Ben", group: "adult" },
    { id: "kid1", name: "Kim", group: "kid" },
  ];
  const base = stateWith(roster);
  base.pending = [
    {
      id: "pending1",
      name: "Zoe",
      nameKey: "zoe",
      group: "kid",
      wishlist: "Crayons",
      requestedAt: new Date().toISOString(),
    },
  ];

  const cookie = await adminCookie(base);
  reset(base);
  const added = await call("POST", "/api/admin/guests", {
    cookie,
    body: { names: ["Zoe", "Max"], group: "adult" },
  });

  assert.equal(added.statusCode, 200);
  assert.equal(added.json.added, 2);
  assert.equal(getRequestState().state.pending.length, 0, "the request is consumed");

  const guests = getRequestState().state.guests;
  assert.equal(guests.find((guest) => guest.name === "Zoe").group, "kid", "pending group wins");
  assert.equal(guests.find((guest) => guest.name === "Max").group, "adult", "batch group is used");
  assert.equal(getRequestState().state.roundMode, "separated", "balanced groups still deal separately");
  assert.equal(added.json.state.roundMode, "separated");
}

/* ------------------- Spinning stays inside the guest's group --------------- */

{
  const roster = [
    { id: "adult1", name: "Ada", group: "adult" },
    { id: "adult2", name: "Ben", group: "adult" },
    { id: "kid1", name: "Kim", group: "kid" },
    { id: "kid2", name: "Zoe", group: "kid" },
  ];

  const base = stateWith(roster);
  base.assignments = { adult1: "adult2", adult2: "adult1", kid1: "kid2", kid2: "kid1" };
  base.roundMode = "separated";

  reset(base);
  const checkin = await call("POST", "/api/guest/check-in", {
    body: { name: "Ada", group: "adult" },
  });
  const cookie = `xmas_guest=${checkin.cookie("xmas_guest")}`;

  const spin = await call("POST", "/api/guest/spin", { cookie });
  assert.equal(spin.statusCode, 200);
  assert.equal(spin.json.winnerName, "Ben");
  assert.equal(spin.json.wheelCountBefore, 2, "the wheel only holds the adult group");
  assert.equal(spin.json.winnerIndex, 1);

  const draw = getRequestState().state.draws[0];
  assert.equal(draw.spinnerGroup, "adult");
  assert.equal(draw.recipientGroup, "adult");
  assert.equal(draw.recipientId, "adult2");

  const again = await call("POST", "/api/guest/spin", { cookie });
  assert.equal(again.statusCode, 409, "one spin per guest per round");
}

/* --------------------- Combined rounds expose the whole pool --------------- */

{
  const roster = [
    { id: "adult1", name: "Ada", group: "adult" },
    { id: "adult2", name: "Ben", group: "adult" },
    { id: "kid1", name: "Kim", group: "kid" },
  ];

  const base = stateWith(roster);
  base.roundMode = "combined";

  reset(base);
  const checkin = await call("POST", "/api/guest/check-in", {
    body: { name: "Kim", group: "kid" },
  });
  assert.equal(checkin.statusCode, 200);
  assert.equal(checkin.json.guest.roundMode, "combined");
  assert.equal(checkin.json.guest.wheelCount, 3, "combined rounds use the global recipient pool");
  assert.match(checkin.json.guest.mergeMessage, /drawing with Adults/);

  const publicState = await call("GET", "/api/public");
  assert.equal(publicState.statusCode, 200);
  assert.equal(publicState.json.round, 1);
}

/* --------------------------- Group edit re-deals --------------------------- */

{
  const roster = [
    { id: "adult1", name: "Ada", group: "adult" },
    { id: "adult2", name: "Ben", group: "adult" },
    { id: "kid1", name: "Kim", group: "kid" },
  ];

  const base = stateWith(roster);
  base.assignments = { adult1: "adult2", adult2: "adult1", kid1: "kid1" };
  base.roundMode = "separated";

  const cookie = await adminCookie(base);
  reset(base);
  const patched = await call("PATCH", "/api/admin/guests/kid1", {
    cookie,
    body: { name: "Kim", group: "adult" },
  });

  assert.equal(patched.statusCode, 200);
  assert.equal(getRequestState().state.guests.find((guest) => guest.id === "kid1").group, "adult");
  assert.equal(
    patched.json.state.roundMode,
    "separated",
    "with everyone in one group the round stays separated"
  );
  const assignments = getRequestState().state.assignments;
  assert.equal(Object.keys(assignments).length, 3, "every guest gets a fresh hidden match");
  for (const [spinnerId, recipientId] of Object.entries(assignments)) {
    assert.notEqual(spinnerId, recipientId, "nobody draws themselves after the re-deal");
  }
}

console.log("ok   api: group check-in, join, add, spin pools, edit and re-deal");
