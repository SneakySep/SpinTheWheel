import crypto from "node:crypto";

export const MAX_NAME_LENGTH = 60;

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
 * Build a random bijection from spinnerIds to recipientIds where no spinner can
 * receive themselves. The guest sets are often identical, but not always:
 * already-played guests remain recipients while new late guests are spinners.
 */
export function buildAssignments(spinnerIds, recipientIds) {
  const spinners = [...spinnerIds];
  const recipients = [...recipientIds];

  if (spinners.length !== recipients.length) {
    throw new AssignmentError("The draw has an uneven number of guests and names.");
  }

  const total = spinners.length;
  if (total === 0) return new Map();

  if (total === 1) {
    if (spinners[0] === recipients[0]) {
      throw new AssignmentError("The last guest would have to draw their own name.");
    }
    return new Map([[spinners[0], recipients[0]]]);
  }

  const canUse = (spinner, recipient) => spinner !== recipient;

  // Random shuffling succeeds quickly for complete-minus-diagonal graphs.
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
