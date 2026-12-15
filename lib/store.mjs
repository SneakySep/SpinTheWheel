const DEFAULT_SETTINGS = {
  eventTitle: "The Christmas Spin",
  welcomeText: "The names stay sealed until the star makes its choice.",
  checkInOpen: false,
  wheelLocked: false,
  selfRegistration: true,
  stageReveal: false,
  maxGuests: 40,
};

export const MAX_WISHLIST_LENGTH = 500;

export function normalizeWishlist(value) {
  return typeof value === "string" ? value.trim().slice(0, MAX_WISHLIST_LENGTH) : "";
}

export function createDefaultState() {
  return {
    version: 2,
    createdAt: new Date().toISOString(),
    round: 1,
    settings: { ...DEFAULT_SETTINGS },
    guests: [],
    pending: [],
    assignments: {},
    draws: [],
    pastRounds: [],
  };
}

function normalizeSettings(raw) {
  const settings = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === "object" ? raw : {}) };
  settings.eventTitle =
    typeof settings.eventTitle === "string" && settings.eventTitle.trim()
      ? settings.eventTitle.trim().slice(0, 80)
      : DEFAULT_SETTINGS.eventTitle;
  settings.welcomeText =
    typeof settings.welcomeText === "string"
      ? settings.welcomeText.trim().slice(0, 240)
      : DEFAULT_SETTINGS.welcomeText;
  settings.checkInOpen = settings.checkInOpen === true;
  settings.wheelLocked = settings.wheelLocked === true;
  settings.selfRegistration = settings.selfRegistration === true;
  settings.stageReveal = settings.stageReveal === true;
  const max = Number(settings.maxGuests);
  settings.maxGuests = Number.isInteger(max) ? Math.min(60, Math.max(2, max)) : 40;
  return settings;
}

export function normalizeLoadedState(parsed) {
  const defaults = createDefaultState();
  const source = parsed && typeof parsed === "object" ? parsed : {};

  const guests = Array.isArray(source.guests)
    ? source.guests
        .filter((guest) => guest && typeof guest.id === "string" && typeof guest.name === "string")
        .map((guest) => ({
          id: guest.id,
          name: guest.name,
          nameKey: typeof guest.nameKey === "string" ? guest.nameKey : guest.name.toLocaleLowerCase("en-US"),
          wishlist: normalizeWishlist(guest.wishlist),
          addedAt: typeof guest.addedAt === "string" ? guest.addedAt : new Date().toISOString(),
          lastSeenAt: typeof guest.lastSeenAt === "string" ? guest.lastSeenAt : null,
        }))
    : [];

  const pending = Array.isArray(source.pending)
    ? source.pending
        .filter((request) => request && typeof request.id === "string" && typeof request.name === "string")
        .map((request) => ({
          id: request.id,
          name: request.name,
          nameKey:
            typeof request.nameKey === "string"
              ? request.nameKey
              : request.name.toLocaleLowerCase("en-US"),
          wishlist: normalizeWishlist(request.wishlist),
          requestedAt:
            typeof request.requestedAt === "string" ? request.requestedAt : new Date().toISOString(),
        }))
    : [];

  const draws = Array.isArray(source.draws)
    ? source.draws
        .filter((draw) => draw && typeof draw.spinnerId === "string" && typeof draw.recipientId === "string")
        .map((draw) => ({
          id: typeof draw.id === "string" ? draw.id : `draw_${Math.random().toString(36).slice(2)}`,
          spinnerId: draw.spinnerId,
          spinnerName: typeof draw.spinnerName === "string" ? draw.spinnerName : "Guest",
          recipientId: draw.recipientId,
          recipientName: typeof draw.recipientName === "string" ? draw.recipientName : "Guest",
          at: typeof draw.at === "string" ? draw.at : new Date().toISOString(),
          round: Number.isInteger(draw.round) ? draw.round : 1,
          winnerIndex: Number.isInteger(draw.winnerIndex) ? draw.winnerIndex : 0,
          wheelCountBefore: Number.isInteger(draw.wheelCountBefore) ? draw.wheelCountBefore : 1,
        }))
    : [];

  const assignments = {};
  if (source.assignments && typeof source.assignments === "object") {
    const guestIds = new Set(guests.map((guest) => guest.id));
    for (const [spinnerId, recipientId] of Object.entries(source.assignments)) {
      if (guestIds.has(spinnerId) && guestIds.has(recipientId)) assignments[spinnerId] = recipientId;
    }
  }

  const pastRounds = Array.isArray(source.pastRounds)
    ? source.pastRounds
        .filter((round) => round && Array.isArray(round.draws))
        .map((round) => ({
          round: Number.isInteger(round.round) ? round.round : 1,
          resetAt: typeof round.resetAt === "string" ? round.resetAt : new Date().toISOString(),
          draws: round.draws.filter(
            (draw) => draw && typeof draw.spinnerName === "string" && typeof draw.recipientName === "string"
          ),
        }))
    : [];

  return {
    ...defaults,
    version: 2,
    createdAt: typeof source.createdAt === "string" ? source.createdAt : defaults.createdAt,
    round: Number.isInteger(source.round) && source.round > 0 ? source.round : 1,
    settings: normalizeSettings(source.settings),
    guests,
    pending,
    assignments,
    draws,
    pastRounds,
  };
}


