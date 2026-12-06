// The Shortage Scout page: the stock board and the pharmacy directory.
//
// The stock board is filled by the page itself, not by the model: it listens to the
// browser runtime's trace and reads (1) each pharmacy's own check_stock result, which ran
// in that pharmacy's bridge on that pharmacy's origin, (2) the answer of each pharmacy's
// network to the partner call, and (3) the pickup code returned by a pharmacy's own
// reservation window. Rows are bound to the pharmacy by the origin the runtime records,
// so one pharmacy can never fill in another's row. The scout agent only adds a suggestion.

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
    this.board = {product: null, checked_at: null, rows: {}, suggestion: null};
    // Holds survive a new search: they belong to the pharmacy, not to the product shown.
    this.holds = {};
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
    this.watchRuntime();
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
      suggestion: this.board.suggestion,
      holds: this.holds,
      version: this.version,
    };
  }

  /**
   * Wait for the runtime to boot, then follow its trace.
   */
  watchRuntime() {
    const engine = window.__nsweb?.engine;
    if (!engine?.trace) {
      setTimeout(() => this.watchRuntime(), 250);
      return;
    }
    engine.trace.addEventListener("event", (event) => this.onTrace(event.detail));
  }

  /**
   * The directory entry whose origin host is this one.
   *
   * :param host: A host such as "nightowl-pharmacy-agentic.example.dev".
   * :return: The entry, or undefined.
   */
  static pharmacyByHost(host) {
    return DIRECTORY.find((p) => new URL(p.origin).host === host);
  }

  /**
   * Read one finished runtime span and update the board.
   *
   * :param ev: A trace event.
   */
  onTrace(ev) {
    if (ev?.kind !== "tool") {
      return;
    }
    const codeIn = (text) => (String(text || "").toUpperCase().match(/[A-Z]{2,5}-[A-Z]{3,6}-\d{2,3}/) || [])[0];
    if (ev.phase === "start" && ev.toolKind === "remote network") {
      // What the scout asks each pharmacy, for rows whose shelf result is cut short.
      this.asked = {...(this.asked || {}), [ev.tool]: codeIn(ev.args?.request)};
      return;
    }
    if (ev.phase !== "end") {
      return;
    }
    const preview = String(ev.resultPreview || "");
    if (ev.toolKind === "website" && ev.tool === "website_check_stock") {
      // A pharmacy's own code, run in its bridge on its origin.
      const pharmacy = ScoutPage.pharmacyByHost(ev.origin);
      const action = (preview.match(/"action":"([^"]+)"/) || [])[1] || "";
      if (!pharmacy || !action.startsWith(`${pharmacy.origin}/`)) {
        return;
      }
      const status = (preview.match(/"result":\{"ok":true,"status":"([a-z_]+)"/) || [])[1];
      // The runtime keeps 240 characters of a result, so the code may be cut short.
      const code = codeIn((preview.match(/"code":"([A-Z0-9-]+)/) || [])[1]) || this.asked?.[pharmacy.network] || codeIn(ev.args?.product);
      if (status && STATUS[status] && code) {
        this.setRow(pharmacy, code, {status, source: "shelf"});
        const opening = (preview.match(/"opening":"([^"]+)"/) || [])[1];
        const restock = (preview.match(/"restock_expected":"([^"]+)"/) || [])[1];
        this.setRow(pharmacy, code, {...(opening ? {opening} : {}), ...(restock ? {restock} : {})});
      }
    } else if (ev.toolKind === "website" && ev.tool === "website_reserve_for_pickup") {
      const pharmacy = ScoutPage.pharmacyByHost(ev.origin);
      const action = (preview.match(/"action":"([^"]+)"/) || [])[1] || "";
      const code = (preview.match(/"result":\{"ok":true,"pickup_code":"([A-Z]{2}-[A-Z0-9]{4})"/) || [])[1];
      if (pharmacy && action.startsWith(`${pharmacy.origin}/`) && code && code.startsWith(`${pharmacy.prefix}-`)) {
        const held = (preview.match(/"held_until":"([^"]+)"/) || [])[1] || "";
        this.holds[pharmacy.network] = {pickup_code: code, held_until: held, product: this.board.product?.code || ""};
        this.version += 1;
        this.renderBoard();
      }
    } else if (ev.toolKind === "remote network") {
      // The answer of a pharmacy's network to the partner call. The tool name is the
      // runtime's name for the partner URL, so it identifies the pharmacy.
      const pharmacy = DIRECTORY.find((p) => p.network === ev.tool);
      if (!pharmacy) {
        return;
      }
      const asked = codeIn(ev.args?.request) || this.board.product?.code;
      if (/^The user declined/.test(preview)) {
        this.setRow(pharmacy, asked, {status: "no_answer", note: "You declined"});
        return;
      }
      if (/^(Skipped|Error from)/.test(preview) || /"text":"(Skipped|Error from)/.test(preview)) {
        this.setRow(pharmacy, asked, {status: "no_answer", note: "Did not answer"});
        return;
      }
      const line = preview.match(/STOCK ([A-Z0-9-]+): ([a-z ]+?) · ([^·"\\]+?) · restock ([^"\\]+)/);
      if (line) {
        // The shelf status comes from the pharmacy's own code; its agent's words only fill
        // in opening and restock when the shelf result is not already there.
        const row = this.board.rows[pharmacy.network];
        const fill = {};
        if (!row?.opening) {
          fill.opening = line[3].trim();
        }
        const restock = line[4].trim().replace(/\\n.*$/, "");
        if (!row?.restock && !/^-+>?$/.test(restock)) {
          fill.restock = restock;
        }
        if (!row || row.source !== "shelf") {
          fill.status = STATUS[line[2].replace(/ /g, "_")] ? line[2].replace(/ /g, "_") : "no_answer";
          fill.source = "agent";
        }
        this.setRow(pharmacy, line[1], fill);
      }
    }
  }

  /**
   * Set fields of one pharmacy's row for a product. A new product starts a new board
   * (holds stay).
   *
   * :param pharmacy: The directory entry.
   * :param code: The product group code (or pack id).
   * :param fields: Fields to set.
   */
  setRow(pharmacy, code, fields) {
    const group = groupByCode(code) || groupOfPack(String(code || "").toUpperCase());
    if (!group) {
      return;
    }
    if (this.board.product?.code !== group.code) {
      this.board = {product: {code: group.code, name: group.name, prescription: group.rx ? "prescription only" : "over the counter"}, checked_at: null, rows: {}, suggestion: null};
    }
    this.board.checked_at = new Date().toTimeString().slice(0, 5);
    const row = this.board.rows[pharmacy.network] || {pharmacy: pharmacy.network, name: pharmacy.name};
    this.board.rows[pharmacy.network] = {...row, ...fields};
    this.version += 1;
    this.renderBoard();
  }

  /**
   * The scout agent's suggestion: which pharmacy to go to, and why. It only adds a
   * marker; the rows come from the pharmacies.
   *
   * :param args: {pharmacy, reason}.
   * :return: The board, or {ok: false, reason}.
   */
  suggestPharmacy(args) {
    const pharmacy = DIRECTORY.find((p) => p.network === args.pharmacy);
    if (!pharmacy) {
      return {ok: false, reason: `Unknown pharmacy ${args.pharmacy}.`, field: "pharmacy"};
    }
    const row = this.board.rows[pharmacy.network];
    if (!row || !["in_stock", "few_left"].includes(row.status)) {
      return {ok: false, reason: `${pharmacy.name} has not reported this product on its shelf, so it cannot be suggested.`, field: "pharmacy"};
    }
    this.board.suggestion = {pharmacy: pharmacy.network, reason: String(args.reason || "").slice(0, 120)};
    this.version += 1;
    this.renderBoard();
    return {ok: true, board: this.getBoard()};
  }

  /**
   * Empty the board (the page's own button). Holds stay: they are real pickup codes.
   */
  clearBoard() {
    this.board = {product: null, checked_at: null, rows: {}, suggestion: null};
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
    document.getElementById("board-time").textContent = product ? `Filled in from each pharmacy's own stock check, ${this.board.checked_at}` : "Ask the assistant. Each pharmacy's own stock check fills in its row.";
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
      if (row?.restock && !/^-+>?$/.test(row.restock) && row.status !== "in_stock") {
        const restock = document.createElement("div");
        restock.className = "muted small";
        restock.textContent = /^unknown/i.test(row.restock) ? "No restock date yet" : `Restock ${ScoutPage.shortDate(row.restock)}`;
        status.append(restock);
      }
      if (row?.note) {
        const note = document.createElement("div");
        note.className = "muted small";
        note.textContent = row.note;
        status.append(note);
      }
      if (this.board.suggestion?.pharmacy === p.network) {
        const tip = document.createElement("div");
        tip.className = "suggested small";
        tip.textContent = `★ Suggested${this.board.suggestion.reason ? `: ${this.board.suggestion.reason}` : ""}`;
        name.append(tip);
        tr.classList.add("suggested-row");
      }
      const opening = document.createElement("td");
      opening.textContent = row?.opening || "";
      const hold = document.createElement("td");
      const held = this.holds[p.network];
      if (held) {
        const code = document.createElement("strong");
        code.textContent = held.pickup_code;
        hold.append(code, document.createTextNode(` ${held.held_until}`));
        tr.classList.add("reserved");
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
