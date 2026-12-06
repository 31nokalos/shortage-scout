// The actions this pharmacy shares with other agent sites, through its action bridge.
// When another site's assistant calls this pharmacy's network, the bridge loads this
// module in a hidden frame on the pharmacy's origin, which has no page. The stock check
// and the pharmacy's facts are public facts (what you would hear on the phone), so they
// are shared with every site. The reservation opens the pharmacy's own window and is
// shared only with the sites in RESERVE_CALLERS.
import { PharmacyApi } from "../js/pharmacy-api.js";
import { ReserveWindow } from "./reserve-window.js";

/**
 * The shared reads and the shared reservation.
 */
class BridgeActions {
  /**
   * Every site on the web: these reads return only what the pharmacy would tell anyone
   * who phones, and never a count.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads and the reservation with the bridge's registry.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.checkStockAction());
    actions.register(BridgeActions.infoAction());
    actions.register(ReserveWindow.definition());
  }

  /**
   * The shared stock check. Same name and input as the page's own action.
   *
   * :return: The action definition.
   */
  static checkStockAction() {
    return {
      name: "check_stock",
      description: "Check this pharmacy's shelf for one medicine. Pass a product code such as IBU-SUSP-100, or the medicine's name, strength and form. Returns the status (in_stock, few_left, out_of_stock or not_stocked) for each pack, the expected restock date when out, whether a prescription is needed, and whether the pharmacy is open now. Never returns counts. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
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
   * The shared facts: the same as the page's get_pharmacy_info, without this browser's
   * reservations or the form.
   *
   * :return: The action definition.
   */
  static infoAction() {
    return {
      name: "get_pharmacy_info",
      description: "Read today's date and local time, whether the pharmacy is open now and until when, the week's hours, the address, phone, services, the reservation rules and what is not offered, with the page link. Changes nothing. Call it before answering about hours or services.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {type: "object", properties: {}, additionalProperties: false},
      execute: () => PharmacyApi.info(),
    };
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
