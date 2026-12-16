import assert from "node:assert/strict";

import {
  AssignmentError,
  buildAssignments,
  buildGroupedAssignments,
  normalizeGroup,
} from "../lib/draw.mjs";
import { normalizeLoadedState } from "../lib/store.mjs";

function checkNoSelfMatching(assignments, spinnerIds, recipientIds) {
  assert.equal(assignments.size, spinnerIds.length, "every spinner gets a name");
  assert.equal(new Set(assignments.values()).size, recipientIds.length, "every recipient is used once");
  for (const spinner of spinnerIds) {
    const recipient = assignments.get(spinner);
    assert.ok(recipient, `${spinner} has an assignment`);
    assert.ok(recipientIds.includes(recipient), `${recipient} is in the recipient pool`);
    assert.notEqual(spinner, recipient, `${spinner} cannot draw themselves`);
  }
}

function makeGroupLookup(groups) {
  return (id) => groups.get(id) || "adult";
}

/* ----------------------------- Classic draw ------------------------------ */

{
  const ids = ["a1", "a2", "a3", "a4", "a5"];
  for (let attempt = 0; attempt < 100; attempt += 1) {
    checkNoSelfMatching(buildAssignments(ids, ids), ids, ids);
  }
}

{
  // Late arrivals: played guests stay in the recipient pool.
  const spinners = ["a1", "a2", "a3"];
  const recipients = ["a1", "a2", "a3", "a4"];
  assert.throws(() => buildAssignments(spinners, recipients), AssignmentError);
}

{
  const assignments = buildAssignments(["a", "b"], ["a", "b"]);
  assert.deepEqual(assignments, new Map([["a", "b"], ["b", "a"]]));
}

/* ----------------------------- Grouped draw ------------------------------ */

{
  const groups = new Map([
    ["a1", "adult"],
    ["a2", "adult"],
    ["a3", "adult"],
    ["k1", "kid"],
    ["k2", "kid"],
    ["k3", "kid"],
  ]);
  const ids = [...groups.keys()];
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const { assignments, mode } = buildGroupedAssignments(ids, ids, makeGroupLookup(groups));
    assert.equal(mode, "separated");
    checkNoSelfMatching(assignments, ids, ids);
    for (const [spinner, recipient] of assignments) {
      assert.equal(groups.get(spinner), groups.get(recipient), "same-group draw in separated mode");
    }
  }
}

{
  // Two kids can swap with each other, so balanced groups stay separated.
  const groups = new Map([
    ["a1", "adult"],
    ["a2", "adult"],
    ["k1", "kid"],
    ["k2", "kid"],
  ]);
  const ids = [...groups.keys()];
  const { assignments, mode } = buildGroupedAssignments(ids, ids, makeGroupLookup(groups));
  assert.equal(mode, "separated");
  assert.equal(assignments.get("k1"), "k2");
  assert.equal(assignments.get("k2"), "k1");
}

{
  // A single kid would have to draw themselves, so the round combines.
  const groups = new Map([
    ["a1", "adult"],
    ["a2", "adult"],
    ["a3", "adult"],
    ["k1", "kid"],
  ]);
  const ids = [...groups.keys()];
  const { assignments, mode } = buildGroupedAssignments(ids, ids, makeGroupLookup(groups));
  assert.equal(mode, "combined");
  checkNoSelfMatching(assignments, ids, ids);
}

{
  // A single adult and a single kid must draw together.
  const groups = new Map([
    ["a1", "adult"],
    ["k1", "kid"],
  ]);
  const { assignments, mode } = buildGroupedAssignments(
    ["a1", "k1"],
    ["a1", "k1"],
    makeGroupLookup(groups)
  );
  assert.equal(mode, "combined");
  assert.deepEqual(assignments, new Map([["a1", "k1"], ["k1", "a1"]]));
}

{
  // Late joiners can unbalance the remaining counts; the fallback must still
  // produce one fair, complete matching.
  const groups = new Map([
    ["a1", "adult"],
    ["a2", "adult"],
    ["a3", "adult"],
    ["k1", "kid"],
  ]);
  const spinners = ["a1", "a2", "k1"];
  const recipients = ["a1", "a2", "a3"];
  const { assignments, mode } = buildGroupedAssignments(spinners, recipients, makeGroupLookup(groups));
  assert.equal(mode, "combined");
  checkNoSelfMatching(assignments, spinners, recipients);
}

{
  const empty = buildGroupedAssignments([], [], () => "adult");
  assert.equal(empty.mode, "separated");
  assert.equal(empty.assignments.size, 0);
}

/* --------------------------- Migration defaults --------------------------- */

{
  const migrated = normalizeLoadedState({
    version: 1,
    guests: [
      { id: "a", name: "Ada", wishlist: "" },
      { id: "b", name: "Ben", wishlist: "" },
    ],
    pending: [{ id: "p", name: "Cara" }],
    draws: [
      {
        id: "d1",
        spinnerId: "a",
        spinnerName: "Ada",
        recipientId: "b",
        recipientName: "Ben",
        round: 1,
        winnerIndex: 0,
        wheelCountBefore: 2,
      },
    ],
  });

  assert.deepEqual(migrated.guests.map((guest) => guest.group), ["adult", "adult"]);
  assert.equal(migrated.pending[0].group, "adult");
  assert.equal(migrated.draws[0].spinnerGroup, "adult");
  assert.equal(migrated.draws[0].recipientGroup, "adult");
  assert.equal(migrated.roundMode, "separated");
}

{
  const combined = normalizeLoadedState({
    guests: [
      { id: "a", name: "Ada", group: "adult" },
      { id: "k", name: "Kid", group: "kid" },
    ],
    assignments: { a: "k", k: "a" },
  });
  assert.equal(combined.roundMode, "combined");
}

assert.equal(normalizeGroup("KID"), "kid");
assert.equal(normalizeGroup("kid"), "kid");
assert.equal(normalizeGroup("adult"), "adult");
assert.equal(normalizeGroup(undefined), "adult");

console.log("ok   draw engine: no-self, group separation, fallback and migration");
