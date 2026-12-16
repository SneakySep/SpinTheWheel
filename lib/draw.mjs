import crypto from "node:crypto";

export const MAX_NAME_LENGTH = 60;
export const GROUPS = ["adult", "kid"];

export class AssignmentError extends Error {
  constructor(message) {
    super(message);
    this.name = "AssignmentError";
  }
}

export function normalizeName(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
}

export function normalizeGroup(value) {
  return String(value ?? "").toLocaleLowerCase("en-US") === "kid" ? "kid" : "adult";
}

export function nameKey(value) {
  return normalizeName(value).toLocaleLowerCase("en-US");
}

export function randomInt(max) {
  if (!Number.isInteger(max) || max <= 0) return 0;
  return crypto.randomInt(max);
}

export function shuffle(values) {
  const list = [...values];
  for (let index = list.length - 1; index > 0; index -= 1) {
    const swap = randomInt(index + 1);
    [list[index], list[swap]] = [list[swap], list[index]];
  }
  return list;
}

/**
 * Build a random bijection from spinnerIds to recipientIds where every pair is
 * allowed by the `canUse` predicate. Used for both the classic no-self draw and
 * the group-restricted draw.
 */
function buildMatching(spinnerIds, recipientIds, canUse) {
  const spinners = [...spinnerIds];
  const recipients = [...recipientIds];

  if (spinners.length !== recipients.length) {
    throw new AssignmentError("The draw has an uneven number of guests and names.");
  }

  const total = spinners.length;
  if (total === 0) return new Map();

  // Random shuffling succeeds quickly for almost-complete graphs.
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const candidate = shuffle(recipients);
    let valid = true;
    for (let index = 0; index < total; index += 1) {
      if (!canUse(spinners[index], candidate[index])) {
        valid = false;
        break;
      }
    }
    if (valid) {
      return new Map(spinners.map((spinner, index) => [spinner, candidate[index]]));
    }
  }

  // Deterministic backtracking fallback (only reached for unusual leftovers).
  const used = new Set();
  const result = new Map();

  const place = (index) => {
    if (index === total) return true;
    const options = shuffle(
      recipients.filter((recipient) => !used.has(recipient) && canUse(spinners[index], recipient))
    );
    for (const recipient of options) {
      used.add(recipient);
      result.set(spinners[index], recipient);
      if (place(index + 1)) return true;
      used.delete(recipient);
      result.delete(spinners[index]);
    }
    return false;
  };

  if (!place(0)) {
    throw new AssignmentError("There is no fair way to finish this draw.");
  }
  return result;
}

/**
 * Build a random bijection from spinnerIds to recipientIds where no spinner can
 * receive themselves. The guest sets are often identical, but not always:
 * already-played guests remain recipients while new late guests are spinners.
 */
export function buildAssignments(spinnerIds, recipientIds) {
  return buildMatching(spinnerIds, recipientIds, (spinner, recipient) => spinner !== recipient);
}

/**
 * Deal the remaining names. Adults draw adults and kids draw kids whenever
 * both groups can complete a matching on their own. If a group has only one
 * guest, has run out of recipients, or gained late arrivals that unbalance the
 * counts, the remaining names are combined for the rest of the round.
 *
 * Returns the assignment map plus the mode that was used, so the UI can show a
 * clear warning when the groups had to be combined.
 */
export function buildGroupedAssignments(spinnerIds, recipientIds, groupOf) {
  const spinners = [...spinnerIds];
  const recipients = [...recipientIds];

  if (spinners.length !== recipients.length) {
    throw new AssignmentError("The draw has an uneven number of guests and names.");
  }
  if (spinners.length === 0) {
    return { assignments: new Map(), mode: "separated" };
  }

  const groupFor = typeof groupOf === "function" ? groupOf : () => "adult";
  const counts = new Map();

  for (const id of spinners) {
    const group = normalizeGroup(groupFor(id));
    const entry = counts.get(group) || { spinners: 0, recipients: 0 };
    entry.spinners += 1;
    counts.set(group, entry);
  }
  for (const id of recipients) {
    const group = normalizeGroup(groupFor(id));
    const entry = counts.get(group) || { spinners: 0, recipients: 0 };
    entry.recipients += 1;
    counts.set(group, entry);
  }

  // A same-group perfect matching is only possible when each group has exactly
  // as many remaining spinners as remaining recipients.
  let separatedPossible = true;
  for (const entry of counts.values()) {
    if (entry.spinners !== entry.recipients) {
      separatedPossible = false;
      break;
    }
  }

  if (separatedPossible) {
    try {
      const assignments = buildMatching(
        spinners,
        recipients,
        (spinner, recipient) =>
          spinner !== recipient && normalizeGroup(groupFor(spinner)) === normalizeGroup(groupFor(recipient))
      );
      return { assignments, mode: "separated" };
    } catch (error) {
      if (!(error instanceof AssignmentError)) throw error;
      // A one-person group cannot draw itself; combine the remaining names.
    }
  }

  return {
    assignments: buildMatching(spinners, recipients, (spinner, recipient) => spinner !== recipient),
    mode: "combined",
  };
}
