"use strict";

const $ = (id) => document.getElementById(id);

const els = {
  loginView: $("loginView"),
  loginForm: $("loginForm"),
  passwordInput: $("passwordInput"),
  loginButton: $("loginButton"),
  loginStatus: $("loginStatus"),
  adminApp: $("adminApp"),
  adminNav: $("adminNav"),
  navGuestCount: $("navGuestCount"),
  navDrawCount: $("navDrawCount"),
  logoutButton: $("logoutButton"),
  roundLabel: $("roundLabel"),
  eventTitle: $("eventTitle"),
  checkInChip: $("checkInChip"),
  wheelChip: $("wheelChip"),
  syncChip: $("syncChip"),
  joinCodeButton: $("joinCodeButton"),
  adminToast: $("adminToast"),
  groupMergeBanner: $("groupMergeBanner"),
  groupMergeText: $("groupMergeText"),
  setupBanner: $("setupBanner"),
  setupTitle: $("setupTitle"),
  setupCopy: $("setupCopy"),
  setupAction: $("setupAction"),
  statGuests: $("statGuests"),
  statGuestsHint: $("statGuestsHint"),
  statCheckedIn: $("statCheckedIn"),
  statPlayed: $("statPlayed"),
  statPlayedHint: $("statPlayedHint"),
  statRemaining: $("statRemaining"),
  refreshQrButton: $("refreshQrButton"),
  overviewQr: $("overviewQr"),
  joinUrl: $("joinUrl"),
  copyJoinButton: $("copyJoinButton"),
  openJoinButton: $("openJoinButton"),
  joinNote: $("joinNote"),
  checkInHint: $("checkInHint"),
  checkInToggle: $("checkInToggle"),
  wheelHint: $("wheelHint"),
  wheelToggle: $("wheelToggle"),
  selfRegistrationToggle: $("selfRegistrationToggle"),
  stageRevealToggle: $("stageRevealToggle"),
  progressMeta: $("progressMeta"),
  progressFill: $("progressFill"),
  progressCopy: $("progressCopy"),
  groupBalance: $("groupBalance"),
  overviewDraws: $("overviewDraws"),
  pendingCount: $("pendingCount"),
  overviewPending: $("overviewPending"),
  guestsRefreshButton: $("guestsRefreshButton"),
  addGuestForm: $("addGuestForm"),
  addGuestGroupPicker: $("addGuestGroupPicker"),
  guestNamesInput: $("guestNamesInput"),
  guestLimitHint: $("guestLimitHint"),
  addGuestButton: $("addGuestButton"),
  addGuestStatus: $("addGuestStatus"),
  pendingListCount: $("pendingListCount"),
  pendingList: $("pendingList"),
  guestFilters: $("guestFilters"),
  filterCountAll: $("filterCountAll"),
  filterCountAdult: $("filterCountAdult"),
  filterCountKid: $("filterCountKid"),
  guestSearch: $("guestSearch"),
  guestList: $("guestList"),
  testDrawButton: $("testDrawButton"),
  undoDrawButton: $("undoDrawButton"),
  resetRoundButton: $("resetRoundButton"),
  drawRoundLabel: $("drawRoundLabel"),
  drawRoundCount: $("drawRoundCount"),
  drawsSealedMeta: $("drawsSealedMeta"),
  drawList: $("drawList"),
  restoreInput: $("restoreInput"),
  pastRounds: $("pastRounds"),
  settingsForm: $("settingsForm"),
  eventTitleInput: $("eventTitleInput"),
  welcomeTextInput: $("welcomeTextInput"),
  maxGuestsInput: $("maxGuestsInput"),
  saveSettingsButton: $("saveSettingsButton"),
  settingsStatus: $("settingsStatus"),
  newEventButton: $("newEventButton"),
  joinDialog: $("joinDialog"),
  dialogQr: $("dialogQr"),
  dialogJoinUrl: $("dialogJoinUrl"),
  dialogCopyJoinButton: $("dialogCopyJoinButton"),
  dialogOpenJoinButton: $("dialogOpenJoinButton"),
  renameDialog: $("renameDialog"),
  renameForm: $("renameForm"),
  renameInput: $("renameInput"),
  renameGroupPicker: $("renameGroupPicker"),
  renameWishlistInput: $("renameWishlistInput"),
  renameWishlistCount: $("renameWishlistCount"),
  renameCancelButton: $("renameCancelButton"),
  renameStatus: $("renameStatus"),
  confirmDialog: $("confirmDialog"),
  confirmKicker: $("confirmKicker"),
  confirmTitle: $("confirmTitle"),
  confirmCopy: $("confirmCopy"),
  confirmTypingWrap: $("confirmTypingWrap"),
  confirmPhrase: $("confirmPhrase"),
  confirmTypingInput: $("confirmTypingInput"),
  confirmCancelButton: $("confirmCancelButton"),
  confirmActionButton: $("confirmActionButton"),
  testDialog: $("testDialog"),
  testWheelFrame: $("testWheelFrame"),
  testWheel: $("testWheel"),
  testWheelSvg: $("testWheelSvg"),
  testWheelLights: $("testWheelLights"),
  testResult: $("testResult"),
  testSpinButton: $("testSpinButton"),
  liveRegion: $("liveRegion"),
};

const app = {
  state: null,
  view: "overview",
  loggedIn: false,
  search: "",
  groupFilter: "all",
  loginBusy: false,
  idleTimer: 0,
  idleAt: 0,
  pollTimer: 0,
  refreshTimer: 0,
  mutationSeq: 0,
  events: null,
  toastTimer: 0,
  renameId: null,
  confirmResolve: null,
  testRenderedCount: -1,
  testRotation: 0,
  testToken: 0,
  testCancel: null,
  joinUrl: "",
};

const IDLE_LIMIT = 30 * 60 * 1000;
const VIEWS = new Set(["overview", "guests", "draws", "settings"]);
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/* ---------------------------------- API ---------------------------------- */

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers,
  });

  let data = null;
  try {
    data = await response.json();
  } catch (error) {
    data = null;
  }

  if (!response.ok) {
    const requestError = new Error(data?.message || "The request could not be completed.");
    requestError.status = response.status;
    requestError.code = data?.error || "request_failed";
    requestError.data = data;
    if (requestError.code === "storage_unavailable" && app.loggedIn) {
      els.syncChip.textContent = "Database offline";
      els.syncChip.className = "status-chip is-warn";
    }
    throw requestError;
  }

  return data;
}

function isAuthError(error) {
  return error && (error.status === 401 || error.code === "admin_required");
}

/* --------------------------------- Helpers -------------------------------- */

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined && text !== null) element.textContent = text;
  return element;
}

function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function groupLabel(group) {
  return group === "kid" ? "Kids" : "Adults";
}

function groupBadge(group) {
  return node(
    "span",
    `group-badge${group === "kid" ? " group-badge--kid" : ""}`,
    groupLabel(group)
  );
}

function groupFromPicker(picker) {
  const checked = picker?.querySelector('input[name]:checked');
  return checked?.value === "kid" ? "kid" : "adult";
}

function setPickerGroup(picker, group) {
  if (!picker) return;
  const value = group === "kid" ? "kid" : "adult";
  const input = picker.querySelector(`input[value="${value}"]`);
  if (input) input.checked = true;
}

function setInlineStatus(element, message, tone = "") {
  if (!element) return;
  element.textContent = message || "";
  element.className = `inline-status${tone ? ` is-${tone}` : ""}`;
}

function setLoginStatus(message, tone = "") {
  els.loginStatus.textContent = message || "";
  els.loginStatus.className = `login-card__status${tone ? ` is-${tone}` : ""}`;
}

function toast(message, tone = "success") {
  window.clearTimeout(app.toastTimer);
  els.adminToast.textContent = message;
  els.adminToast.className = `admin-toast is-${tone}`;
  els.adminToast.hidden = false;
  els.liveRegion.textContent = message;
  app.toastTimer = window.setTimeout(() => {
    els.adminToast.hidden = true;
  }, tone === "error" ? 6500 : 4200);
}

function closeOpenDialogs() {
  for (const dialog of document.querySelectorAll("dialog[open]")) {
    if (dialog === els.confirmDialog) settleConfirm(false);
    else dialog.close();
  }
}

function emptyState(title, copy) {
  const wrap = node("div", "empty-state");
  wrap.append(node("span", "empty-state__mark", "✦"), node("strong", "", title), node("p", "", copy));
  return wrap;
}

/* ------------------------------- Join code -------------------------------- */

function effectiveJoinUrl(state) {
  const host = window.location.hostname;
  const localHost = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  if (!localHost) return `${window.location.origin}/`;
  return state?.joinUrl || `${window.location.origin}/`;
}

function qrImage(url) {
  if (typeof window.qrcode !== "function") {
    throw new Error("The local QR library did not load.");
  }
  const qr = window.qrcode(0, "M");
  qr.addData(url);
  qr.make();
  return qr.createDataURL(8, 8);
}

function renderQr(container, url, force = false) {
  if (!container) return;
  if (!force && container.dataset.url === url && container.childElementCount) return;
  container.dataset.url = url;
  container.replaceChildren();

  try {
    const img = new Image();
    img.src = qrImage(url);
    img.alt = `QR code to join at ${url}`;
    img.width = 240;
    img.height = 240;
    img.className = "qr-image";
    container.append(img);
  } catch (error) {
    container.dataset.url = "";
    container.append(node("p", "qr-error", "QR unavailable — use the link instead."));
  }
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const area = node("textarea", "copy-helper");
      area.value = text;
      area.setAttribute("readonly", "");
      document.body.append(area);
      area.select();
      const copied = document.execCommand("copy");
      area.remove();
      if (!copied) throw new Error("Copy was blocked.");
    }
    toast("Join link copied.");
    return true;
  } catch (error) {
    toast("Copy was blocked. Select the link and copy it manually.", "error");
    return false;
  }
}

/* -------------------------------- Rendering ------------------------------- */

function render() {
  const state = app.state;
  if (!state || !app.loggedIn) return;

  document.title = `${state.settings.eventTitle || "The Christmas Spin"} · Host`;

  els.roundLabel.textContent = state.round;
  els.eventTitle.textContent = state.settings.eventTitle || "The Christmas Spin";
  els.navGuestCount.textContent = state.stats.totalGuests;
  els.navDrawCount.textContent = state.stats.played;

  els.checkInChip.textContent = state.settings.checkInOpen ? "Check-in open" : "Check-in locked";
  els.checkInChip.className = `status-chip${state.settings.checkInOpen ? " is-live" : ""}`;
  els.wheelChip.textContent = state.settings.wheelLocked ? "Wheel locked" : "Wheel live";
  els.wheelChip.className = `status-chip${state.settings.wheelLocked ? " is-warn" : " is-live"}`;
  els.syncChip.textContent = state.settings.wheelLocked ? "Draw paused" : "Supabase connected";

  const total = state.stats.totalGuests;
  const played = state.stats.played;
  const remaining = state.stats.remaining;
  const percent = total > 0 ? Math.min(100, Math.round((played / total) * 100)) : 0;

  els.statGuests.textContent = total;
  els.statGuestsHint.textContent = total
    ? `Limit is ${state.settings.maxGuests}`
    : state.settings.checkInOpen
      ? "Waiting for requests"
      : state.settings.selfRegistration
        ? "Open check-in to begin"
        : "Add guests to begin";
  els.statCheckedIn.textContent = state.stats.checkedIn;
  els.statPlayed.textContent = played;
  els.statPlayedHint.textContent = `${played} of ${total} guests`;
  els.statRemaining.textContent = remaining;

  els.progressMeta.textContent = `${played} / ${total}`;
  els.progressFill.style.width = `${percent}%`;
  if (!total) {
    els.progressCopy.textContent = state.settings.checkInOpen
      ? "Check-in is open. Waiting for the first guest."
      : "Open check-in when the room is ready.";
  } else if (state.stats.allPlayed) {
    els.progressCopy.textContent = "Every guest has a match. Start a new round for another game.";
  } else if (!played) {
    els.progressCopy.textContent = "No names have been drawn yet.";
  } else {
    els.progressCopy.textContent = `${plural(remaining, "sealed name")} still waiting in the wheel.`;
  }

  els.setupBanner.hidden = total > 0;
  if (!total) {
    if (state.settings.checkInOpen) {
      els.setupTitle.textContent = "Waiting for the first guest";
      els.setupCopy.textContent =
        "Share the QR code. Guests can request a place; approve them from Join requests.";
      els.setupAction.textContent = "View requests";
      els.setupAction.dataset.action = "guests";
    } else if (state.settings.selfRegistration) {
      els.setupTitle.textContent = "Open the doors";
      els.setupCopy.textContent =
        "Open check-in and share the QR code. Guests request a place with an optional wishlist, and you approve them.";
      els.setupAction.textContent = "Open check-in";
      els.setupAction.dataset.action = "open-check-in";
    } else {
      els.setupTitle.textContent = "Add your guests first";
      els.setupCopy.textContent = "Paste the guest list, then open check-in when the room is ready.";
      els.setupAction.textContent = "Go to guests";
      els.setupAction.dataset.action = "guests";
    }
  }

  const joinUrl = effectiveJoinUrl(state);
  if (joinUrl !== app.joinUrl) {
    app.joinUrl = joinUrl;
    els.overviewQr.dataset.url = "";
    els.dialogQr.dataset.url = "";
  }
  els.joinUrl.textContent = joinUrl;
  els.openJoinButton.href = joinUrl;
  els.dialogJoinUrl.textContent = joinUrl;
  els.dialogOpenJoinButton.href = joinUrl;
  renderQr(els.overviewQr, joinUrl);
  renderQr(els.dialogQr, joinUrl);

  if (/\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(joinUrl)) {
    els.joinNote.textContent = "Set APP_URL to your deployed address so phones can join.";
    els.joinNote.classList.add("is-warning");
  } else {
    els.joinNote.textContent = "Works on any phone with the link. Use a shared tablet or personal phones.";
    els.joinNote.classList.remove("is-warning");
  }

  els.checkInToggle.textContent = state.settings.checkInOpen ? "Close check-in" : "Open check-in";
  const needsGuests = total < 2 && !state.settings.selfRegistration;
  els.checkInToggle.disabled = !state.settings.checkInOpen && needsGuests;
  els.checkInToggle.title =
    needsGuests && !state.settings.checkInOpen ? "Add at least two guests first." : "";
  els.checkInHint.textContent = state.settings.checkInOpen
    ? "Guests can validate their names and start their turn."
    : state.stats.checkedIn
      ? "Locked. Returning guests can still finish on the shared tablet."
      : state.settings.selfRegistration
        ? "Locked. Open it to accept join requests."
        : "Locked. Nobody can check in yet.";

  els.wheelToggle.textContent = state.settings.wheelLocked ? "Unlock wheel" : "Lock wheel";
  els.wheelHint.textContent = state.settings.wheelLocked
    ? "Spinning is paused for everyone."
    : "Spinning is allowed.";

  for (const input of document.querySelectorAll('[data-binding="selfRegistration"]')) {
    input.checked = state.settings.selfRegistration;
  }
  for (const input of document.querySelectorAll('[data-binding="stageReveal"]')) {
    input.checked = state.settings.stageReveal;
  }

  renderGuestList(state);
  renderGroups(state);
  renderPending(state);
  renderDraws(state);
  renderHistory(state);
  renderSettings(state);

  els.guestLimitHint.textContent = `Up to ${state.settings.maxGuests} guests.`;
  els.maxGuestsInput.max = 60;
}

function guestStatusParts(guest) {
  if (guest.hasPlayed) {
    return {
      badge: `Drew ${guest.drawnName}`,
      tone: "is-success",
      detail: [
        guest.drawnAt ? formatTime(guest.drawnAt) : "",
        guest.drawnByName ? `Their name was drawn by ${guest.drawnByName}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    };
  }
  if (guest.checkedIn) {
    return {
      badge: "Checked in",
      tone: "is-live",
      detail: guest.drawnByName
        ? `Waiting to spin · their name is with ${guest.drawnByName}`
        : "Waiting for their turn",
    };
  }
  return {
    badge: "Not checked in",
    tone: "is-quiet",
    detail: guest.drawnByName ? `Their name is with ${guest.drawnByName}` : "Hasn’t signed in yet",
  };
}

function renderGuestList(state) {
  const query = app.search.trim().toLocaleLowerCase();
  const groupFilter = app.groupFilter === "kid" ? "kid" : app.groupFilter === "adult" ? "adult" : "all";
  const guests = state.guests.filter(
    (guest) =>
      (groupFilter === "all" || guest.group === groupFilter) &&
      (!query || guest.name.toLocaleLowerCase().includes(query))
  );

  els.guestList.replaceChildren();

  if (!state.guests.length) {
    els.guestList.append(
      emptyState("No guests yet", "Add names in the box above, or let guests request to join.")
    );
    return;
  }
  if (!guests.length) {
    els.guestList.append(
      emptyState(
        "No matches",
        query
          ? `No one on the list matches “${app.search.trim()}”.`
          : `There are no ${groupLabel(groupFilter).toLowerCase()} on the list yet.`
      )
    );
    return;
  }

  for (const guest of guests) {
    const row = node("div", "guest-row");
    row.dataset.guestId = guest.id;

    row.append(node("span", "guest-row__number", String(state.guests.indexOf(guest) + 1).padStart(2, "0")));

    const identity = node("div", "guest-row__identity");
    const nameLine = node("div", "guest-row__name");
    nameLine.append(node("strong", "", guest.name), groupBadge(guest.group));
    identity.append(nameLine);
    const added = guest.addedAt ? `Added ${formatDate(guest.addedAt)}` : "";
    const seen = guest.lastSeenAt ? `last seen ${formatTime(guest.lastSeenAt)}` : "";
    identity.append(node("small", "", [added, seen].filter(Boolean).join(" · ")));
    const wishlistPreview = (guest.wishlist || "").replace(/\s+/g, " ").trim();
    identity.append(
      node(
        "small",
        `guest-row__wishlist${wishlistPreview ? "" : " is-empty"}`,
        wishlistPreview
          ? `Wishlist: ${wishlistPreview.length > 80 ? `${wishlistPreview.slice(0, 80)}…` : wishlistPreview}`
          : "No wishlist yet"
      )
    );
    row.append(identity);

    const status = guestStatusParts(guest);
    const statusBox = node("div", "guest-row__status");
    statusBox.append(node("span", `badge ${status.tone}`, status.badge));
    statusBox.append(node("small", "", status.detail));
    row.append(statusBox);

    const actions = node("div", "guest-row__actions");
    if (guest.hasPlayed) {
      const reset = node("button", "text-button text-button--gold", "Reset draw");
      reset.type = "button";
      reset.dataset.action = "reset";
      reset.dataset.id = guest.id;
      actions.append(reset);
    }
    const rename = node("button", "text-button text-button--gold", "Edit");
    rename.type = "button";
    rename.dataset.action = "rename";
    rename.dataset.id = guest.id;
    actions.append(rename);

    const remove = node("button", "text-button text-button--danger", "Remove");
    remove.type = "button";
    remove.dataset.action = "remove";
    remove.dataset.id = guest.id;
    const locked = guest.hasPlayed || guest.drawnByName;
    remove.disabled = Boolean(locked);
    remove.title = locked
      ? "This guest is part of a revealed draw. Reset the round before removing them."
      : "";
    actions.append(remove);
    row.append(actions);

    els.guestList.append(row);
  }
}

function renderGroups(state) {
  const groups = state.groups || {
    adult: { total: 0, played: 0, remaining: 0 },
    kid: { total: 0, played: 0, remaining: 0 },
  };

  els.groupMergeBanner.hidden = !state.merge;
  els.groupMergeText.textContent = state.merge?.message || "";

  els.groupBalance.replaceChildren();
  for (const key of ["adult", "kid"]) {
    const entry = groups[key] || { total: 0, played: 0, remaining: 0 };
    const card = node("div", `group-balance__item${key === "kid" ? " is-kid" : ""}`);
    card.append(node("strong", "", groupLabel(key)));
    card.append(node("span", "group-balance__count", String(entry.total)));
    card.append(
      node("small", "", `${entry.played} drawn · ${entry.remaining} sealed`)
    );
    els.groupBalance.append(card);
  }
  if (state.merge) {
    els.groupBalance.append(node("div", "group-balance__item is-merged", "Combined draw"));
  }

  els.filterCountAll.textContent = state.guests.length;
  els.filterCountAdult.textContent = groups.adult?.total || 0;
  els.filterCountKid.textContent = groups.kid?.total || 0;

  for (const chip of els.guestFilters.querySelectorAll("[data-group-filter]")) {
    const active = chip.dataset.groupFilter === app.groupFilter;
    chip.classList.toggle("is-active", active);
    chip.setAttribute("aria-pressed", String(active));
  }
}

function pendingRow(request) {
  const row = node("div", "pending-row");
  const details = node("div", "pending-row__details");
  const nameLine = node("div", "pending-row__name");
  nameLine.append(node("strong", "", request.name), groupBadge(request.group));
  details.append(nameLine);
  details.append(node("small", "", request.requestedAt ? `Requested ${formatTime(request.requestedAt)}` : "Waiting"));
  if (request.wishlist) {
    const wishlist = node("p", "pending-row__wishlist");
    wishlist.append(node("span", "pending-row__wishlist-label", "Wishlist"));
    wishlist.append(document.createTextNode(request.wishlist));
    details.append(wishlist);
  } else {
    details.append(node("small", "pending-row__wishlist is-empty", "No wishlist"));
  }
  row.append(details);

  const actions = node("div", "button-row");
  const approve = node("button", "btn btn--small btn--gold", "Approve");
  approve.type = "button";
  approve.dataset.pendingAction = "approve";
  approve.dataset.id = request.id;
  const reject = node("button", "btn btn--small btn--quiet", "Reject");
  reject.type = "button";
  reject.dataset.pendingAction = "reject";
  reject.dataset.id = request.id;
  actions.append(approve, reject);
  row.append(actions);
  return row;
}

function renderPending(state) {
  els.pendingCount.textContent = state.pending.length;
  els.pendingListCount.textContent = state.pending.length;

  for (const container of [els.overviewPending, els.pendingList]) {
    container.replaceChildren();
    if (!state.pending.length) {
      container.append(
        emptyState(
          "No requests waiting",
          state.settings.selfRegistration
            ? "New guests can request a place from the check-in card."
            : "Turn on self-registration to let new guests request a place."
        )
      );
      continue;
    }
    const visible = container === els.overviewPending ? state.pending.slice(0, 4) : state.pending;
    for (const request of visible) container.append(pendingRow(request));
    if (container === els.overviewPending && state.pending.length > 4) {
      const more = node("button", "text-button text-button--gold pending-more", `View all ${state.pending.length} requests`);
      more.type = "button";
      more.dataset.gotoView = "guests";
      container.append(more);
    }
  }
}

function drawRow(draw, index) {
  const row = node("div", "draw-row");
  row.append(node("span", "draw-row__number", String(index + 1).padStart(2, "0")));

  const pair = node("div", "draw-row__pair");
  const giver = node("span", "draw-row__person");
  giver.append(node("strong", "", draw.spinnerName), groupBadge(draw.spinnerGroup));
  pair.append(giver);
  pair.append(node("span", "draw-row__arrow", "gives to"));
  const recipient = node("span", "draw-row__person");
  recipient.append(node("strong", "draw-row__recipient", draw.recipientName));
  recipient.append(groupBadge(draw.recipientGroup));
  pair.append(recipient);
  row.append(pair);

  const meta = node("div", "draw-row__meta");
  meta.append(node("span", "", formatTime(draw.at)));
  meta.append(node("small", "", `Round ${draw.round || app.state?.round || 1}`));
  row.append(meta);
  return row;
}

function renderDraws(state) {
  els.drawRoundLabel.textContent = state.round;
  els.drawRoundCount.textContent = state.draws.length;
  els.drawsSealedMeta.textContent = `${state.stats.remaining} sealed`;
  els.drawList.replaceChildren();

  if (!state.draws.length) {
    els.drawList.append(
      emptyState("No draws yet", "Once guests start spinning, every completed match appears here.")
    );
  } else {
    state.draws.forEach((draw, index) => els.drawList.append(drawRow(draw, index)));
  }

  els.overviewDraws.replaceChildren();
  if (!state.draws.length) {
    els.overviewDraws.append(emptyState("The wheel is ready", "The first completed draw will appear here."));
  } else {
    for (const draw of state.draws.slice(-4).reverse()) {
      const row = node("div", "mini-draw");
      const text = node("div");
      text.append(node("strong", "", `${draw.spinnerName} → ${draw.recipientName}`));
      text.append(node("small", "", formatTime(draw.at)));
      row.append(text);
      els.overviewDraws.append(row);
    }
  }

  els.undoDrawButton.disabled = !state.draws.length;
}

function renderHistory(state) {
  els.pastRounds.replaceChildren();
  if (!state.pastRounds.length) {
    els.pastRounds.append(emptyState("No past rounds", "Resetting the round keeps its draws here for the record."));
    return;
  }

  for (const round of [...state.pastRounds].reverse()) {
    const details = node("details", "round-history");
    const summary = node("summary");
    const label = node("span");
    label.append(node("strong", "", `Round ${round.round}`));
    label.append(node("small", "", `${plural(round.draws.length, "draw")} · reset ${formatDate(round.resetAt)}`));
    summary.append(label, node("span", "round-history__chevron", "⌄"));
    details.append(summary);

    const list = node("div", "round-history__draws");
    for (const draw of round.draws) {
      const row = node("div", "history-draw");
      row.append(node("span", "", draw.spinnerName));
      row.append(node("span", "history-draw__arrow", "→"));
      row.append(node("strong", "", draw.recipientName));
      row.append(node("small", "", formatTime(draw.at)));
      list.append(row);
    }
    details.append(list);
    els.pastRounds.append(details);
  }
}

function renderSettings(state) {
  const active = document.activeElement;
  const settings = state.settings;

  if (active !== els.eventTitleInput) els.eventTitleInput.value = settings.eventTitle || "";
  if (active !== els.welcomeTextInput) els.welcomeTextInput.value = settings.welcomeText || "";
  if (active !== els.maxGuestsInput) els.maxGuestsInput.value = settings.maxGuests;
}

/* -------------------------------- Views ----------------------------------- */

function setView(view, { updateHash = true } = {}) {
  if (!VIEWS.has(view)) view = "overview";
  app.view = view;

  for (const panel of document.querySelectorAll("[data-panel]")) {
    panel.hidden = panel.dataset.panel !== view;
  }
  for (const button of els.adminNav.querySelectorAll("[data-view]")) {
    const active = button.dataset.view === view;
    button.classList.toggle("is-active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  if (updateHash) {
    history.replaceState(null, "", `${location.pathname}#${view}`);
  }
  window.scrollTo({ top: 0, behavior: reducedMotion.matches ? "auto" : "smooth" });
}

/* -------------------------------- Login ----------------------------------- */

function showLogin(message = "", tone = "") {
  app.loggedIn = false;
  app.state = null;
  closeOpenDialogs();
  stopIdleTimer();
  stopLiveUpdates();
  window.clearTimeout(app.toastTimer);
  els.adminToast.hidden = true;
  els.adminApp.hidden = true;
  els.loginView.hidden = false;
  els.passwordInput.value = "";
  els.loginButton.disabled = false;
  setLoginStatus(message, tone);
  document.title = "Host Console · The Christmas Spin";
  window.setTimeout(() => els.passwordInput.focus({ preventScroll: true }), 60);
}

async function enterConsole(state) {
  app.state = state;
  app.loggedIn = true;
  els.loginView.hidden = true;
  els.adminApp.hidden = false;
  els.passwordInput.value = "";
  setLoginStatus("");
  render();
  startIdleTimer();
  startLiveUpdates();
  window.setTimeout(() => {
    const hashView = location.hash.replace("#", "");
    setView(VIEWS.has(hashView) ? hashView : app.view, { updateHash: false });
  }, 0);
}

async function handleLogin(event) {
  event.preventDefault();
  if (app.loginBusy) return;

  const password = els.passwordInput.value;
  if (!password) {
    setLoginStatus("Type the host password.", "error");
    els.passwordInput.focus();
    return;
  }

  app.loginBusy = true;
  els.loginButton.disabled = true;
  setLoginStatus("Checking…");

  try {
    await api("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ password }),
    });
    const state = await api("/api/admin/state");
    await enterConsole(state);
    toast("Host console unlocked.");
  } catch (error) {
    if (error.status === 401) {
      setLoginStatus("That password isn’t right.", "error");
    } else if (error.status === 429) {
      setLoginStatus(error.message || "Too many attempts. Wait a few minutes.", "error");
    } else {
      setLoginStatus(error.message || "The console could not sign in.", "error");
    }
    els.passwordInput.select();
  } finally {
    app.loginBusy = false;
    els.loginButton.disabled = false;
  }
}

async function logout(message = "Signed out.") {
  if (!app.loggedIn) {
    showLogin(message);
    return;
  }
  app.loggedIn = false;
  try {
    await api("/api/admin/logout", { method: "POST" });
  } catch (error) {
    // The local console still signs out even if the request fails.
  }
  showLogin(message);
}

/* ------------------------------ Refresh / live ---------------------------- */

async function refreshState(silent = false) {
  if (!app.loggedIn) return;
  const sequence = app.mutationSeq;
  try {
    const state = await api("/api/admin/state");
    // A mutation finished while this refresh was in flight; its state is newer.
    if (sequence !== app.mutationSeq) return;
    app.state = state;
    render();
  } catch (error) {
    if (isAuthError(error)) {
      showLogin("Your host session ended. Sign in again.", "error");
      return;
    }
    if (!silent) toast(error.message || "Could not refresh the console.", "error");
  }
}

function startLiveUpdates() {
  stopLiveUpdates();
  app.pollTimer = window.setInterval(() => {
    if (!app.loggedIn || document.hidden) return;
    if (document.querySelector("dialog[open]")) return;
    refreshState(true);
  }, 5000);
}

function stopLiveUpdates() {
  window.clearTimeout(app.refreshTimer);
  window.clearInterval(app.pollTimer);
  app.pollTimer = 0;
}

/* ------------------------------- Idle lock -------------------------------- */

function startIdleTimer() {
  stopIdleTimer();
  app.idleAt = Date.now();
  app.idleTimer = window.setInterval(() => {
    if (!app.loggedIn) return;
    if (Date.now() - app.idleAt >= IDLE_LIMIT) {
      logout("Signed out after 30 minutes idle.");
    }
  }, 20000);
}

function stopIdleTimer() {
  window.clearInterval(app.idleTimer);
  app.idleTimer = 0;
}

function noteActivity() {
  if (app.loggedIn) app.idleAt = Date.now();
}

/* ------------------------------ Confirmation ------------------------------ */

function settleConfirm(value) {
  const resolve = app.confirmResolve;
  app.confirmResolve = null;
  if (els.confirmDialog.open) els.confirmDialog.close(value ? "confirm" : "cancel");
  if (resolve) resolve(value);
}

function confirmAction({
  kicker = "Please confirm",
  title,
  copy,
  confirmLabel = "Confirm",
  danger = true,
  typed = "",
}) {
  if (app.confirmResolve) settleConfirm(false);

  els.confirmKicker.textContent = kicker;
  els.confirmTitle.textContent = title;
  els.confirmCopy.textContent = copy;
  els.confirmActionButton.textContent = confirmLabel;
  els.confirmActionButton.className = `btn ${danger ? "btn--danger" : "btn--gold"}`;
  els.confirmTypingWrap.hidden = !typed;
  els.confirmPhrase.textContent = typed;
  els.confirmTypingInput.value = "";
  els.confirmActionButton.disabled = Boolean(typed);

  if (typed) {
    window.setTimeout(() => els.confirmTypingInput.focus(), 30);
  } else {
    window.setTimeout(() => els.confirmActionButton.focus(), 30);
  }

  return new Promise((resolve) => {
    app.confirmResolve = resolve;
    els.confirmDialog.showModal();
  });
}

/* -------------------------------- Actions --------------------------------- */

async function toggleCheckIn() {
  const state = app.state;
  if (!state) return;

  if (state.settings.checkInOpen) {
    const okay = await confirmAction({
      kicker: "Close check-in",
      title: "Lock the door?",
      copy:
        "Guests who already checked in can still finish on the shared tablet, but nobody new can sign in until you reopen it.",
      confirmLabel: "Close check-in",
      danger: false,
    });
    if (!okay) return;
  }

  els.checkInToggle.disabled = true;
  try {
    const data = await api("/api/admin/check-in", {
      method: "POST",
      body: JSON.stringify({ open: !state.settings.checkInOpen }),
    });
    applyMutationState(data);
    toast(data.state.settings.checkInOpen ? "Check-in is open." : "Check-in is locked.");
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    toast(error.message, "error");
  } finally {
    els.checkInToggle.disabled = false;
    if (app.state) render();
  }
}

async function toggleWheel() {
  const state = app.state;
  if (!state) return;
  els.wheelToggle.disabled = true;
  try {
    const data = await api("/api/admin/wheel-lock", {
      method: "POST",
      body: JSON.stringify({ locked: !state.settings.wheelLocked }),
    });
    applyMutationState(data);
    toast(data.state.settings.wheelLocked ? "The wheel is locked." : "The wheel is live.");
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    toast(error.message, "error");
  } finally {
    els.wheelToggle.disabled = false;
    if (app.state) render();
  }
}

function applyMutationState(data) {
  app.mutationSeq += 1;
  if (data?.state) {
    app.state = data.state;
    render();
  }
}

async function handleBindingChange(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.dataset.binding) return;
  const key = input.dataset.binding;
  const value = input.checked;
  input.disabled = true;
  try {
    const data = await api("/api/admin/settings", {
      method: "POST",
      body: JSON.stringify({ [key]: value }),
    });
    applyMutationState(data);
    toast(
      key === "selfRegistration"
        ? value
          ? "Self-registration is on."
          : "Self-registration is off."
        : value
          ? "The stage will reveal matches."
          : "Stage reveal is off. Matches stay private."
    );
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    toast(error.message, "error");
    if (app.state) render();
  } finally {
    input.disabled = false;
  }
}

async function handleAddGuests(event) {
  event.preventDefault();
  const names = els.guestNamesInput.value
    .split(/\r?\n/)
    .map((name) => name.trim())
    .filter(Boolean);
  if (!names.length) {
    setInlineStatus(els.addGuestStatus, "Type at least one name.", "error");
    els.guestNamesInput.focus();
    return;
  }

  els.addGuestButton.disabled = true;
  setInlineStatus(els.addGuestStatus, "Adding…");
  try {
    const data = await api("/api/admin/guests", {
      method: "POST",
      body: JSON.stringify({ names, group: groupFromPicker(els.addGuestGroupPicker) }),
    });
    applyMutationState(data);

    const parts = [];
    if (data.added) parts.push(`${plural(data.added, "guest")} added`);
    if (data.skipped) parts.push(`${data.skipped} already on the list`);
    if (data.duplicates) parts.push(`${plural(data.duplicates, "duplicate")} in the pasted list`);
    if (data.overflow) parts.push(`${data.overflow} over the limit`);
    if (data.tooLong) parts.push(`${data.tooLong} too long`);
    const message = parts.length ? `${parts.join(" · ")}.` : "No new names were added.";
    setInlineStatus(els.addGuestStatus, message, data.added ? "success" : "error");
    if (data.added) {
      els.guestNamesInput.value = "";
      els.guestNamesInput.focus();
      toast(`${plural(data.added, "guest")} added to the list.`);
    }
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    setInlineStatus(els.addGuestStatus, error.message, "error");
  } finally {
    els.addGuestButton.disabled = false;
  }
}

async function handleSettingsSave(event) {
  event.preventDefault();
  const maxGuests = Number(els.maxGuestsInput.value);
  if (!Number.isInteger(maxGuests) || maxGuests < 2 || maxGuests > 60) {
    setInlineStatus(els.settingsStatus, "The guest limit must be between 2 and 60.", "error");
    els.maxGuestsInput.focus();
    return;
  }

  els.saveSettingsButton.disabled = true;
  setInlineStatus(els.settingsStatus, "Saving…");
  try {
    const data = await api("/api/admin/settings", {
      method: "POST",
      body: JSON.stringify({
        eventTitle: els.eventTitleInput.value,
        welcomeText: els.welcomeTextInput.value,
        maxGuests,
      }),
    });
    applyMutationState(data);
    setInlineStatus(els.settingsStatus, "Saved to data.json.", "success");
    toast("Party details saved.");
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    setInlineStatus(els.settingsStatus, error.message, "error");
  } finally {
    els.saveSettingsButton.disabled = false;
  }
}

async function approvePending(id, action, button) {
  button.disabled = true;
  try {
    const data = await api(`/api/admin/pending/${encodeURIComponent(id)}/${action}`, {
      method: "POST",
    });
    applyMutationState(data);
    toast(action === "approve" ? "Guest approved." : "Request rejected.");
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    toast(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

function findGuest(id) {
  return app.state?.guests.find((guest) => guest.id === id) || null;
}

async function renameGuest(event) {
  event.preventDefault();
  if (!app.renameId) return;
  const name = els.renameInput.value.trim();
  if (!name) {
    setInlineStatus(els.renameStatus, "The name cannot be empty.", "error");
    return;
  }

  const button = els.renameForm.querySelector('button[type="submit"]');
  button.disabled = true;
  setInlineStatus(els.renameStatus, "Saving…");
  try {
    const data = await api(`/api/admin/guests/${encodeURIComponent(app.renameId)}`, {
      method: "PATCH",
      body: JSON.stringify({
        name,
        group: groupFromPicker(els.renameGroupPicker),
        wishlist: els.renameWishlistInput.value,
      }),
    });
    applyMutationState(data);
    els.renameDialog.close();
    toast("Guest updated.");
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    setInlineStatus(els.renameStatus, error.message, "error");
  } finally {
    button.disabled = false;
  }
}

function openRename(guest) {
  app.renameId = guest.id;
  els.renameInput.value = guest.name;
  setPickerGroup(els.renameGroupPicker, guest.group);
  els.renameWishlistInput.value = guest.wishlist || "";
  els.renameWishlistCount.textContent = `${els.renameWishlistInput.value.length} / 500`;
  setInlineStatus(els.renameStatus, "");
  els.renameDialog.showModal();
  window.setTimeout(() => {
    els.renameInput.focus();
    els.renameInput.select();
  }, 30);
}

function openJoinDialog() {
  if (app.state) {
    const url = effectiveJoinUrl(app.state);
    renderQr(els.dialogQr, url, true);
    els.dialogJoinUrl.textContent = url;
  }
  els.joinDialog.showModal();
}

/* ------------------------------- Test draw -------------------------------- */

function renderTestWheel(count) {
  const safe = Math.max(1, Number(count) || 6);
  if (safe !== app.testRenderedCount) {
    app.testRenderedCount = safe;
    els.testWheelSvg.innerHTML = window.wheelMarkup(safe);
  }
  window.buildLights(els.testWheelLights, 24);
  els.testWheel.style.setProperty("--rotation", `${app.testRotation}deg`);
}

function animateTestWheel(count, winnerIndex) {
  return new Promise((resolve) => {
    const total = Math.max(1, count);
    const step = 360 / total;
    const targetMod = (360 - (((winnerIndex + 0.5) * step) % 360)) % 360;
    const currentMod = ((app.testRotation % 360) + 360) % 360;
    const delta = (targetMod - currentMod + 360) % 360;
    const reduced = reducedMotion.matches;
    const turns = reduced ? 1 : 3 + Math.floor(Math.random() * 2);
    const startRotation = app.testRotation;
    const endRotation = startRotation + turns * 360 + delta;
    const duration = reduced ? 500 : 3300;
    const start = performance.now();
    const token = ++app.testToken;
    let frame = 0;
    let settled = false;

    const finish = (completed) => {
      if (settled) return;
      settled = true;
      app.testCancel = null;
      resolve(completed);
    };

    const tick = (now) => {
      if (token !== app.testToken) {
        finish(false);
        return;
      }
      const progress = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 4);
      const value = startRotation + (endRotation - startRotation) * eased;
      app.testRotation = value;
      els.testWheel.style.setProperty("--rotation", `${value}deg`);
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
        return;
      }
      app.testRotation = endRotation % 360;
      els.testWheel.style.setProperty("--rotation", `${app.testRotation}deg`);
      finish(true);
    };

    app.testCancel = () => {
      cancelAnimationFrame(frame);
      app.testToken += 1;
      finish(false);
    };
    frame = requestAnimationFrame(tick);
  });
}

async function runTestDraw() {
  if (!app.loggedIn) return;
  els.testSpinButton.disabled = true;
  els.testResult.textContent = "Spinning the demo…";
  els.liveRegion.textContent = "Spinning the demo wheel.";
  try {
    const result = await api("/api/admin/test-draw", { method: "POST" });
    if (!els.testDialog.open) return;
    renderTestWheel(result.wheelCount);
    const completed = await animateTestWheel(result.wheelCount, result.winnerIndex);
    if (!completed) return;
    els.testResult.textContent = `${result.winnerName} is the demo match. Nothing real was touched.`;
    els.liveRegion.textContent = `Demo draw: ${result.winnerName}.`;
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    els.testResult.textContent = error.message;
  } finally {
    els.testSpinButton.disabled = false;
  }
}

/* --------------------------- Destructive actions -------------------------- */

async function undoLastDraw() {
  if (!app.state?.draws?.length) {
    toast("There are no draws to undo.", "error");
    return;
  }
  const last = app.state.draws[app.state.draws.length - 1];
  const okay = await confirmAction({
    kicker: "Undo last draw",
    title: `Undo ${last.spinnerName} → ${last.recipientName}?`,
    copy:
      "That guest becomes eligible again and their hidden match is re-dealt. Completed results above stay unchanged.",
    confirmLabel: "Undo draw",
  });
  if (!okay) return;

  try {
    const data = await api("/api/admin/draws/undo", { method: "POST" });
    applyMutationState(data);
    toast(`Undid ${data.removed.spinnerName} → ${data.removed.recipientName}.`);
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    toast(error.message, "error");
  }
}

async function resetRound() {
  const okay = await confirmAction({
    kicker: "New round",
    title: "Reset the wheel for everyone?",
    copy:
      "All completed draws move to history. Every guest becomes eligible for a fresh hidden match, and a backup of data.json is written first.",
    confirmLabel: "Reset round",
  });
  if (!okay) return;

  try {
    const data = await api("/api/admin/round/reset", { method: "POST" });
    applyMutationState(data);
    toast("A fresh round is ready.");
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    toast(error.message, "error");
  }
}

async function removeGuest(guest) {
  const okay = await confirmAction({
    kicker: "Remove guest",
    title: `Remove ${guest.name}?`,
    copy: "They will no longer be able to check in or join this round. This cannot be undone.",
    confirmLabel: "Remove guest",
  });
  if (!okay) return;

  try {
    const data = await api(`/api/admin/guests/${encodeURIComponent(guest.id)}`, {
      method: "DELETE",
    });
    applyMutationState(data);
    toast(`${guest.name} removed from the list.`);
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    toast(error.message, "error");
  }
}

async function resetGuestDraw(guest) {
  const okay = await confirmAction({
    kicker: "Reset guest",
    title: `Reset ${guest.name}’s draw?`,
    copy:
      "Their completed result is removed and they can spin again. Other guests keep their revealed matches.",
    confirmLabel: "Reset draw",
  });
  if (!okay) return;

  try {
    const data = await api(`/api/admin/guests/${encodeURIComponent(guest.id)}/reset`, {
      method: "POST",
    });
    applyMutationState(data);
    toast(`${guest.name} can spin again.`);
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    toast(error.message, "error");
  }
}

async function startNewEvent() {
  const okay = await confirmAction({
    kicker: "Danger zone",
    title: "Clear this party completely?",
    copy:
      "Every guest, draw, request, and past round is removed. A backup file is written to the server folder first.",
    confirmLabel: "Start new event",
    typed: "NEW EVENT",
  });
  if (!okay) return;

  try {
    const data = await api("/api/admin/new-event", { method: "POST" });
    applyMutationState(data);
    setView("overview");
    toast("A clean event is ready. Add the new guest list.");
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    toast(error.message, "error");
  }
}

async function restoreBackup(file) {
  if (!file) return;

  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch (error) {
    toast("That file isn’t valid JSON.", "error");
    els.restoreInput.value = "";
    return;
  }

  if (!parsed || !Array.isArray(parsed.guests)) {
    toast("That doesn’t look like a Christmas Spin backup.", "error");
    els.restoreInput.value = "";
    return;
  }

  const okay = await confirmAction({
    kicker: "Restore backup",
    title: "Replace this party with the backup?",
    copy: `The file contains ${plural(parsed.guests.length, "guest")} and ${
      Array.isArray(parsed.draws) ? plural(parsed.draws.length, "current draw") : "no current draws"
    }. The current data will be replaced.`,
    confirmLabel: "Restore backup",
    danger: false,
  });
  if (!okay) {
    els.restoreInput.value = "";
    return;
  }

  try {
    const data = await api("/api/admin/import", {
      method: "POST",
      body: JSON.stringify(parsed),
    });
    applyMutationState(data);
    toast("Backup restored. Hidden matches were re-dealt safely.");
  } catch (error) {
    if (isAuthError(error)) return showLogin("Your host session ended. Sign in again.", "error");
    toast(error.message, "error");
  } finally {
    els.restoreInput.value = "";
  }
}

/* -------------------------------- Events ---------------------------------- */

function handleGuestListClick(event) {
  const button = event.target instanceof Element ? event.target.closest("button[data-action]") : null;
  if (!button) return;
  const guest = findGuest(button.dataset.id);
  if (!guest) return;

  if (button.dataset.action === "rename") openRename(guest);
  else if (button.dataset.action === "remove") removeGuest(guest);
  else if (button.dataset.action === "reset") resetGuestDraw(guest);
}

function handlePendingClick(event) {
  const button =
    event.target instanceof Element ? event.target.closest("button[data-pending-action]") : null;
  if (!button) return;
  approvePending(button.dataset.id, button.dataset.pendingAction, button);
}

function bindEvents() {
  els.loginForm.addEventListener("submit", handleLogin);
  els.logoutButton.addEventListener("click", () => logout("Signed out."));
  els.checkInToggle.addEventListener("click", toggleCheckIn);
  els.wheelToggle.addEventListener("click", toggleWheel);
  els.joinCodeButton.addEventListener("click", openJoinDialog);
  els.copyJoinButton.addEventListener("click", () => copyText(effectiveJoinUrl(app.state)));
  els.dialogCopyJoinButton.addEventListener("click", () => copyText(effectiveJoinUrl(app.state)));
  els.refreshQrButton.addEventListener("click", () => {
    renderQr(els.overviewQr, effectiveJoinUrl(app.state), true);
    toast("Join code refreshed.");
  });
  els.setupAction.addEventListener("click", () => {
    if (els.setupAction.dataset.action === "open-check-in") {
      toggleCheckIn();
      return;
    }
    setView("guests");
  });
  els.guestsRefreshButton.addEventListener("click", () => refreshState(false));
  els.addGuestForm.addEventListener("submit", handleAddGuests);
  els.settingsForm.addEventListener("submit", handleSettingsSave);
  els.guestList.addEventListener("click", handleGuestListClick);
  els.overviewPending.addEventListener("click", handlePendingClick);
  els.pendingList.addEventListener("click", handlePendingClick);
  els.guestSearch.addEventListener("input", () => {
    app.search = els.guestSearch.value;
    if (app.state) renderGuestList(app.state);
  });
  els.guestFilters.addEventListener("click", (event) => {
    const chip = event.target instanceof Element ? event.target.closest("[data-group-filter]") : null;
    if (!chip) return;
    app.groupFilter = chip.dataset.groupFilter;
    if (app.state) renderGroups(app.state);
    if (app.state) renderGuestList(app.state);
  });
  els.testDrawButton.addEventListener("click", () => {
    renderTestWheel(6);
    els.testResult.textContent = "Ready when you are.";
    els.testDialog.showModal();
  });
  els.testSpinButton.addEventListener("click", runTestDraw);
  els.undoDrawButton.addEventListener("click", undoLastDraw);
  els.resetRoundButton.addEventListener("click", resetRound);
  els.newEventButton.addEventListener("click", startNewEvent);
  els.restoreInput.addEventListener("change", () => restoreBackup(els.restoreInput.files?.[0]));
  els.renameForm.addEventListener("submit", renameGuest);
  els.renameCancelButton.addEventListener("click", () => els.renameDialog.close());
  els.renameWishlistInput.addEventListener("input", () => {
    els.renameWishlistCount.textContent = `${els.renameWishlistInput.value.length} / 500`;
  });

  for (const input of document.querySelectorAll("[data-binding]")) {
    input.addEventListener("change", handleBindingChange);
  }

  for (const button of els.adminNav.querySelectorAll("[data-view]")) {
    button.addEventListener("click", () => setView(button.dataset.view));
  }
  document.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("[data-goto-view]") : null;
    if (button) setView(button.dataset.gotoView);
  });

  els.confirmCancelButton.addEventListener("click", () => settleConfirm(false));
  els.confirmActionButton.addEventListener("click", () => {
    const typed = els.confirmTypingWrap.hidden ? "" : els.confirmPhrase.textContent;
    if (typed && els.confirmTypingInput.value !== typed) return;
    settleConfirm(true);
  });
  els.confirmTypingInput.addEventListener("input", () => {
    const phrase = els.confirmPhrase.textContent;
    els.confirmActionButton.disabled = els.confirmTypingInput.value !== phrase;
  });
  els.confirmTypingInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const phrase = els.confirmPhrase.textContent;
    if (els.confirmTypingInput.value === phrase) settleConfirm(true);
  });
  els.confirmDialog.addEventListener("close", () => {
    if (app.confirmResolve) {
      const resolve = app.confirmResolve;
      app.confirmResolve = null;
      resolve(false);
    }
  });

  for (const dialog of [els.joinDialog, els.renameDialog, els.confirmDialog, els.testDialog]) {
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      if (dialog === els.confirmDialog) settleConfirm(false);
      else dialog.close();
    });
  }

  els.testDialog.addEventListener("close", () => {
    if (app.testCancel) app.testCancel();
    app.testToken += 1;
    els.testSpinButton.disabled = false;
  });

  els.renameDialog.addEventListener("close", () => {
    app.renameId = null;
    setInlineStatus(els.renameStatus, "");
  });

  document.addEventListener("pointerdown", noteActivity, { passive: true });
  document.addEventListener("keydown", noteActivity);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && app.loggedIn) refreshState(true);
  });
  window.addEventListener("hashchange", () => {
    const hashView = location.hash.replace("#", "");
    if (VIEWS.has(hashView)) setView(hashView, { updateHash: false });
  });
  reducedMotion.addEventListener?.("change", () => {
    if (app.state) render();
  });
}

/* --------------------------------- Boot ----------------------------------- */

async function boot() {
  bindEvents();
  showLogin();
  try {
    const state = await api("/api/admin/state");
    await enterConsole(state);
  } catch (error) {
    if (isAuthError(error)) {
      showLogin();
    } else {
      showLogin(error.message || "The host console could not reach the party server.", "error");
    }
  }
}

boot();
