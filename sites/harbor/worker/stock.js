// The pharmacy's stock rules. This module runs on the pharmacy's own server (its Worker):
// the inventory with exact counts never reaches a browser. Callers get a coarse band per
// pack, which is what a pharmacist would tell you on the phone.

import { GROUPS, groupByCode, groupOfPack, matchMedicine } from "./formulary.js";

/**
 * Up to this many packs on the shelf count as "few left".
 */
export const FEW_LEFT = 3;

/**
 * The most packs one reservation may hold.
 */
export const MAX_HOLD = 2;

/**
 * The band for a count.
 *
 * :param qty: Packs on the shelf.
 * :return: "in_stock", "few_left" or "out_of_stock".
 */
export function band(qty) {
  if (qty > FEW_LEFT) {
    return "in_stock";
  }
  return qty > 0 ? "few_left" : "out_of_stock";
}

const RANK = {in_stock: 3, few_left: 2, out_of_stock: 1, not_stocked: 0};

/**
 * Resolve what a caller asks about: a group code, a pack id or words.
 *
 * :param query: The caller's text.
 * :return: {group} or {refusal}.
 */
export function resolveGroup(query) {
  const text = String(query || "").trim();
  const byCode = groupByCode(text) || groupOfPack(text.toUpperCase());
  if (byCode) {
    return {group: byCode};
  }
  // A code inside a longer text, such as "Stock check IBU-SUSP-100 please".
  const code = (text.toUpperCase().match(/[A-Z]{2,5}-[A-Z]{3,6}-\d{2,3}(?:-\d{1,3})?/) || [])[0];
  if (code && (groupByCode(code) || groupOfPack(code))) {
    return {group: groupByCode(code) || groupOfPack(code)};
  }
  const matched = matchMedicine(text);
  if (!matched.matches.length) {
    return {refusal: `No product matches "${text.slice(0, 80)}". Ask with a product code from the Larkfield formulary, such as IBU-SUSP-100, or the medicine's name, strength and form.`};
  }
  if (matched.ambiguous) {
    return {refusal: `"${text.slice(0, 80)}" fits more than one strength or form: ${matched.matches.map((m) => m.code).join(", ")}. Ask again with one code.`};
  }
  return {group: groupByCode(matched.best)};
}

/**
 * Answer a stock question for one product group.
 *
 * :param inventory: The pharmacy's inventory: pack id -> {qty, restock_days?, wholesaler?}.
 * :param query: A group code, a pack id or words.
 * :return: The banded answer, with no counts, or {ok: false, reason}.
 */
export function stockAnswer(inventory, query) {
  const resolved = resolveGroup(query);
  if (resolved.refusal) {
    return {ok: false, reason: resolved.refusal};
  }
  const group = resolved.group;
  const packs = group.packs.map((pack) => {
    const line = inventory[pack.id];
    if (!line) {
      return {pack_id: pack.id, label: pack.label, status: "not_stocked"};
    }
    const status = band(line.qty);
    const out = {pack_id: pack.id, label: pack.label, status};
    if (status === "out_of_stock") {
      // Days, not a date: the visitor's browser turns them into a date in their own time zone.
      out.restock_in_days = line.restock_days || null;
    }
    return out;
  });
  const best = packs.reduce((a, p) => (RANK[p.status] > RANK[a] ? p.status : a), "not_stocked");
  const answer = {
    ok: true,
    code: group.code,
    name: group.name,
    status: best,
    prescription: group.rx ? "prescription only: bring the prescription to pickup" : "over the counter",
    packs,
  };
  if (best === "out_of_stock") {
    const days = packs.map((p) => p.restock_in_days).filter((d) => d).sort((a, b) => a - b);
    answer.restock_in_days = days[0] || null;
  }
  return answer;
}

/**
 * Check a reservation request against the shelf, without changing anything.
 *
 * :param inventory: The pharmacy's inventory.
 * :param args: {product, quantity}: a group code or pack id, and how many packs.
 * :return: {ok: true, pack, group} or {ok: false, reason}.
 */
export function checkHold(inventory, args) {
  const quantity = Number(args?.quantity ?? 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_HOLD) {
    return {ok: false, reason: `We hold 1 to ${MAX_HOLD} packs per reservation.`};
  }
  const product = String(args?.product || "").trim().toUpperCase();
  let pack;
  let group = groupByCode(product);
  if (group) {
    // The pack with the most on the shelf, so the hold is most likely to be kept.
    pack = group.packs
      .filter((p) => inventory[p.id])
      .sort((a, b) => inventory[b.id].qty - inventory[a.id].qty)[0];
  } else {
    group = groupOfPack(product);
    pack = group?.packs.find((p) => p.id === product);
  }
  if (!group) {
    return {ok: false, reason: `Unknown product "${product.slice(0, 40)}". Use a code from the stock check, such as IBU-SUSP-100.`};
  }
  const line = pack && inventory[pack.id];
  if (!line) {
    return {ok: false, reason: `We do not stock ${group.name}.`};
  }
  if (line.qty < 1) {
    return {ok: false, reason: `${group.name} is out of stock here, so we cannot hold it.`};
  }
  // With few left we hold one pack, so a refusal never reveals how many are on the shelf.
  if (quantity > 1 && band(line.qty) !== "in_stock") {
    return {ok: false, reason: `Only a few packs of ${group.name} are left, so we hold 1 pack per reservation.`};
  }
  return {ok: true, pack, group, quantity};
}

/**
 * Every pack id the demo formulary knows, for schema enums.
 *
 * :return: The list of group codes and pack ids.
 */
export function productCodes() {
  return GROUPS.flatMap((g) => [g.code, ...g.packs.map((p) => p.id)]);
}
