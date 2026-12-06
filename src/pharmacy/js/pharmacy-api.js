// The pharmacy's own server calls, and the reservations kept in this browser.
// The page, the bridge frame and the reservation window all run on the pharmacy's origin,
// so they call the same endpoints without CORS. The inventory with exact counts stays on
// the server; these calls only ever see a band such as "few_left".

import { PROFILE } from "./profile.js";
import { heldUntil, isoDate, openingStatus, readableDate, weekLines } from "./hours.js";

const API = new URL("../api/", import.meta.url);
const BOOK_KEY = `stockdesk:${PROFILE.id}:reservations`;

/**
 * Server calls and browser-kept reservations of one pharmacy.
 */
export class PharmacyApi {
  /**
   * Ask the pharmacy's server about one product group.
   *
   * :param product: A group code, pack id or the medicine's words.
   * :return: A promise of the banded answer, or {ok: false, reason}.
   */
  static async checkStock(product) {
    const url = new URL("stock", API);
    url.searchParams.set("product", String(product || "").slice(0, 120));
    const response = await fetch(url, {headers: {Accept: "application/json"}});
    if (!response.ok && response.status !== 400 && response.status !== 404) {
      throw new Error(`The stock service answered ${response.status}.`);
    }
    const answer = await response.json();
    if (!answer.ok) {
      return answer;
    }
    const restock = (days) => (days ? PharmacyApi.dateIn(days) : "unknown: the wholesaler has no date");
    // The first fields are the ones the calling site's page reads from the runtime's
    // trace (which keeps only the first 240 characters of a result), so keep them first.
    return {
      ok: true,
      status: answer.status,
      code: answer.code,
      opening: openingStatus(PROFILE.hours).summary,
      ...(answer.status === "out_of_stock" ? {restock_expected: restock(answer.restock_in_days)} : {}),
      pharmacy: PROFILE.name,
      name: answer.name,
      prescription: answer.prescription,
      packs: answer.packs.map(({restock_in_days: days, ...pack}) => (pack.status === "out_of_stock" ? {...pack, restock_expected: restock(days)} : pack)),
    };
  }

  /**
   * A date some days from today in the visitor's time zone, as "2026-12-09 (Wed)".
   *
   * :param days: How many days from today.
   * :return: The text.
   */
  static dateIn(days) {
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
    return `${isoDate(d)} (${d.toLocaleDateString("en-US", {weekday: "short"})})`;
  }

  /**
   * Ask the pharmacy's server to hold packs for pickup. The server checks the shelf and
   * returns a pickup code. The visitor's name is not sent: it stays in this browser.
   *
   * :param request: {product, quantity}.
   * :return: A promise of {ok, pickup_code, ...} or {ok: false, reason}.
   */
  static async hold(request) {
    const response = await fetch(new URL("reservations", API), {
      method: "POST",
      headers: {"Content-Type": "application/json", Accept: "application/json"},
      body: JSON.stringify({product: request.product, quantity: request.quantity}),
    });
    if (!response.ok && response.status !== 400 && response.status !== 409) {
      throw new Error(`The reservation service answered ${response.status}.`);
    }
    const result = await response.json();
    if (result.ok) {
      result.held_until = heldUntil(PROFILE.hours);
    }
    return result;
  }

  /**
   * The pharmacy's public facts, with today's date and opening status.
   *
   * :return: Plain JSON.
   */
  static info() {
    const now = new Date();
    return {
      pharmacy: PROFILE.name,
      today: `${isoDate(now)} (${readableDate(now)})`,
      local_time: now.toTimeString().slice(0, 5),
      opening: openingStatus(PROFILE.hours, now),
      week_hours: weekLines(PROFILE.hours),
      address: PROFILE.address,
      phone: PROFILE.phone,
      services: PROFILE.services,
      page: new URL("../index.html", import.meta.url).href,
      reservations: "We hold up to 2 packs for pickup: until closing today, or until 12:00 on the next opening day. Prescription medicines need the prescription at pickup.",
      not_offered: "No delivery, no dosing advice by chat (ask a pharmacist in person or by phone), no prices online.",
    };
  }

  /**
   * The reservations made in this browser, newest first.
   *
   * :return: The list.
   */
  static reservations() {
    try {
      return JSON.parse(localStorage.getItem(BOOK_KEY) || "[]");
    } catch {
      return [];
    }
  }

  /**
   * Keep a reservation in this browser, so the pharmacy page shows it later.
   *
   * :param entry: {pickup_code, product, name, held_until}.
   */
  static remember(entry) {
    try {
      const list = PharmacyApi.reservations();
      list.unshift({...entry, made: new Date().toISOString()});
      localStorage.setItem(BOOK_KEY, JSON.stringify(list.slice(0, 10)));
    } catch {
      // Storage may be blocked; the window still shows the code.
    }
  }
}
