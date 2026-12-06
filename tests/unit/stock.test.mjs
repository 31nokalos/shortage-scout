import { test } from "node:test";
import assert from "node:assert/strict";
import { FEW_LEFT, band, checkHold, resolveGroup, stockAnswer } from "../../src/shared/stock.js";

const inventory = {
  "IBU-SUSP-100-100": {qty: 0, restock_days: 3},
  "IBU-SUSP-100-150": {qty: 2},
  "IBU-SUSP-200-100": {qty: 17},
  "AMOX-SUSP-250-100": {qty: 0},
};

test("bands: more than FEW_LEFT is in stock, 1..FEW_LEFT is few left, 0 is out", () => {
  assert.equal(band(FEW_LEFT + 1), "in_stock");
  assert.equal(band(FEW_LEFT), "few_left");
  assert.equal(band(1), "few_left");
  assert.equal(band(0), "out_of_stock");
});

test("a stock answer gives bands per pack and never a count", () => {
  const a = stockAnswer(inventory, "IBU-SUSP-100");
  assert.equal(a.ok, true);
  assert.equal(a.status, "few_left");
  assert.deepEqual(a.packs.map((p) => p.status), ["out_of_stock", "few_left"]);
  assert.equal(a.packs[0].restock_in_days, 3);
  const json = JSON.stringify(a);
  assert.ok(!/"(qty|count|quantity|on_hand)"/i.test(json), json);
  const big = stockAnswer(inventory, "IBU-SUSP-200");
  assert.ok(!JSON.stringify(big).includes("17"), "The exact count leaked.");
});

test("out of stock with no date says unknown; a product not carried is not_stocked", () => {
  const amox = stockAnswer(inventory, "amoxicillin 250 mg/5 ml");
  assert.equal(amox.status, "out_of_stock");
  assert.equal(amox.restock_in_days, null);
  assert.match(amox.prescription, /prescription only/);
  assert.equal(stockAnswer(inventory, "SALB-INH-100").status, "not_stocked");
});

test("ambiguous or unknown words are refused with a reason, not guessed", () => {
  assert.equal(stockAnswer(inventory, "paracetamol").ok, false);
  assert.equal(stockAnswer(inventory, "unicorn tears").ok, false);
  assert.equal(resolveGroup("Stock check IBU-SUSP-100 (Ibuprofen ...) please").group.code, "IBU-SUSP-100");
});

test("holds: 1 or 2 packs, never more than the shelf, never out of stock or unknown products", () => {
  assert.equal(checkHold(inventory, {product: "IBU-SUSP-100", quantity: 1}).pack.id, "IBU-SUSP-100-150");
  assert.equal(checkHold(inventory, {product: "IBU-SUSP-100", quantity: 2}).ok, false, "few left: hold 1 only");
  assert.equal(checkHold(inventory, {product: "IBU-SUSP-200", quantity: 2}).ok, true);
  assert.equal(checkHold(inventory, {product: "IBU-SUSP-100", quantity: 3}).ok, false);
  assert.equal(checkHold(inventory, {product: "IBU-SUSP-100-100", quantity: 1}).ok, false);
  assert.equal(checkHold(inventory, {product: "AMOX-SUSP-250", quantity: 1}).ok, false);
  assert.equal(checkHold(inventory, {product: "SALB-INH-100", quantity: 1}).ok, false);
  assert.equal(checkHold(inventory, {product: "NOPE-NOPE-1", quantity: 1}).ok, false);
  const one = checkHold({"IBU-SUSP-100-150": {qty: 1}}, {product: "IBU-SUSP-100-150", quantity: 2});
  const three = checkHold({"IBU-SUSP-100-150": {qty: 3}}, {product: "IBU-SUSP-100-150", quantity: 2});
  assert.equal(one.reason, three.reason, "The refusal must not reveal whether 1 or 3 are left.");
});
