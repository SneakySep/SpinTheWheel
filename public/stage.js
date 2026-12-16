"use strict";

const $ = (id) => document.getElementById(id);

const els = {
  snowCanvas: $("snowCanvas"),
  stageConfetti: $("stageConfetti"),
  stageLive: $("stageLive"),
  stageLiveText: $("stageLiveText"),
  stageRound: $("stageRound"),
  stageFullscreen: $("stageFullscreen"),
  stageKicker: $("stageKicker"),
  stageTitle: $("stageTitle"),
  stageWelcome: $("stageWelcome"),
  stagePlayed: $("stagePlayed"),
  stageSealed: $("stageSealed"),
  stageGuests: $("stageGuests"),
  stageGroupAdult: $("stageGroupAdult"),
  stageGroupKid: $("stageGroupKid"),
  stageMerge: $("stageMerge"),
  stageProgressFill: $("stageProgressFill"),
  stageProgressLabel: $("stageProgressLabel"),
  stageWheelFrame: $("stageWheelFrame"),
  stageWheel: $("stageWheel"),
  stageWheelSvg: $("stageWheelSvg"),
  stageWheelLights: $("stageWheelLights"),
  stageHubLabel: $("stageHubLabel"),
  stageHubCaption: $("stageHubCaption"),
  stagePointer: $("stagePointer"),
  stageCaption: $("stageCaption"),
  stageResultCard: $("stageResultCard"),
  stageResultKicker: $("stageResultKicker"),
  stageResultBody: $("stageResultBody"),
  stageQr: $("stageQr"),
  stageJoinUrl: $("stageJoinUrl"),
  stageCheckInChip: $("stageCheckInChip"),
  stageWheelChip: $("stageWheelChip"),
  stageFooterRound: $("stageFooterRound"),
  stageLiveRegion: $("stageLiveRegion"),
};

const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const STATE_POLL_MS = 2500;

const app = {
  state: null,
  booted: false,
  latestId: null,
  wheelCount: -1,
  rotation: 0,
  animating: false,
  pending: null,
  fetching: false,
  refetch: false,
  refreshTimer: 0,
  pollTimer: 0,
  events: null,
  joinUrl: "",
  animationToken: 0,
};

/* --------------------------------- API ----------------------------------- */

async function api(path) {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  });
  let data = null;
  try {
    data = await response.json();
  } catch (error) {
    data = null;
  }
  if (!response.ok) {
    throw new Error(data?.message || "The stage could not reach the party server.");
  }
  return data;
}

/* -------------------------------- Helpers -------------------------------- */

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined && text !== null) element.textContent = text;
  return element;
}

function wait(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function groupLabel(group) {
  return group === "kid" ? "Kids" : "Adults";
}

function groupBadge(group, className = "group-badge") {
  return node(
    "span",
    `${className}${group === "kid" ? " group-badge--kid" : ""}`,
    groupLabel(group)
  );
}

function prefersReducedMotion() {
  return motionQuery.matches;
}

function setNameSize(element, name) {
  const length = Array.from(name || "").length;
  element.classList.toggle("is-long", length > 12 && length <= 18);
  element.classList.toggle("is-very-long", length > 18);
}

/* --------------------------------- Live ---------------------------------- */

function setLive(status) {
  const labels = { live: "Live", waiting: "Connecting", offline: "Reconnecting" };
  els.stageLive.classList.toggle("is-waiting", status === "waiting");
  els.stageLive.classList.toggle("is-offline", status === "offline");
  els.stageLiveText.textContent = labels[status] || "Live";
  els.stageLive.setAttribute("aria-label", `Stage connection: ${labels[status] || "Live"}`);
}

/* ---------------------------------- QR ----------------------------------- */

function effectiveJoinUrl(state) {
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

function renderQr(url, force = false) {
  if (!els.stageQr) return;
  if (!force && els.stageQr.dataset.url === url && els.stageQr.childElementCount) return;
  els.stageQr.dataset.url = url;
  els.stageQr.replaceChildren();
  try {
    const image = new Image();
    image.src = qrImage(url);
    image.alt = `QR code to join at ${url}`;
    image.width = 220;
    image.height = 220;
    image.className = "stage-qr-image";
    els.stageQr.append(image);
  } catch (error) {
    els.stageQr.dataset.url = "";
    els.stageQr.append(node("span", "stage-qr-error", "QR unavailable — type the link."));
  }
}

/* --------------------------------- Wheel --------------------------------- */

function setRotation(value) {
  els.stageWheel.style.setProperty("--rotation", `${value}deg`);
}

function renderWheel(count) {
  const safe = Math.max(0, Number(count) || 0);
  if (safe !== app.wheelCount) {
    app.wheelCount = safe;
    els.stageWheelSvg.innerHTML = wheelMarkup(safe);
  }
  setRotation(app.rotation);
}

function nudgePointer() {
  if (!els.stagePointer.animate) return;
  els.stagePointer.animate(
    [
      { transform: "translateX(-50%) rotate(0deg)" },
      { transform: "translateX(-50%) rotate(1.4deg)", offset: 0.45 },
      { transform: "translateX(-50%) rotate(0deg)" },
    ],
    { duration: 130, easing: "ease-out" }
  );
}

function animateWheel(count, winnerIndex) {
  return new Promise((resolve) => {
    const total = Math.max(1, count);
    const step = 360 / total;
    const targetMod = (360 - (((winnerIndex + 0.5) * step) % 360)) % 360;
    const currentMod = ((app.rotation % 360) + 360) % 360;
    const delta = (targetMod - currentMod + 360) % 360;
    const reduced = prefersReducedMotion();
    const turns = reduced ? 1 : 4 + Math.floor(Math.random() * 2);
    const startRotation = app.rotation;
    const endRotation = startRotation + turns * 360 + delta;
    const duration = reduced ? 900 : 6100;
    const startedAt = performance.now();
    const token = ++app.animationToken;
    let lastBoundary = Math.floor(startRotation / step);

    const tick = (now) => {
      if (token !== app.animationToken) {
        resolve(false);
        return;
      }
      const progress = Math.min((now - startedAt) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 4);
      const value = startRotation + (endRotation - startRotation) * eased;
      app.rotation = value;
      setRotation(value);

      const boundary = Math.floor(value / step);
      if (boundary !== lastBoundary) {
        lastBoundary = boundary;
        if (!reduced) nudgePointer();
      }

      if (progress < 1) {
        requestAnimationFrame(tick);
        return;
      }
      app.rotation = endRotation % 360;
      setRotation(app.rotation);
      resolve(true);
    };

    requestAnimationFrame(tick);
  });
}

function updateHub(state) {
  let label = "Ready";
  let caption = "the wheel";

  if (!state.totalGuests) {
    label = "Ready";
    caption = "the wheel";
  } else if (state.allPlayed) {
    label = "Done";
    caption = "every match sealed";
  } else if (state.wheelLocked) {
    label = "Paused";
    caption = "by the host";
  } else {
    label = String(state.remainingCount);
    caption = state.remainingCount === 1 ? "name sealed" : "names sealed";
  }

  els.stageHubLabel.textContent = label;
  els.stageHubCaption.textContent = caption;
}

function settleWheel(state) {
  renderWheel(state.remainingCount);
  updateHub(state);

  if (!state.totalGuests) {
    els.stageCaption.textContent = "Waiting for the host to add guests.";
  } else if (state.wheelLocked) {
    els.stageCaption.textContent = "The wheel is paused. The host will reopen it shortly.";
  } else if (state.allPlayed) {
    els.stageCaption.textContent = "Every name has been drawn. The host can start a new round.";
  } else if (!state.playedCount) {
    els.stageCaption.textContent = "The wheel is ready. Waiting for the first spin.";
  } else {
    els.stageCaption.textContent = `${plural(state.remainingCount, "secret name")} still sealed.`;
  }
}

/* -------------------------------- Chrome --------------------------------- */

function renderChrome(state) {
  const total = Math.max(0, Number(state.totalGuests) || 0);
  const played = Math.max(0, Number(state.playedCount) || 0);
  const remaining = Math.max(0, Number(state.remainingCount) || 0);
  const percent = total > 0 ? Math.min(100, Math.round((played / total) * 100)) : 0;

  document.title = `${state.eventTitle || "The Christmas Spin"} · Stage`;
  els.stageTitle.textContent = state.eventTitle || "The Christmas Spin";
  els.stageKicker.textContent = state.round > 1 ? `Secret Santa · Round ${state.round}` : "Secret Santa";
  els.stageWelcome.textContent =
    state.welcomeText || "The names stay sealed until the star makes its choice.";

  els.stageRound.textContent = `Round ${state.round}`;
  els.stageFooterRound.textContent = `Round ${state.round} · ${played} / ${total} drawn`;
  els.stagePlayed.textContent = played;
  els.stageSealed.textContent = remaining;
  els.stageGuests.textContent = total;

  const groups = state.groups || {
    adult: { total: 0, played: 0, remaining: 0 },
    kid: { total: 0, played: 0, remaining: 0 },
  };
  const adult = groups.adult || { total: 0, played: 0, remaining: 0 };
  const kid = groups.kid || { total: 0, played: 0, remaining: 0 };
  els.stageGroupAdult.replaceChildren(
    node("strong", "", String(adult.total)),
    document.createTextNode(" Adults")
  );
  els.stageGroupKid.replaceChildren(
    node("strong", "", String(kid.total)),
    document.createTextNode(" Kids")
  );
  els.stageGroupAdult.title = `${adult.played} drawn · ${adult.remaining} sealed`;
  els.stageGroupKid.title = `${kid.played} drawn · ${kid.remaining} sealed`;
  els.stageMerge.textContent = state.merge?.message || "";
  els.stageMerge.hidden = !state.merge;

  els.stageProgressFill.style.width = `${percent}%`;

  if (!total) {
    els.stageProgressLabel.textContent = "Waiting for the guest list.";
  } else if (state.allPlayed) {
    els.stageProgressLabel.textContent = "Every guest has a Secret Santa match.";
  } else if (!played) {
    els.stageProgressLabel.textContent = "The wheel is ready when the room is.";
  } else {
    els.stageProgressLabel.textContent = `${played} of ${plural(total, "guest")} drawn · ${plural(
      remaining,
      "name"
    )} still sealed.`;
  }

  els.stageCheckInChip.textContent = state.checkInOpen ? "Check-in open" : "Check-in closed";
  els.stageCheckInChip.className = `stage-status${state.checkInOpen ? " is-live" : " is-closed"}`;
  els.stageWheelChip.textContent = state.wheelLocked ? "Wheel paused" : "Wheel live";
  els.stageWheelChip.className = `stage-status${state.wheelLocked ? " is-paused" : " is-live"}`;

  const joinUrl = effectiveJoinUrl(state);
  if (joinUrl !== app.joinUrl) {
    app.joinUrl = joinUrl;
    els.stageQr.dataset.url = "";
  }
  renderQr(joinUrl);
  els.stageJoinUrl.textContent = joinUrl.replace(/^https?:\/\//, "");
}

function renderResult(state) {
  const latest = state.latest;
  const body = els.stageResultBody;
  body.replaceChildren();

  els.stageResultKicker.textContent = state.stageReveal && latest ? "Latest match" : "Latest draw";

  if (!latest) {
    const empty = node("div", "stage-result__empty");
    empty.append(node("strong", "", "Waiting for the first match"));
    empty.append(node("span", "", "The wheel is ready when the room is."));
    body.append(empty);
    return;
  }

  if (state.stageReveal && latest.spinnerName && latest.recipientName) {
    const match = node("div", "stage-result__match");
    const giver = node("p", "stage-result__giver", `${latest.spinnerName} gives to`);
    giver.append(groupBadge(latest.spinnerGroup, "group-badge stage-result__badge"));
    match.append(giver);
    const name = node("strong", "stage-result__name", latest.recipientName);
    setNameSize(name, latest.recipientName);
    match.append(name);
    match.append(groupBadge(latest.recipientGroup, "group-badge stage-result__badge"));
    match.append(
      node(
        "span",
        "stage-result__meta",
        `Round ${state.round} · ${formatTime(latest.at)}`
      )
    );
    body.append(match);
    return;
  }

  const sealed = node("div", "stage-result__sealed");
  sealed.append(node("span", "stage-result__sealed-mark", "✦"));
  sealed.append(
    node(
      "strong",
      "stage-result__sealed-title",
      state.allPlayed ? "Every match is sealed" : "A name is sealed"
    )
  );
  sealed.append(
    node(
      "p",
      "stage-result__sealed-copy",
      state.allPlayed
        ? "All guests have their Secret Santa match. Keep every name secret until the gifts are exchanged."
        : "Someone just discovered who their gift goes to. The reveal stays on their phone."
    )
  );
  sealed.append(
    node(
      "span",
      "stage-result__meta",
      `${state.playedCount} of ${plural(state.totalGuests, "guest")} drawn · ${
        latest.spinnerGroup ? `${groupLabel(latest.spinnerGroup)} draw · ` : ""
      }${formatTime(latest.at)}`
    )
  );
  body.append(sealed);
}

/* -------------------------------- Draw flow ------------------------------- */

async function playDraw(state) {
  const latest = state.latest;
  if (!latest) {
    renderResult(state);
    settleWheel(state);
    return;
  }

  els.stageWheelFrame.classList.add("is-spinning");
  els.stageHubLabel.textContent = "…";
  els.stageHubCaption.textContent = "choosing";
  els.stageCaption.textContent = "The star is choosing a name…";
  renderWheel(latest.wheelCountBefore);

  await wait(prefersReducedMotion() ? 120 : 420);
  await animateWheel(latest.wheelCountBefore, latest.winnerIndex);
  els.stageWheelFrame.classList.remove("is-spinning");

  renderResult(state);
  settleWheel(state);
  startConfetti();

  if (state.stageReveal && latest.spinnerName && latest.recipientName) {
    els.stageLiveRegion.textContent = `${latest.spinnerName} gives to ${latest.recipientName}.`;
  } else {
    els.stageLiveRegion.textContent = `A Secret Santa match was just sealed. ${state.playedCount} of ${state.totalGuests} guests have drawn.`;
  }
}

async function handleState(next) {
  if (!next || typeof next !== "object") return;
  if (app.animating) {
    app.pending = next;
    return;
  }

  app.state = next;
  renderChrome(next);

  if (!app.booted) {
    app.booted = true;
    app.latestId = next.latest?.id || null;
    renderResult(next);
    settleWheel(next);
    return;
  }

  if (next.latest && next.latest.id !== app.latestId) {
    app.latestId = next.latest.id;
    app.animating = true;
    await playDraw(next);
    app.animating = false;

    const queued = app.pending;
    app.pending = null;
    if (queued) await handleState(queued);
    return;
  }

  renderResult(next);
  settleWheel(next);
}

/* -------------------------------- Refresh -------------------------------- */

function scheduleRefresh(delay = 250) {
  window.clearTimeout(app.refreshTimer);
  app.refreshTimer = window.setTimeout(refresh, delay);
}

async function refresh() {
  if (app.fetching) {
    app.refetch = true;
    return;
  }
  app.fetching = true;
  try {
    const state = await api("/api/stage/state");
    await handleState(state);
    setLive("live");
  } catch (error) {
    setLive("offline");
  } finally {
    app.fetching = false;
    if (app.refetch) {
      app.refetch = false;
      scheduleRefresh(140);
    }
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
  if (prefersReducedMotion()) drawSnow();
  else startSnow();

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
  const count = Math.max(48, Math.min(110, Math.round((snow.width * snow.height) / 24000)));
  snow.flakes = Array.from({ length: count }, () => makeFlake(true));
}

function makeFlake(initial) {
  return {
    x: Math.random() * snow.width,
    y: initial ? Math.random() * snow.height : -8,
    radius: 0.8 + Math.random() * 2.1,
    speed: 0.15 + Math.random() * 0.4,
    drift: 0.2 + Math.random() * 0.55,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.14 + Math.random() * 0.4,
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
  confetti.ctx = els.stageConfetti.getContext("2d");
  window.addEventListener("resize", () => {
    if (confetti.running) resizeConfetti();
  });
}

function resizeConfetti() {
  if (!confetti.ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  confetti.width = window.innerWidth;
  confetti.height = window.innerHeight;
  els.stageConfetti.width = Math.floor(confetti.width * dpr);
  els.stageConfetti.height = Math.floor(confetti.height * dpr);
  confetti.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function startConfetti() {
  if (prefersReducedMotion() || !confetti.ctx) return;
  stopConfetti();
  resizeConfetti();

  const colors = ["#d7a64e", "#f3d991", "#b32b31", "#f5ead5", "#245741", "#e2cfab"];
  const originX = confetti.width / 2;
  const originY = Math.min(confetti.height * 0.4, 430);
  confetti.particles = [];

  for (let index = 0; index < 170; index += 1) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.35;
    const speed = 5 + Math.random() * 13;
    confetti.particles.push({
      x: originX + (Math.random() - 0.5) * confetti.width * 0.2,
      y: originY + (Math.random() - 0.5) * 40,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1.5,
      gravity: 0.14 + Math.random() * 0.09,
      size: 4 + Math.random() * 8,
      color: colors[index % colors.length],
      rotation: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.3,
      shape: index % 7 === 0 ? "dot" : "rect",
      age: 0,
      life: 230 + Math.random() * 120,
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

    if (
      particle.y > confetti.height + 30 ||
      particle.x < -40 ||
      particle.x > confetti.width + 40 ||
      particle.age >= particle.life ||
      elapsed > 5200
    ) {
      continue;
    }

    alive = true;
    const fade = Math.max(0, Math.min(1, (particle.life - particle.age) / 60));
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
      ctx.fillRect(
        -particle.size / 2,
        -particle.size * 0.28,
        particle.size,
        particle.size * 0.56
      );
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
    // Fullscreen can be blocked by the browser, which is fine.
  }
}

function updateFullscreenUI() {
  const active = Boolean(document.fullscreenElement);
  els.stageFullscreen.querySelector(".icon--expand").hidden = active;
  els.stageFullscreen.querySelector(".icon--contract").hidden = !active;
  els.stageFullscreen.setAttribute(
    "aria-label",
    active ? "Exit fullscreen" : "Enter fullscreen"
  );
  els.stageFullscreen.title = active ? "Exit fullscreen" : "Enter fullscreen";
}

/* --------------------------------- Events -------------------------------- */

function bindEvents() {
  els.stageFullscreen.addEventListener("click", toggleFullscreen);
  document.addEventListener("fullscreenchange", updateFullscreenUI);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
    else stopConfetti();
  });

  window.addEventListener("resize", () => {
    if (!confetti.running) return;
    resizeConfetti();
  });

  motionQuery.addEventListener?.("change", () => {
    if (prefersReducedMotion()) {
      stopSnow();
      drawSnow();
    } else {
      startSnow();
    }
  });

  window.addEventListener("focus", () => refresh());
}

/* ---------------------------------- Boot --------------------------------- */

async function boot() {
  buildLights(els.stageWheelLights, 28);
  renderWheel(0);
  initSnow();
  setupConfetti();
  bindEvents();
  setLive("waiting");

  if (!document.fullscreenEnabled) {
    els.stageFullscreen.hidden = true;
  } else {
    updateFullscreenUI();
  }

  await refresh();
  app.pollTimer = window.setInterval(() => {
    if (document.hidden) return;
    refresh();
  }, STATE_POLL_MS);
}

boot();
