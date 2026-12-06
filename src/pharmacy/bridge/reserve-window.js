// The reservation this pharmacy shares with the sites in RESERVE_CALLERS. It runs in a
// window on the pharmacy's own origin that the visitor sees. The visitor checks what will
// be held and types their own name here. The calling assistant gets back only the pickup
// code and what is held, never the name.
import { PROFILE } from "../js/profile.js";
import { groupByCode, groupOfPack } from "../js/formulary.js";
import { heldUntil } from "../js/hours.js";
import { PharmacyApi } from "../js/pharmacy-api.js";
import { productCodes } from "../js/product-codes.js";
import { RESERVE_CALLERS } from "./callers.js";

/**
 * One reservation, confirmed by the visitor in this pharmacy's window.
 */
export class ReserveWindow {
  /**
   * Describe the shared reservation.
   *
   * :return: The action definition.
   */
  static definition() {
    return {
      name: "reserve_for_pickup",
      description: "Hold packs of one medicine for pickup at this pharmacy, in one call, only when the visitor asked to reserve here. Call check_stock first in this turn and pass its code. A window opens on this pharmacy's site, where the visitor checks it and types their own name, so never ask for the name. Returns only once the visitor has confirmed or cancelled there: with ok true, it returns the pickup code, what is held and until when.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: RESERVE_CALLERS,
      confirmsInWindow: true,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["product", "quantity"],
        properties: {
          product: {type: "string", enum: productCodes(), description: "The product code from check_stock."},
          quantity: {type: "integer", minimum: 1, maximum: 2, description: "Packs to hold, 1 or 2 (1 when few are left)."},
        },
      },
      execute: ReserveWindow.start,
    };
  }

  /**
   * Check the request, then ask the visitor in this window.
   *
   * :param args: The validated request.
   * :param context: The bridge's call details, with the calling site's origin.
   * :return: A refusal now, or a promise of the result or the visitor's cancel.
   */
  static async start(args, context) {
    const code = String(args.product).toUpperCase();
    const group = groupByCode(code) || groupOfPack(code);
    if (!group) {
      return {ok: false, reason: `Unknown product ${code}.`};
    }
    // The server checks the shelf again when the visitor confirms; this early check
    // spares them a form for something that is out of stock.
    const stock = await PharmacyApi.checkStock(group.code);
    if (stock.ok && (stock.status === "out_of_stock" || stock.status === "not_stocked")) {
      return {ok: false, reason: `${group.name} is ${stock.status === "out_of_stock" ? "out of stock" : "not stocked"} at ${PROFILE.name}, so it cannot be held.`};
    }
    const state = {request: {product: code, quantity: args.quantity}, group, caller: ReserveWindow.hostOf(context?.callerOrigin), done: false};
    return new Promise((resolve) => ReserveWindow.showForm(state, resolve));
  }

  /**
   * Show what will be held and the name field, and wait for the visitor.
   *
   * :param state: The request, the group, the caller and whether the form is done.
   * :param resolve: Resolves the action with its result.
   */
  static showForm(state, resolve) {
    state.resolve = resolve;
    document.title = `${PROFILE.name}: hold for pickup`;
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    document.head.append(sheet);
    document.documentElement.style.setProperty("--brand", PROFILE.theme.primary);
    document.documentElement.style.setProperty("--brand-soft", PROFILE.theme.accent);

    const header = ReserveWindow.el("header", "", "site-header");
    header.append(ReserveWindow.el("span", `${PROFILE.theme.icon} ${PROFILE.name}`, "brand"));
    const main = ReserveWindow.el("main", "", "window-main");
    const intro = ReserveWindow.el("section", "", "intro");
    intro.append(
      ReserveWindow.el("h1", "Hold this for pickup?"),
      ReserveWindow.el("p", `The assistant on ${state.caller} asked ${PROFILE.name} to hold this for you. Type your name here, not in the chat. The chat only gets the pickup code.`),
    );
    const card = ReserveWindow.el("section", "", "panel");
    card.setAttribute("aria-label", "What will be held");
    card.append(
      ReserveWindow.el("p", `${state.request.quantity} × ${state.group.name}`, "big"),
      ReserveWindow.el("p", `Held ${heldUntil(PROFILE.hours)} at ${PROFILE.address}.`),
      ReserveWindow.el("p", state.group.rx ? "Prescription only: bring your prescription to pickup." : "Over the counter. Pay at pickup."),
    );
    const form = ReserveWindow.el("form", "", "panel");
    form.noValidate = true;
    const error = ReserveWindow.el("p", "", "field-error");
    error.id = "reserve-window-error";
    error.setAttribute("role", "alert");
    error.hidden = true;
    const label = ReserveWindow.el("label", "Name to hold it under");
    label.htmlFor = "reserve-window-name";
    const input = document.createElement("input");
    input.id = "reserve-window-name";
    input.name = "name";
    input.autocomplete = "name";
    input.maxLength = 80;
    input.required = true;
    input.setAttribute("aria-describedby", error.id);
    const confirm = ReserveWindow.el("button", "Hold it for me");
    confirm.type = "submit";
    const cancel = ReserveWindow.el("button", "Don't hold it", "secondary");
    cancel.type = "button";
    const buttons = ReserveWindow.el("div", "", "actions");
    buttons.append(confirm, cancel);
    form.append(label, input, error, buttons);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void ReserveWindow.submit(state, main, input, error, confirm);
    });
    cancel.addEventListener("click", () => ReserveWindow.cancel(state, main));
    main.append(intro, card, form);
    document.body.append(header, main);
    input.focus();
  }

  /**
   * Hold the packs on the pharmacy's server, then show the pickup code.
   *
   * :param state: The window's state.
   * :param main: The window's content.
   * :param input: The name field.
   * :param error: The error line.
   * :param confirm: The confirm button.
   */
  static async submit(state, main, input, error, confirm) {
    if (state.done) {
      return;
    }
    const name = input.value.trim();
    if (!name) {
      error.textContent = "Please type the name we should hold it under.";
      error.hidden = false;
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    confirm.disabled = true;
    let result;
    try {
      result = await PharmacyApi.hold(state.request);
    } catch (problem) {
      // The outcome is unknown: the request may have reached the server.
      state.done = true;
      main.replaceChildren(ReserveWindow.el("p", "We could not confirm the reservation. Please call us to check."));
      state.resolve({ok: false, outcome: "unknown", reason: `The pharmacy's server did not confirm (${problem.message}). The visitor should call ${PROFILE.phone} to check before going. Do not retry.`});
      return;
    }
    if (!result.ok) {
      state.done = true;
      main.replaceChildren(ReserveWindow.el("p", result.reason));
      state.resolve({ok: false, reason: result.reason});
      return;
    }
    state.done = true;
    PharmacyApi.remember({pickup_code: result.pickup_code, product: result.product_name, quantity: result.quantity, name, held_until: result.held_until});
    const done = ReserveWindow.el("section", "", "confirmation");
    done.append(
      ReserveWindow.el("h2", `Pickup code ${result.pickup_code}`),
      ReserveWindow.el("p", `${result.quantity} × ${result.product_name}, held for ${name} ${result.held_until}.`),
      ReserveWindow.el("p", `This window closes now. The chat on ${state.caller} shows the code too.`),
    );
    main.replaceChildren(done);
    // pickup_code and held_until first: the calling page reads them from the runtime's trace.
    state.resolve({
      ok: true,
      pickup_code: result.pickup_code,
      held_until: result.held_until,
      pharmacy: PROFILE.name,
      product: result.product_name,
      quantity: result.quantity,
      prescription_needed: !!result.prescription_needed,
      note: "Held. The visitor typed their name in the pharmacy's own window, which has now closed.",
    });
  }

  /**
   * End without a reservation, after the visitor clicks "Don't hold it".
   *
   * :param state: The window's state.
   * :param main: The window's content.
   */
  static cancel(state, main) {
    if (state.done) {
      return;
    }
    state.done = true;
    main.replaceChildren(ReserveWindow.el("p", `Nothing was held. This window closes now, and the chat on ${state.caller} carries on.`));
    state.resolve({ok: false, reason: "The visitor cancelled in the pharmacy's window. Nothing was held."});
  }

  /**
   * The host of the calling site, for the window's text.
   *
   * :param origin: The caller's origin from the bridge, if any.
   * :return: The host, or "another site".
   */
  static hostOf(origin) {
    try {
      return new URL(origin).host;
    } catch {
      return "another site";
    }
  }

  /**
   * Make an element with text and an optional class.
   *
   * :param tag: The tag name.
   * :param text: The text.
   * :param className: The class, or "" for none.
   * :return: The element.
   */
  static el(tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) {
      element.className = className;
    }
    return element;
  }
}
