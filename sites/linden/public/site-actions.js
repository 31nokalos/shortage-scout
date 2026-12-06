// Registers the pharmacy page's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
import { App } from "./js/app.js";
import { PharmacyApi } from "./js/pharmacy-api.js";
import { productCodes } from "./js/product-codes.js";

/**
 * The pharmacy page's actions. Each wraps a function the page's own forms use.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.checkStockAction());
    actions.register(SiteActions.infoAction());
    actions.register(SiteActions.prefillAction());
  }

  /**
   * The stock check: a read of the pharmacy's server, with a band, never a count.
   *
   * :return: The action definition.
   */
  static checkStockAction() {
    return {
      name: "check_stock",
      description: "Check this pharmacy's shelf for one medicine. Pass a product code such as IBU-SUSP-100, or the medicine's name, strength and form. Returns the status (in_stock, few_left, out_of_stock or not_stocked) for each pack, the expected restock date when out, whether a prescription is needed, and whether the pharmacy is open now. Never returns counts. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["product"],
        properties: {
          product: {type: "string", minLength: 2, maxLength: 120, description: "A product code from the request, or the medicine's name, strength and form."},
        },
      },
      execute: (args) => PharmacyApi.checkStock(args.product),
    };
  }

  /**
   * The pharmacy's facts: today, opening status, hours, address, services, reservations.
   *
   * :return: The action definition.
   */
  static infoAction() {
    return {
      name: "get_pharmacy_info",
      description: "Read today's date and local time, whether the pharmacy is open now and until when, the week's hours, the address, phone, services, the reservation rules, what is not offered, and the reservations made in this browser. Changes nothing. Call it before answering about hours, services or reservations.",
      effect: "read",
      inputSchema: {type: "object", properties: {}, additionalProperties: false},
      execute: () => App.page.getState(),
    };
  }

  /**
   * Fill the page's reservation form. The visitor types their own name and presses Reserve.
   *
   * :return: The action definition.
   */
  static prefillAction() {
    return {
      name: "prefill_reservation",
      description: "Call it only when the visitor asks to reserve, after a stock check in this turn shows the product in stock or few left. Fills the reservation form on this page with the product and quantity. Holds nothing yet: the visitor types their own name in the form and presses Reserve, so never ask for their name. Returns the filled form, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["product", "quantity"],
        properties: {
          product: {type: "string", enum: productCodes(), description: "The product code from the stock check."},
          quantity: {type: "integer", minimum: 1, maximum: 2, description: "Packs to hold, 1 or 2."},
        },
      },
      execute: (args) => App.page.prefillReservation(args),
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
