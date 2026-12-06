import { test } from "node:test";
import assert from "node:assert/strict";
import { heldUntil, openingStatus, weekLines } from "../../src/shared/hours.js";

const hours = {mon: ["08:00", "18:30"], tue: ["08:00", "18:30"], wed: ["08:00", "18:30"], thu: ["08:00", "18:30"], fri: ["08:00", "18:30"], sat: ["09:00", "13:00"], sun: null};
// 2026-12-07 is a Monday.
const at = (d, h, m) => new Date(2026, 11, d, h, m);

test("open and closed at the edges of the day", () => {
  assert.equal(openingStatus(hours, at(7, 7, 59)).open_now, false);
  assert.equal(openingStatus(hours, at(7, 8, 0)).open_now, true);
  assert.equal(openingStatus(hours, at(7, 18, 29)).closes_at, "18:30");
  assert.equal(openingStatus(hours, at(7, 18, 30)).open_now, false);
  assert.equal(openingStatus(hours, at(7, 7, 0)).next_opening, "today at 08:00");
  assert.equal(openingStatus(hours, at(7, 19, 0)).next_opening, "tomorrow at 08:00");
});

test("a closed Sunday points to Monday; Saturday evening skips Sunday", () => {
  assert.equal(openingStatus(hours, at(6, 12, 0)).summary, "Closed now, opens tomorrow at 08:00");
  assert.equal(openingStatus(hours, at(12, 15, 0)).next_opening, "Monday at 08:00");
});

test("holds last until closing, or until noon of the next opening day", () => {
  assert.equal(heldUntil(hours, at(7, 10, 0)), "today until 18:30");
  assert.match(heldUntil(hours, at(7, 20, 0)), /^tomorrow until 12:00/);
  assert.equal(weekLines(hours)[6], "Sunday closed");
});
