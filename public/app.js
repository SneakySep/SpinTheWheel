"use strict";

const els = {
  snowCanvas: document.getElementById("snowCanvas"),
  soundButton: document.getElementById("soundButton"),
  fullscreenButton: document.getElementById("fullscreenButton"),
  pageTitle: document.getElementById("pageTitle"),
  welcomeText: document.getElementById("welcomeText"),
  checkinView: document.getElementById("checkinView"),
  checkinForm: document.getElementById("checkinForm"),
  checkinGroupPicker: document.getElementById("checkinGroupPicker"),
  guestNameInput: document.getElementById("guestNameInput"),
  checkinButton: document.getElementById("checkinButton"),
  checkinStatus: document.getElementById("checkinStatus"),
  checkinClosed: document.getElementById("checkinClosed"),
  requestJoinButton: document.getElementById("requestJoinButton"),
  checkinNote: document.getElementById("checkinNote"),
  playView: document.getElementById("playView"),
  guestNameLabel: document.getElementById("guestNameLabel"),
  guestGroupBadge: document.getElementById("guestGroupBadge"),
  switchGuestButton: document.getElementById("switchGuestButton"),
  wishlistButton: document.getElementById("wishlistButton"),
  wheelFrame: document.getElementById("wheelFrame"),
  wheel: document.getElementById("wheel"),
  wheelSvg: document.getElementById("wheelSvg"),
  wheelLights: document.getElementById("wheelLights"),
  spinButton: document.getElementById("spinButton"),
  spinLabel: document.getElementById("spinLabel"),
  pointer: document.querySelector(".pointer"),
  wheelCaption: document.getElementById("wheelCaption"),
  mergeNotice: document.getElementById("mergeNotice"),
  doneView: document.getElementById("doneView"),
  doneName: document.getElementById("doneName"),
  doneMeta: document.getElementById("doneMeta"),
  doneNote: document.getElementById("doneNote"),
  doneWishlistWrap: document.getElementById("doneWishlistWrap"),
  doneWishlist: document.getElementById("doneWishlist"),
  doneWishlistButton: document.getElementById("doneWishlistButton"),
  nextGuestButton: document.getElementById("nextGuestButton"),
  resultDialog: document.getElementById("resultDialog"),
  resultTag: document.getElementById("resultTag"),
  resultKicker: document.getElementById("resultKicker"),
  resultName: document.getElementById("resultName"),
  resultMeta: document.getElementById("resultMeta"),
  resultWishlistWrap: document.getElementById("resultWishlistWrap"),
  resultWishlist: document.getElementById("resultWishlist"),
  resultNote: document.getElementById("resultNote"),
  nextGuestResultButton: document.getElementById("nextGuestResultButton"),
  keepResultButton: document.getElementById("keepResultButton"),
  confettiCanvas: document.getElementById("confettiCanvas"),
  joinDialog: document.getElementById("joinDialog"),
  joinForm: document.getElementById("joinForm"),
  joinCloseButton: document.getElementById("joinCloseButton"),
  joinGroupPicker: document.getElementById("joinGroupPicker"),
  joinNameInput: document.getElementById("joinNameInput"),
  joinWishlistInput: document.getElementById("joinWishlistInput"),
  joinWishlistCount: document.getElementById("joinWishlistCount"),
  joinCancelButton: document.getElementById("joinCancelButton"),
  joinSubmitButton: document.getElementById("joinSubmitButton"),
  joinStatus: document.getElementById("joinStatus"),
  wishlistDialog: document.getElementById("wishlistDialog"),
  wishlistForm: document.getElementById("wishlistForm"),
  wishlistCloseButton: document.getElementById("wishlistCloseButton"),
  wishlistInput: document.getElementById("wishlistInput"),
  wishlistCount: document.getElementById("wishlistCount"),
  wishlistCancelButton: document.getElementById("wishlistCancelButton"),
  wishlistSubmitButton: document.getElementById("wishlistSubmitButton"),
  wishlistStatus: document.getElementById("wishlistStatus"),
  guestToast: document.getElementById("guestToast"),
  liveRegion: document.getElementById("liveRegion"),
};

const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const SOUND_KEY = "christmas-spin-muted-v2";

let publicSettings = null;
let guest = null;
let view = "checkin";
let spinning = false;
let wheelRotation = 0;
let renderedCount = -1;
let currentResult = null;
let resultAction = "keep";
let checkinBusy = false;
let joinName = "";
let muted = false;
let statusPoll = 0;
let publicPoll = 0;
let toastTimer = 0;

try {
  muted = window.localStorage.getItem(SOUND_KEY) === "1";
} catch (error) {
  muted = false;
}

function prefersReducedMotion() {
  return motionQuery.matches;
}

function saveMuted() {
  try {
    window.localStorage.setItem(SOUND_KEY, muted ? "1" : "0");
  } catch (error) {
    // Sound still works when storage is unavailable.
  }
}

function groupLabel(group) {
  return group === "kid" ? "Kids" : "Adults";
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

function updateGroupBadge() {
  if (!els.guestGroupBadge) return;
  const group = guest?.group === "kid" ? "kid" : "adult";
  els.guestGroupBadge.textContent = groupLabel(group);
  els.guestGroupBadge.classList.toggle("group-badge--kid", group === "kid");
}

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
    requestError.code = data?.error || "request_failed";
    requestError.status = response.status;
    requestError.data = data;
    throw requestError;
  }

  return data;
}

async function leaveGuest() {
  try {
    await api("/api/guest/leave", { method: "POST" });
  } catch (error) {
    // Clearing the local view is still the right move.
  }
  guest = null;
}

/* -------------------------------- Views ---------------------------------- */

function setView(nextView) {
  view = nextView;
  document.body.classList.remove("view-checkin", "view-play", "view-done");
  document.body.classList.add(`view-${nextView}`);
  els.checkinView.hidden = nextView !== "checkin";
  els.playView.hidden = nextView !== "play";
  els.doneView.hidden = nextView !== "done";
  updatePolling();
}

function setCheckinStatus(message, tone = "") {
  els.checkinStatus.textContent = message;
  els.checkinStatus.className = `checkin-status${tone ? ` is-${tone}` : ""}`;
}

function applyPublicSettings(settings) {
  if (!settings) return;
  publicSettings = settings;
  els.pageTitle.textContent = settings.eventTitle || "The Christmas Spin";
  els.welcomeText.textContent =
    settings.welcomeText || "The names stay sealed until the star makes its choice.";
  document.title = settings.eventTitle || "The Christmas Spin";

  const open = settings.checkInOpen === true;
  els.checkinClosed.hidden = open;
  els.guestNameInput.disabled = checkinBusy;
  els.checkinButton.disabled = checkinBusy;
  els.checkinButton.textContent = checkinBusy ? "Checking…" : "Check in";
  els.requestJoinButton.hidden =
    !open || settings.selfRegistration !== true || checkinBusy;

  updatePolling();
}

function showCheckin(message = "", options = {}) {
  if (options.clear !== false) {
    els.guestNameInput.value = "";
    joinName = "";
    setPickerGroup(els.checkinGroupPicker, "adult");
  }
  setCheckinStatus(message);
  setView("checkin");
  applyPublicSettings(
    publicSettings || {
      eventTitle: "The Christmas Spin",
      welcomeText: "The names stay sealed until the star makes its choice.",
      checkInOpen: false,
      selfRegistration: false,
      round: 1,
    }
  );

  if (publicSettings?.checkInOpen && !message) {
    requestAnimationFrame(() => els.guestNameInput.focus({ preventScroll: true }));
  }

  // The host may have locked check-in since this page last fetched settings.
  // Refresh so the shared tablet shows the lock note right away; the server
  // still enforces the lock when a name is submitted.
  if (publicSettings) refreshPublic();
}

function enterPlay(nextGuest) {
  guest = nextGuest;
  currentResult = null;
  els.guestNameLabel.textContent = guest.name;
  updateGroupBadge();
  renderWheel(guest.wheelCount);
  updatePlayUI();
  setView("play");
}

function updateDone() {
  const name = guest?.drawnName || currentResult?.winnerName || "";
  const wishlist = guest?.drawnWishlist || currentResult?.winnerWishlist || "";
  els.doneName.textContent = name;
  setResultNameSize(els.doneName, name);
  els.doneMeta.textContent = `${groupLabel(guest?.group)} draw · Your Secret Santa match${
    publicSettings?.round ? ` for round ${publicSettings.round}` : ""
  }.`;
  els.doneWishlist.textContent = wishlist || "No wishlist yet — surprise them!";
  els.doneWishlistWrap.classList.toggle("is-empty", !wishlist);
  setView("done");
  requestAnimationFrame(() => els.nextGuestButton.focus({ preventScroll: true }));
}

function enterDone() {
  if (!guest) {
    showCheckin("Enter your name to see your draw.");
    return;
  }
  if (currentResult) {
    guest.drawnName = currentResult.winnerName;
    guest.drawnWishlist = currentResult.winnerWishlist || "";
  }
  updateDone();
}

function enterPlayWithMessage(nextGuest, message) {
  enterPlay(nextGuest);
  els.wheelCaption.textContent = message;
}

/* ------------------------------- Wheel UI -------------------------------- */

function setResultNameSize(element, name) {
  const length = Array.from(name || "").length;
  element.classList.toggle("is-long", length > 10 && length <= 16);
  element.classList.toggle("is-very-long", length > 16);
}

function renderWheel(count) {
  const safeCount = Math.max(0, Number(count) || 0);
  if (safeCount === renderedCount) {
    els.wheel.style.setProperty("--rotation", `${wheelRotation}deg`);
    return;
  }
  renderedCount = safeCount;
  els.wheelSvg.innerHTML = wheelMarkup(safeCount);
  els.wheel.style.setProperty("--rotation", `${wheelRotation}deg`);
}

function updatePlayUI() {
  if (!guest) return;

  els.guestNameLabel.textContent = guest.name;
  updateGroupBadge();
  els.mergeNotice.textContent = guest.mergeMessage || "";
  els.mergeNotice.hidden = !guest.mergeMessage;
  els.spinButton.classList.remove("is-spinning");
  document.body.classList.remove("is-spinning");

  let canSpin = guest.canSpin === true && !spinning;
  let label = "Spin";
  let caption = "";

  if (guest.reason === "wheel_locked") {
    canSpin = false;
    label = "Paused";
    caption = "The wheel is paused. The host will reopen it shortly.";
  } else if (!guest.canSpin) {
    canSpin = false;
    label = "Waiting";
    caption =
      guest.wheelCount === 0
        ? "Every secret name has been drawn."
        : "Waiting for the host to prepare the wheel.";
  } else {
    const count = guest.wheelCount;
    caption = `${count} secret ${count === 1 ? "name is" : "names are"} still sealed on the wheel.`;
  }

  els.spinLabel.textContent = label;
  els.spinButton.disabled = !canSpin;
  els.spinButton.classList.toggle("is-empty", !canSpin);
  els.spinButton.setAttribute(
    "aria-label",
    canSpin ? "Spin the wheel" : `Wheel unavailable: ${caption}`
  );
  els.wheelFrame.setAttribute("aria-busy", "false");
  els.wheelCaption.textContent = caption;
}

/* ------------------------------ Check-in -------------------------------- */

function setCheckinBusy(busy) {
  checkinBusy = busy;
  if (publicSettings) applyPublicSettings(publicSettings);
  els.checkinButton.textContent = busy ? "Checking…" : "Check in";
}

async function handleCheckin(event) {
  event.preventDefault();
  if (checkinBusy) return;

  const name = els.guestNameInput.value.trim();
  if (!name) {
    setCheckinStatus("Type your name first.", "error");
    els.guestNameInput.focus();
    return;
  }

  setCheckinBusy(true);
  setCheckinStatus("Checking the guest list…");

  try {
    const data = await api("/api/guest/check-in", {
      method: "POST",
      body: JSON.stringify({
        name,
        group: groupFromPicker(els.checkinGroupPicker),
      }),
    });
    if (data.settings) applyPublicSettings(data.settings);
    setCheckinBusy(false);
    setCheckinStatus("");
    if (data.guest.hasPlayed) {
      guest = data.guest;
      enterDone();
    } else {
      enterPlay(data.guest);
    }
  } catch (error) {
    setCheckinBusy(false);
    if (error.code === "not_found") {
      joinName = name;
      setCheckinStatus(error.message, "error");
    } else if (error.code === "wrong_group") {
      if (error.data?.group) setPickerGroup(els.checkinGroupPicker, error.data.group);
      setCheckinStatus(error.message, "error");
      els.guestNameInput.focus();
    } else if (error.code === "pending") {
      setCheckinStatus(error.message, "error");
    } else if (error.code === "check_in_closed") {
      setCheckinStatus(error.message, "error");
      if (publicSettings) {
        publicSettings = { ...publicSettings, checkInOpen: false };
        applyPublicSettings(publicSettings);
      }
    } else {
      setCheckinStatus(error.message, "error");
    }
  }
}

function updateWishlistCount(input, counter) {
  counter.textContent = `${input.value.length} / 500`;
}

function setDialogStatus(element, message, tone = "") {
  element.textContent = message;
  element.className = `checkin-status${tone ? ` is-${tone}` : ""}`;
}

function showGuestToast(message) {
  els.guestToast.textContent = message;
  els.guestToast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    els.guestToast.hidden = true;
  }, 3200);
}

function openJoinDialog(prefill = "") {
  els.joinNameInput.value = prefill || "";
  els.joinWishlistInput.value = "";
  setPickerGroup(els.joinGroupPicker, groupFromPicker(els.checkinGroupPicker));
  updateWishlistCount(els.joinWishlistInput, els.joinWishlistCount);
  setDialogStatus(els.joinStatus, "");
  els.joinSubmitButton.disabled = false;
  els.joinDialog.showModal();
  window.setTimeout(() => {
    if (els.joinNameInput.value.trim()) els.joinWishlistInput.focus();
    else els.joinNameInput.focus();
  }, 40);
}

async function handleJoinSubmit(event) {
  event.preventDefault();
  const name = els.joinNameInput.value.trim();
  if (!name) {
    setDialogStatus(els.joinStatus, "Type your name first.", "error");
    els.joinNameInput.focus();
    return;
  }

  els.joinSubmitButton.disabled = true;
  setDialogStatus(els.joinStatus, "Sending your request…");
  try {
    const data = await api("/api/guest/request-join", {
      method: "POST",
      body: JSON.stringify({
        name,
        group: groupFromPicker(els.joinGroupPicker),
        wishlist: els.joinWishlistInput.value,
      }),
    });
    els.joinDialog.close();
    els.guestNameInput.value = name;
    joinName = name;
    setCheckinStatus(
      data.message || "Request sent. The host will approve you shortly.",
      "success"
    );
    showGuestToast("Request sent to the host.");
  } catch (error) {
    setDialogStatus(els.joinStatus, error.message, "error");
  } finally {
    els.joinSubmitButton.disabled = false;
  }
}

function openWishlistDialog() {
  if (!guest) return;
  els.wishlistInput.value = guest.wishlist || "";
  updateWishlistCount(els.wishlistInput, els.wishlistCount);
  setDialogStatus(els.wishlistStatus, "");
  els.wishlistSubmitButton.disabled = false;
  els.wishlistDialog.showModal();
  window.setTimeout(() => els.wishlistInput.focus(), 40);
}

async function handleWishlistSubmit(event) {
  event.preventDefault();
  if (!guest) return;

  els.wishlistSubmitButton.disabled = true;
  setDialogStatus(els.wishlistStatus, "Saving…");
  try {
    const data = await api("/api/guest/wishlist", {
      method: "POST",
      body: JSON.stringify({ wishlist: els.wishlistInput.value }),
    });
    guest.wishlist = data.wishlist;
    els.wishlistDialog.close();
    showGuestToast("Wishlist saved.");
  } catch (error) {
    setDialogStatus(els.wishlistStatus, error.message, "error");
  } finally {
    els.wishlistSubmitButton.disabled = false;
  }
}

async function handleSwitchGuest() {
  await leaveGuest();
  currentResult = null;
  showCheckin("Switched guest. Enter the next name to begin.", { clear: true });
}

/* --------------------------------- Spin ---------------------------------- */

async function handleSpinRequest() {
  if (spinning || !guest) return;
  if (!guest.canSpin) {
    updatePlayUI();
    return;
  }
  if (els.resultDialog.open) return;

  ensureAudio();
  spinning = true;
  els.spinButton.disabled = true;
  els.spinButton.classList.remove("is-empty");
  els.spinButton.classList.add("is-spinning");
  els.spinLabel.textContent = "Spinning";
  els.wheelFrame.setAttribute("aria-busy", "true");
  document.body.classList.add("is-spinning");

  let result;
  try {
    result = await api("/api/guest/spin", { method: "POST" });
  } catch (error) {
    spinning = false;
    els.spinButton.classList.remove("is-spinning");
    document.body.classList.remove("is-spinning");
    els.wheelFrame.setAttribute("aria-busy", "false");

    if (error.code === "already_played" && error.data?.guest) {
      guest = error.data.guest;
      enterDone();
      return;
    }
    if (error.code === "wheel_locked") {
      guest.canSpin = false;
      guest.reason = "wheel_locked";
    } else {
      els.wheelCaption.textContent = error.message;
      return;
    }
    updatePlayUI();
    return;
  }

  guest = result.guest;
  currentResult = result;
  renderWheel(result.wheelCountBefore);

  animateWheel(result.wheelCountBefore, result.winnerIndex, () => {
    spinning = false;
    els.spinButton.classList.remove("is-spinning");
    document.body.classList.remove("is-spinning");
    els.wheelFrame.setAttribute("aria-busy", "false");
    window.setTimeout(showResult, prefersReducedMotion() ? 120 : 430);
  });
}

function animateWheel(count, winnerIndex, finish) {
  const total = Math.max(1, count);
  const step = 360 / total;
  const targetMod = (360 - (((winnerIndex + 0.5) * step) % 360)) % 360;
  const currentMod = ((wheelRotation % 360) + 360) % 360;
  const delta = (targetMod - currentMod + 360) % 360;
  const reduced = prefersReducedMotion();
  const turns = reduced ? 1 : 5 + Math.floor(Math.random() * 3);
  const startRotation = wheelRotation;
  const endRotation = startRotation + turns * 360 + delta;
  const duration = reduced ? 900 : 5500 + Math.random() * 700;

  let lastBoundary = Math.floor(startRotation / step);
  let lastTickAt = 0;
  const start = performance.now();

  const tick = (now) => {
    const progress = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 4);
    const value = startRotation + (endRotation - startRotation) * eased;

    wheelRotation = value;
    els.wheel.style.setProperty("--rotation", `${value}deg`);

    const boundary = Math.floor(value / step);
    if (boundary !== lastBoundary) {
      lastBoundary = boundary;
      if (!reduced && !muted && now - lastTickAt > 26) {
        playTick(0.028 + progress * 0.042);
        lastTickAt = now;
      }
      if (!reduced) nudgePointer();
    }

    if (progress < 1) {
      requestAnimationFrame(tick);
      return;
    }

    wheelRotation = endRotation % 360;
    els.wheel.style.setProperty("--rotation", `${wheelRotation}deg`);
    finish();
  };

  requestAnimationFrame(tick);
}

function nudgePointer() {
  if (!els.pointer.animate) return;
  els.pointer.animate(
    [
      { transform: "translateX(-50%) rotate(0deg)" },
      { transform: "translateX(-50%) rotate(1.6deg)", offset: 0.45 },
      { transform: "translateX(-50%) rotate(0deg)" },
    ],
    { duration: 130, easing: "ease-out" }
  );
}

function showResult() {
  if (!currentResult) return;
  const name = currentResult.winnerName;

  els.resultKicker.textContent = "Your gift goes to";
  els.resultName.textContent = name;
  setResultNameSize(els.resultName, name);
  els.resultMeta.textContent = "Your Secret Santa match for this round.";
  const wishlist = currentResult.winnerWishlist || "";
  els.resultWishlist.textContent = wishlist || "No wishlist yet — surprise them!";
  els.resultWishlistWrap.classList.toggle("is-empty", !wishlist);
  els.resultNote.textContent = "Your draw is saved. Tap Next guest before handing the device on.";
  resultAction = "keep";
  els.resultDialog.showModal();
  document.body.classList.add("has-dialog");
  els.liveRegion.textContent = `Your gift goes to ${name}.`;

  requestAnimationFrame(() => {
    els.nextGuestResultButton.focus({ preventScroll: true });
    startConfetti();
  });
  playChime();
}

function onResultClosed() {
  stopConfetti();
  document.body.classList.remove("has-dialog");
  els.liveRegion.textContent = "";
  const action = resultAction;
  resultAction = "keep";
  if (action === "next") return;
  enterDone();
}

async function handleNextGuestResult() {
  resultAction = "next";
  await leaveGuest();
  els.resultDialog.close();
  guest = null;
  currentResult = null;
  showCheckin("Next guest — enter a name to begin.", { clear: true });
}

async function handleNextGuestDone() {
  await leaveGuest();
  currentResult = null;
  showCheckin("Next guest — enter a name to begin.", { clear: true });
}

/* ------------------------------ Guest polling ----------------------------- */

async function refreshGuest() {
  if (!guest || spinning || els.resultDialog.open || document.hidden) return;
  if (view !== "play" && view !== "done") return;

  try {
    const data = await api("/api/guest/me");
    if (data.settings) applyPublicSettings(data.settings);
    const nextGuest = data.guest;

    if (nextGuest.hasPlayed) {
      guest = nextGuest;
      if (view === "done") {
        updateDone();
      } else {
        currentResult = currentResult?.winnerName ? currentResult : null;
        guest.drawnName = guest.drawnName || currentResult?.winnerName || null;
        enterDone();
      }
      return;
    }

    guest = nextGuest;
    if (view === "done") {
      enterPlayWithMessage(guest, "A fresh round is open. Spin when you’re ready.");
      return;
    }

    if (guest.wheelCount !== renderedCount) renderWheel(guest.wheelCount);
    updatePlayUI();
  } catch (error) {
    if (error.status === 401) {
      guest = null;
      currentResult = null;
      showCheckin("Your check-in expired. Enter your name again to continue.", { clear: false });
    }
  }
}

async function refreshPublic() {
  if (view !== "checkin" || document.hidden) return;
  try {
    const settings = await api("/api/public");
    const wasClosed = publicSettings?.checkInOpen === false;
    applyPublicSettings(settings);
    if (wasClosed && settings.checkInOpen) {
      setCheckinStatus("Check-in is open. Enter your name to begin.", "success");
      els.guestNameInput.focus({ preventScroll: true });
    }
  } catch (error) {
    // Keep showing the existing state.
  }
}

function updatePolling() {
  window.clearInterval(statusPoll);
  window.clearInterval(publicPoll);
  statusPoll = 0;
  publicPoll = 0;

  if ((view === "play" || view === "done") && guest) {
    statusPoll = window.setInterval(refreshGuest, 15000);
  }
  if (view === "checkin" && publicSettings && publicSettings.checkInOpen !== true) {
    publicPoll = window.setInterval(refreshPublic, 7000);
  }
}

/* --------------------------------- Snow ---------------------------------- */

const snow = {
  ctx: null,
  flakes: [],
  width: 0,
  height: 0,
  dpr: 1,
  frame: 0,
  running: false,
  lastTime: 0,
};

function initSnow() {
  snow.ctx = els.snowCanvas.getContext("2d");
  if (!snow.ctx) return;
  resizeSnow();
  seedSnow();
  window.addEventListener("resize", resizeSnow);
  if (prefersReducedMotion()) {
    drawSnow();
  } else {
    startSnow();
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopSnow();
    else if (!prefersReducedMotion()) startSnow();
  });
}

function resizeSnow() {
  if (!snow.ctx) return;
  snow.dpr = Math.min(window.devicePixelRatio || 1, 2);
  snow.width = window.innerWidth;
  snow.height = window.innerHeight;
  els.snowCanvas.width = Math.floor(snow.width * snow.dpr);
  els.snowCanvas.height = Math.floor(snow.height * snow.dpr);
  snow.ctx.setTransform(snow.dpr, 0, 0, snow.dpr, 0, 0);
  seedSnow();
  if (prefersReducedMotion()) drawSnow();
}

function seedSnow() {
  const count = Math.max(34, Math.min(85, Math.round((snow.width * snow.height) / 26000)));
  snow.flakes = Array.from({ length: count }, () => makeFlake(true));
}

function makeFlake(initial) {
  return {
    x: Math.random() * snow.width,
    y: initial ? Math.random() * snow.height : -8,
    radius: 0.8 + Math.random() * 1.9,
    speed: 0.16 + Math.random() * 0.42,
    drift: 0.2 + Math.random() * 0.55,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.16 + Math.random() * 0.42,
  };
}

function startSnow() {
  if (snow.running) return;
  snow.running = true;
  snow.lastTime = performance.now();
  snow.frame = requestAnimationFrame(tickSnow);
}

function stopSnow() {
  snow.running = false;
  cancelAnimationFrame(snow.frame);
}

function tickSnow(now) {
  if (!snow.running) return;
  const delta = Math.min(3, (now - snow.lastTime) / 16.67 || 1);
  snow.lastTime = now;

  for (const flake of snow.flakes) {
    flake.phase += 0.006 * delta;
    flake.y += flake.speed * delta;
    flake.x += Math.sin(flake.phase) * flake.drift * delta * 0.28;
    if (flake.y > snow.height + 8) Object.assign(flake, makeFlake(false));
    if (flake.x < -8) flake.x = snow.width + 8;
    if (flake.x > snow.width + 8) flake.x = -8;
  }

  drawSnow();
  snow.frame = requestAnimationFrame(tickSnow);
}

function drawSnow() {
  const ctx = snow.ctx;
  if (!ctx) return;
  ctx.clearRect(0, 0, snow.width, snow.height);
  for (const flake of snow.flakes) {
    ctx.beginPath();
    ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(245, 234, 213, ${flake.alpha})`;
    ctx.fill();
  }
}

/* --------------------------------- Audio --------------------------------- */

const audio = {
  ctx: null,
  master: null,
  tickBuffer: null,
};

function initAudio() {
  if (audio.ctx) return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    const ctx = new AudioContextClass();
    const master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);

    const length = Math.floor(ctx.sampleRate * 0.038);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < length; index += 1) {
      const decay = Math.exp(-index / (ctx.sampleRate * 0.0045));
      data[index] = (Math.random() * 2 - 1) * decay;
    }

    audio.ctx = ctx;
    audio.master = master;
    audio.tickBuffer = buffer;
  } catch (error) {
    audio.ctx = null;
  }
}

function ensureAudio() {
  initAudio();
  if (audio.ctx && audio.ctx.state === "suspended") {
    audio.ctx.resume().catch(() => {});
  }
  if (audio.master) {
    audio.master.gain.setTargetAtTime(muted ? 0 : 0.5, audio.ctx.currentTime, 0.01);
  }
}

function playTick(volume) {
  if (muted) return;
  ensureAudio();
  if (!audio.ctx || !audio.tickBuffer) return;

  const ctx = audio.ctx;
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  const now = ctx.currentTime;

  source.buffer = audio.tickBuffer;
  source.playbackRate.value = 0.9 + Math.random() * 0.24;
  filter.type = "highpass";
  filter.frequency.value = 1500 + Math.random() * 900;

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.012, volume), now + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(audio.master);
  source.start(now);
  source.stop(now + 0.065);
}

function playChime() {
  if (muted) return;
  ensureAudio();
  if (!audio.ctx || !audio.master) return;

  const ctx = audio.ctx;
  const start = ctx.currentTime + 0.03;
  const notes = [523.25, 659.25, 783.99, 1046.5];

  notes.forEach((frequency, noteIndex) => {
    const noteStart = start + noteIndex * 0.085;
    const length = 1.15 - noteIndex * 0.06;
    [1, 2.005].forEach((multiple, harmonicIndex) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = harmonicIndex === 0 ? "sine" : "triangle";
      oscillator.frequency.value = frequency * multiple;
      const peak = harmonicIndex === 0 ? 0.065 : 0.018;
      gain.gain.setValueAtTime(0.0001, noteStart);
      gain.gain.exponentialRampToValueAtTime(peak, noteStart + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + length);
      oscillator.connect(gain);
      gain.connect(audio.master);
      oscillator.start(noteStart);
      oscillator.stop(noteStart + length + 0.05);
    });
  });
}

/* -------------------------------- Confetti ------------------------------- */

const confetti = {
  ctx: null,
  width: 0,
  height: 0,
  particles: [],
  frame: 0,
  startedAt: 0,
  running: false,
};

function setupConfetti() {
  confetti.ctx = els.confettiCanvas.getContext("2d");
  window.addEventListener("resize", () => {
    if (els.resultDialog.open) resizeConfetti();
  });
}

function resizeConfetti() {
  if (!confetti.ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  confetti.width = window.innerWidth;
  confetti.height = window.innerHeight;
  els.confettiCanvas.width = Math.floor(confetti.width * dpr);
  els.confettiCanvas.height = Math.floor(confetti.height * dpr);
  confetti.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function startConfetti() {
  if (prefersReducedMotion() || !confetti.ctx) return;
  stopConfetti();
  resizeConfetti();

  const colors = ["#d7a64e", "#f3d991", "#b32b31", "#f5ead5", "#245741", "#e2cfab"];
  const originX = confetti.width / 2;
  const originY = Math.min(confetti.height * 0.36, 390);
  confetti.particles = [];

  for (let index = 0; index < 130; index += 1) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.05;
    const speed = 4.5 + Math.random() * 10.5;
    confetti.particles.push({
      x: originX + (Math.random() - 0.5) * confetti.width * 0.16,
      y: originY + (Math.random() - 0.5) * 34,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1.6,
      gravity: 0.13 + Math.random() * 0.08,
      size: 3 + Math.random() * 6,
      color: colors[index % colors.length],
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.28,
      shape: index % 6 === 0 ? "dot" : "rect",
      age: 0,
      life: 210 + Math.random() * 110,
    });
  }

  confetti.startedAt = performance.now();
  confetti.running = true;
  confetti.frame = requestAnimationFrame(tickConfetti);
}

function tickConfetti(now) {
  if (!confetti.running) return;
  const ctx = confetti.ctx;
  const elapsed = now - confetti.startedAt;
  let alive = false;

  ctx.clearRect(0, 0, confetti.width, confetti.height);

  for (const particle of confetti.particles) {
    particle.age += 1;
    particle.vy += particle.gravity;
    particle.vx *= 0.994;
    particle.x += particle.vx;
    particle.y += particle.vy;
    particle.rotation += particle.spin;

    const fade = Math.max(0, Math.min(1, (particle.life - particle.age) / 55));
    if (
      particle.y > confetti.height + 24 ||
      particle.x < -30 ||
      particle.x > confetti.width + 30 ||
      particle.age >= particle.life ||
      elapsed > 4400
    ) {
      continue;
    }

    alive = true;
    ctx.save();
    ctx.translate(particle.x, particle.y);
    ctx.rotate(particle.rotation);
    ctx.globalAlpha = fade;
    ctx.fillStyle = particle.color;
    if (particle.shape === "dot") {
      ctx.beginPath();
      ctx.arc(0, 0, particle.size * 0.42, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(-particle.size / 2, -particle.size * 0.28, particle.size, particle.size * 0.56);
    }
    ctx.restore();
  }

  if (alive) confetti.frame = requestAnimationFrame(tickConfetti);
  else stopConfetti();
}

function stopConfetti() {
  confetti.running = false;
  cancelAnimationFrame(confetti.frame);
  if (confetti.ctx) confetti.ctx.clearRect(0, 0, confetti.width, confetti.height);
}

/* ------------------------------- Fullscreen ------------------------------ */

async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  } catch (error) {
    // Fullscreen can be blocked by the browser.
  }
}

function updateFullscreenUI() {
  const active = Boolean(document.fullscreenElement);
  els.fullscreenButton.querySelector(".icon--expand").hidden = active;
  els.fullscreenButton.querySelector(".icon--contract").hidden = !active;
  els.fullscreenButton.setAttribute("aria-label", active ? "Exit fullscreen" : "Enter fullscreen");
  els.fullscreenButton.title = active ? "Exit fullscreen" : "Enter fullscreen";
}

/* --------------------------------- Sound --------------------------------- */

function updateSoundUI() {
  els.soundButton.querySelector(".icon--sound").hidden = muted;
  els.soundButton.querySelector(".icon--muted").hidden = !muted;
  els.soundButton.setAttribute("aria-label", muted ? "Unmute sound" : "Mute sound");
  els.soundButton.title = muted ? "Unmute sound" : "Mute sound";
  els.soundButton.classList.toggle("is-muted", muted);
}

/* --------------------------------- Events -------------------------------- */

function bindEvents() {
  els.checkinForm.addEventListener("submit", handleCheckin);
  els.requestJoinButton.addEventListener("click", () => {
    openJoinDialog(els.guestNameInput.value.trim() || joinName);
  });
  els.joinForm.addEventListener("submit", handleJoinSubmit);
  els.joinCloseButton.addEventListener("click", () => els.joinDialog.close());
  els.joinCancelButton.addEventListener("click", () => els.joinDialog.close());
  els.joinWishlistInput.addEventListener("input", () => {
    updateWishlistCount(els.joinWishlistInput, els.joinWishlistCount);
  });

  els.wishlistButton.addEventListener("click", openWishlistDialog);
  els.doneWishlistButton.addEventListener("click", openWishlistDialog);
  els.wishlistForm.addEventListener("submit", handleWishlistSubmit);
  els.wishlistCloseButton.addEventListener("click", () => els.wishlistDialog.close());
  els.wishlistCancelButton.addEventListener("click", () => els.wishlistDialog.close());
  els.wishlistInput.addEventListener("input", () => {
    updateWishlistCount(els.wishlistInput, els.wishlistCount);
  });

  for (const dialog of [els.joinDialog, els.wishlistDialog]) {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  }

  els.spinButton.addEventListener("click", handleSpinRequest);
  els.switchGuestButton.addEventListener("click", handleSwitchGuest);
  els.nextGuestButton.addEventListener("click", handleNextGuestDone);
  els.nextGuestResultButton.addEventListener("click", handleNextGuestResult);
  els.keepResultButton.addEventListener("click", () => {
    resultAction = "keep";
    els.resultDialog.close();
  });
  els.resultDialog.addEventListener("close", onResultClosed);
  els.resultDialog.addEventListener("click", (event) => {
    if (!els.resultTag.contains(event.target)) {
      resultAction = "keep";
      els.resultDialog.close();
    }
  });

  els.soundButton.addEventListener("click", () => {
    muted = !muted;
    saveMuted();
    updateSoundUI();
    if (!muted) {
      ensureAudio();
      window.setTimeout(() => playTick(0.03), 30);
    } else if (audio.master && audio.ctx) {
      audio.master.gain.setTargetAtTime(0, audio.ctx.currentTime, 0.01);
    }
  });

  els.fullscreenButton.addEventListener("click", toggleFullscreen);
  document.addEventListener("fullscreenchange", updateFullscreenUI);

  document.addEventListener("keydown", (event) => {
    if (event.repeat || event.defaultPrevented) return;
    if (event.code !== "Space" || event.key !== " ") return;
    if (!(event.target instanceof Element)) return;
    if (event.target.closest("button, a, input, textarea, select, [contenteditable='true']")) return;
    if (view !== "play" || els.resultDialog.open || spinning || !guest?.canSpin) return;
    event.preventDefault();
    handleSpinRequest();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (view === "checkin") refreshPublic();
    else if (guest) refreshGuest();
  });

  motionQuery.addEventListener("change", () => {
    if (prefersReducedMotion()) {
      stopSnow();
      drawSnow();
    } else {
      startSnow();
    }
  });
}

/* ---------------------------------- Boot --------------------------------- */

async function boot() {
  buildLights(els.wheelLights);
  renderWheel(0);
  initSnow();
  setupConfetti();
  bindEvents();
  updateWishlistCount(els.joinWishlistInput, els.joinWishlistCount);
  updateWishlistCount(els.wishlistInput, els.wishlistCount);
  updateSoundUI();

  if (!document.fullscreenEnabled) {
    els.fullscreenButton.hidden = true;
  } else {
    updateFullscreenUI();
  }

  els.guestNameInput.disabled = true;
  els.checkinButton.disabled = true;

  let settings;
  try {
    settings = await api("/api/public");
  } catch (error) {
    publicSettings = {
      eventTitle: "The Christmas Spin",
      welcomeText: "The names stay sealed until the star makes its choice.",
      checkInOpen: false,
      selfRegistration: false,
      round: 1,
    };
    showCheckin("The party server isn’t reachable. Ask the host to start it, then keep this page open.", {
      clear: false,
    });
    return;
  }

  applyPublicSettings(settings);

  let session = null;
  try {
    session = await api("/api/guest/me");
  } catch (error) {
    if (error.status !== 401) {
      showCheckin("The party server had a hiccup. Enter your name to try again.", { clear: false });
      return;
    }
  }

  if (!session) {
    showCheckin();
    return;
  }

  if (session.settings) applyPublicSettings(session.settings);
  guest = session.guest;
  if (guest.hasPlayed) enterDone();
  else enterPlay(guest);
}

boot();
