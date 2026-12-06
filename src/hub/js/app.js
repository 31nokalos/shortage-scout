// The Shortage Scout page: the stock board and the pharmacy directory. The page's own
// buttons and the assistant call the same methods on App.page.

import { DIRECTORY, HUB } from "./directory.js";
import { groupByCode, groupOfPack, matchMedicine } from "./formulary.js";
import { isoDate, readableDate } from "./hours.js";

const STATUS = {
  in_stock: {text: "In stock", cls: "ok"},
  few_left: {text: "Few left", cls: "warn"},
  out_of_stock: {text: "Out of stock", cls: "bad"},
  not_stocked: {text: "Not stocked", cls: "bad"},
  no_answer: {text: "No answer", cls: "none"},
};

/**
 * The page object. One instance, created at startup, is exported as App.page.
 */
class ScoutPage {
  constructor() {
    this.board = {product: null, checked_at: null, rows: {}};
    this.version = 0;
  }

  /**
   * Render the directory and the empty board, and wire the page's buttons.
   */
  start() {
    this.renderDirectory();
    this.renderBoard();
    const url = document.getElementById("hub-network-url");
    if (url) {
      url.textContent = `${HUB}/shortage_scout`;
    }
    document.getElementById("board-clear")?.addEventListener("click", () => this.clearBoard());
    for (const button of document.querySelectorAll("[data-ask]")) {
      button.addEventListener("click", () => {
        const input = document.querySelector("#ns-input");
        const send = document.querySelector("#ns-send");
        if (input) {
          input.value = button.dataset.ask;
          document.getElementById("assistant")?.scrollIntoView({behavior: "smooth", block: "start"});
          if (send && !send.disabled) {
            send.click();
          } else {
            input.focus();
          }
        }
      });
    }
  }

  /**
   * The participating pharmacies with their public links and today's date.
   *
   * :return: Plain JSON.
   */
  listPharmacies() {
    const now = new Date();
    return {
      today: `${isoDate(now)} (${readableDate(now)})`,
      local_time: now.toTimeString().slice(0, 5),
      town: "Larkfield (a fictional demo town)",
      pharmacies: DIRECTORY.map((p) => ({
        partner_tool: p.network,
        name: p.name,
        area: p.area,
        distance_km: p.distance_km,
        page: `${p.origin}/`,
        network_url: `${p.origin}/${p.network}`,
        phone: p.phone,
      })),
      site: `${HUB}/`,
    };
  }

  /**
   * Match the visitor's words to product groups. Changes nothing.
   *
   * :param query: The words.
   * :return: The matches.
   */
  findMedicine(query) {
    return matchMedicine(query);
  }

  /**
   * What the board shows now.
   *
   * :return: Plain JSON.
   */
  getBoard() {
    return {
      product: this.board.product,
      checked_at: this.board.checked_at,
      rows: Object.values(this.board.rows),
      version: this.version,
    };
  }

  /**
   * Put the pharmacies' answers on the board. Answers for pharmacies not in the call keep
   * no old status: the board shows one product at a time.
   *
   * :param args: {product_code, answers: [{pharmacy, status, opening, restock}]}.
   * :return: The board, or {ok: false, reason}.
   */
  updateBoard(args) {
    const group = groupByCode(args.product_code);
    if (!group) {
      return {ok: false, reason: `Unknown product code ${args.product_code}.`, field: "product_code"};
    }
    const seen = new Set();
    for (const answer of args.answers) {
      if (seen.has(answer.pharmacy)) {
        return {ok: false, reason: `${answer.pharmacy} is listed twice. Give one answer per pharmacy.`, field: "answers"};
      }
      seen.add(answer.pharmacy);
    }
    const sameProduct = this.board.product?.code === group.code;
    const rows = {};
    for (const p of DIRECTORY) {
      const answer = args.answers.find((a) => a.pharmacy === p.network);
      const old = sameProduct ? this.board.rows[p.network] : null;
      rows[p.network] = {
        pharmacy: p.network,
        name: p.name,
        status: answer ? answer.status : old?.status || "no_answer",
        opening: answer ? (answer.opening || "") : old?.opening || "",
        restock: answer ? (answer.restock || "") : old?.restock || "",
        reservation: old?.reservation || null,
      };
    }
    this.board = {
      product: {code: group.code, name: group.name, prescription: group.rx ? "prescription only" : "over the counter"},
      checked_at: new Date().toTimeString().slice(0, 5),
      rows,
    };
    this.version += 1;
    this.renderBoard();
    return {ok: true, board: this.getBoard()};
  }

  /**
   * Show a reservation that a pharmacy confirmed in its own window.
   *
   * :param args: {pharmacy, product_code, pickup_code, held_until}.
   * :return: The board, or {ok: false, reason}.
   */
  recordReservation(args) {
    const pharmacy = DIRECTORY.find((p) => p.network === args.pharmacy);
    if (!pharmacy) {
      return {ok: false, reason: `Unknown pharmacy ${args.pharmacy}.`, field: "pharmacy"};
    }
    const group = groupByCode(args.product_code) || groupOfPack(String(args.product_code).toUpperCase());
    if (!group) {
      return {ok: false, reason: `Unknown product code ${args.product_code}.`, field: "product_code"};
    }
    if (!/^[A-Z]{2}-[A-Z0-9]{4}$/.test(args.pickup_code)) {
      return {ok: false, reason: "A pickup code looks like NO-7KQ2: copy it exactly from the pharmacy's answer.", field: "pickup_code"};
    }
    if (this.board.product?.code !== group.code) {
      this.board = {product: {code: group.code, name: group.name, prescription: group.rx ? "prescription only" : "over the counter"}, checked_at: new Date().toTimeString().slice(0, 5), rows: {}};
    }
    const row = this.board.rows[pharmacy.network] || {pharmacy: pharmacy.network, name: pharmacy.name, status: "no_answer", opening: "", restock: ""};
    row.reservation = {pickup_code: args.pickup_code, held_until: args.held_until || ""};
    this.board.rows[pharmacy.network] = row;
    this.version += 1;
    this.renderBoard();
    return {ok: true, board: this.getBoard()};
  }

  /**
   * Empty the board (the page's own button).
   */
  clearBoard() {
    this.board = {product: null, checked_at: null, rows: {}};
    this.version += 1;
    this.renderBoard();
  }

  /**
   * Draw the board.
   */
  renderBoard() {
    const title = document.getElementById("board-product");
    const body = document.getElementById("board-rows");
    if (!title || !body) {
      return;
    }
    const product = this.board.product;
    title.textContent = product ? `${product.name} · ${product.code} · ${product.prescription}` : "No search yet";
    document.getElementById("board-time").textContent = product ? `Answers from each pharmacy's own agent, ${this.board.checked_at}` : "Ask the assistant. Each pharmacy's agent fills in its own row.";
    body.replaceChildren(...DIRECTORY.map((p) => {
      const row = this.board.rows[p.network];
      const tr = document.createElement("tr");
      const name = document.createElement("td");
      const link = document.createElement("a");
      link.href = `${p.origin}/`;
      link.textContent = p.name;
      link.target = "_blank";
      link.rel = "noopener";
      const meta = document.createElement("div");
      meta.className = "muted small";
      meta.textContent = `${p.area} · ${p.distance_km} km`;
      name.append(link, meta);
      const status = document.createElement("td");
      const badge = document.createElement("span");
      const s = STATUS[row?.status || "no_answer"];
      badge.className = `pill ${row ? s.cls : "idle"}`;
      badge.textContent = row ? s.text : "—";
      status.append(badge);
      if (row?.restock && row.restock !== "-" && row.status !== "in_stock") {
        const restock = document.createElement("div");
        restock.className = "muted small";
        restock.textContent = `Restock ${ScoutPage.shortDate(row.restock)}`;
        status.append(restock);
      }
      const opening = document.createElement("td");
      opening.textContent = row?.opening || "";
      const hold = document.createElement("td");
      if (row?.reservation) {
        const code = document.createElement("strong");
        code.textContent = row.reservation.pickup_code;
        hold.append(code, document.createTextNode(` ${row.reservation.held_until}`));
        tr.className = "reserved";
      }
      tr.append(name, status, opening, hold);
      return tr;
    }));
  }

  /**
   * A restock date as the pharmacy gave it, shortened: "2026-12-09 (Wed)" -> "Wed, Dec 9".
   *
   * :param text: The pharmacy's text.
   * :return: The short text, or the text unchanged.
   */
  static shortDate(text) {
    const m = String(text).match(/(\d{4})-(\d{2})-(\d{2})/);
    if (!m) {
      return text;
    }
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric"});
  }

  /**
   * Draw the directory of participating pharmacies.
   */
  renderDirectory() {
    const list = document.getElementById("directory");
    if (!list) {
      return;
    }
    list.replaceChildren(...DIRECTORY.map((p) => {
      const li = document.createElement("li");
      li.className = "dir-card";
      const h = document.createElement("h3");
      const a = document.createElement("a");
      a.href = `${p.origin}/`;
      a.textContent = `${p.icon} ${p.name}`;
      h.append(a);
      const where = document.createElement("p");
      where.className = "muted small";
      where.textContent = `${p.area} · ${p.distance_km} km · ${p.phone}`;
      const net = document.createElement("p");
      net.className = "small";
      const code = document.createElement("code");
      code.textContent = `${p.origin}/${p.network}`;
      net.append("Network: ", code);
      const files = document.createElement("p");
      files.className = "small";
      const man = document.createElement("a");
      man.href = `${p.origin}/agent-manifest.json`;
      man.textContent = "agent-manifest.json";
      const nw = document.createElement("a");
      nw.href = `${p.origin}/${p.network}.network.json`;
      nw.textContent = "network JSON";
      files.append(man, " · ", nw);
      li.append(h, where, net, files);
      return li;
    }));
  }
}

/**
 * The module's export: one page object for the page, site.js and the actions.
 */
export class App {
  static page = new ScoutPage();
}

if (typeof window !== "undefined" && document.getElementById("board-rows")) {
  App.page.start();
}
