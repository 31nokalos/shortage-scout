// The pharmacy page: opening status, a stock check, a pickup reservation form and the
// reservations made in this browser. The page's own forms and the assistant call the same
// methods on App.page, so both follow one set of rules.

import { PROFILE } from "./profile.js";
import { GROUPS, groupByCode, groupOfPack } from "./formulary.js";
import { openingStatus, weekLines } from "./hours.js";
import { PharmacyApi } from "./pharmacy-api.js";

const STATUS_TEXT = {
  in_stock: "In stock",
  few_left: "Few left",
  out_of_stock: "Out of stock",
  not_stocked: "Not stocked here",
};

/**
 * The page object. One instance, created at startup, is exported as App.page.
 */
class PharmacyPage {
  constructor() {
    this.version = 0;
    this.$ = (id) => document.getElementById(id);
  }

  /**
   * Render the static parts and wire the page's own forms.
   */
  start() {
    this.renderOpening();
    const select = this.$("reserve-product");
    for (const group of GROUPS) {
      const option = document.createElement("option");
      option.value = group.code;
      option.textContent = `${group.name}${group.rx ? " (prescription)" : ""}`;
      select.append(option);
    }
    this.$("stock-form").addEventListener("submit", (event) => {
      event.preventDefault();
      void this.showStock(this.$("stock-query").value);
    });
    this.$("reserve-form").addEventListener("submit", (event) => {
      event.preventDefault();
      void this.submitReservationForm();
    });
    this.renderReservations();
    setInterval(() => this.renderOpening(), 60_000);
  }

  /**
   * Show whether the pharmacy is open now, and the week's hours.
   */
  renderOpening() {
    const status = openingStatus(PROFILE.hours);
    const badge = this.$("open-badge");
    badge.textContent = status.summary;
    badge.className = `badge ${status.open_now ? "open" : "closed"}`;
    const list = this.$("week-hours");
    list.replaceChildren(...weekLines(PROFILE.hours).map((line) => {
      const li = document.createElement("li");
      li.textContent = line;
      return li;
    }));
  }

  /**
   * The page's facts and the reservation form as the visitor sees it.
   *
   * :return: Plain JSON.
   */
  getState() {
    return {
      ...PharmacyApi.info(),
      reservation_form: {
        product: this.$("reserve-product").value,
        quantity: Number(this.$("reserve-quantity").value),
        name_filled_in: this.$("reserve-name").value.trim() !== "",
      },
      reservations_in_this_browser: PharmacyApi.reservations().map((r) => ({pickup_code: r.pickup_code, product: r.product, held_until: r.held_until})),
      version: this.version,
    };
  }

  /**
   * Ask the server about a product and show the answer in the stock panel.
   *
   * :param product: The words or code typed in the stock form.
   * :return: A promise of the answer.
   */
  async showStock(product) {
    const panel = this.$("stock-result");
    panel.textContent = "Checking the shelf…";
    try {
      const answer = await PharmacyApi.checkStock(product);
      panel.replaceChildren(this.stockView(answer));
      return answer;
    } catch (error) {
      panel.textContent = "The stock check is not available right now. Please call us.";
      throw error;
    }
  }

  /**
   * Build the view of one stock answer.
   *
   * :param answer: The server's answer.
   * :return: An element.
   */
  stockView(answer) {
    const box = document.createElement("div");
    if (!answer.ok) {
      box.className = "stock-answer refused";
      box.textContent = answer.reason;
      return box;
    }
    box.className = `stock-answer ${answer.status}`;
    const title = document.createElement("h3");
    title.textContent = `${answer.name}: ${STATUS_TEXT[answer.status]}`;
    box.append(title);
    const list = document.createElement("ul");
    for (const pack of answer.packs) {
      const li = document.createElement("li");
      li.textContent = `${pack.label}: ${STATUS_TEXT[pack.status]}${pack.restock_expected ? `, restock expected ${pack.restock_expected}` : ""}`;
      list.append(li);
    }
    const rx = document.createElement("p");
    rx.textContent = answer.prescription;
    box.append(list, rx);
    return box;
  }

  /**
   * Fill the reservation form for the visitor, who then types their name and presses
   * Reserve. Changes nothing on the pharmacy's side.
   *
   * :param args: {product, quantity}.
   * :return: The new form state, or {ok: false, reason}.
   */
  prefillReservation(args) {
    const code = String(args.product || "").toUpperCase();
    const group = groupByCode(code) || groupOfPack(code);
    if (!group) {
      return {ok: false, reason: `Unknown product "${code}". Use a code from the stock check.`, field: "product"};
    }
    const quantity = Number(args.quantity || 1);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 2) {
      return {ok: false, reason: "We hold 1 or 2 packs per reservation.", field: "quantity"};
    }
    this.$("reserve-product").value = group.code;
    this.$("reserve-quantity").value = String(quantity);
    this.$("reserve-error").hidden = true;
    this.$("reserve-form").classList.add("prefilled");
    this.version += 1;
    return {
      ok: true,
      form: {product: group.code, name: group.name, quantity},
      next_step: "The visitor types their name in the reservation form on this page and presses Reserve. The page then shows the pickup code.",
      version: this.version,
    };
  }

  /**
   * The page's own reservation form: hold the packs on the server, then keep the name
   * and the code in this browser.
   *
   * :return: A promise of the result.
   */
  async submitReservationForm() {
    const error = this.$("reserve-error");
    const name = this.$("reserve-name").value.trim();
    if (!name) {
      error.textContent = "Please type the name we should hold it under.";
      error.hidden = false;
      return {ok: false, reason: error.textContent};
    }
    const request = {product: this.$("reserve-product").value, quantity: Number(this.$("reserve-quantity").value)};
    let result;
    try {
      result = await PharmacyApi.hold(request);
    } catch {
      error.textContent = `We could not confirm the reservation. Please call us on ${PROFILE.phone} before you come.`;
      error.hidden = false;
      return {ok: false, outcome: "unknown", reason: error.textContent};
    }
    if (!result.ok) {
      error.textContent = result.reason;
      error.hidden = false;
      return result;
    }
    error.hidden = true;
    PharmacyApi.remember({pickup_code: result.pickup_code, product: result.product_name, quantity: result.quantity, name, held_until: result.held_until});
    this.$("reserve-form").reset();
    this.$("reserve-form").classList.remove("prefilled");
    this.renderReservations();
    this.version += 1;
    return result;
  }

  /**
   * Show the reservations made in this browser, including those made from another
   * site's assistant in this pharmacy's own window.
   */
  renderReservations() {
    const list = this.$("reservations");
    const entries = PharmacyApi.reservations();
    this.$("reservations-empty").hidden = entries.length > 0;
    list.replaceChildren(...entries.map((r) => {
      const li = document.createElement("li");
      const code = document.createElement("strong");
      code.textContent = r.pickup_code;
      li.append(code, ` · ${r.quantity || 1} × ${r.product} · for ${r.name} · held ${r.held_until}`);
      return li;
    }));
  }
}

/**
 * The module's export: one page object for the page, site.js and the actions.
 */
export class App {
  static page = new PharmacyPage();
}

if (typeof window !== "undefined" && document.getElementById("stock-form")) {
  App.page.start();
  window.addEventListener("storage", () => App.page.renderReservations());
}
