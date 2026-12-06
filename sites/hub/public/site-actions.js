// Registers Shortage Scout's page operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
import { App } from "./js/app.js";
import { DIRECTORY } from "./js/directory.js";
import { GROUPS } from "./js/formulary.js";

const PHARMACIES = DIRECTORY.map((p) => p.network);
const GROUP_CODES = GROUPS.map((g) => g.code);
const PRODUCT_CODES = GROUPS.flatMap((g) => [g.code, ...g.packs.map((p) => p.id)]);

/**
 * Shortage Scout's actions. Each wraps a method of the page object.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.findMedicineAction());
    actions.register(SiteActions.listPharmaciesAction());
    actions.register(SiteActions.updateBoardAction());
    actions.register(SiteActions.recordReservationAction());
  }

  /**
   * The formulary look-up: words to product groups, with what may and may not be swapped.
   *
   * :return: The action definition.
   */
  static findMedicineAction() {
    return {
      name: "find_medicine",
      description: "Look up the visitor's words in the Larkfield formulary. Returns up to three product groups (code, name, strength, form, prescription or not), the packs that are interchangeable within a group, the groups of the same ingredient that are NOT interchangeable, and whether the words are ambiguous. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: {type: "string", minLength: 2, maxLength: 160, description: "The medicine as the visitor said it, with any strength, form or age they gave."},
        },
      },
      execute: (args) => App.page.findMedicine(args.query),
    };
  }

  /**
   * The participating pharmacies, their partner tools and page links.
   *
   * :return: The action definition.
   */
  static listPharmaciesAction() {
    return {
      name: "list_pharmacies",
      description: "Read today's date and time and the participating Larkfield pharmacies: name, area, distance, phone, page link and the partner tool that asks each one's own stock desk. Changes nothing. Call it when you need a pharmacy's link or phone.",
      effect: "read",
      inputSchema: {type: "object", properties: {}, additionalProperties: false},
      execute: () => App.page.listPharmacies(),
    };
  }

  /**
   * Put the pharmacies' answers on the page's stock board.
   *
   * :return: The action definition.
   */
  static updateBoardAction() {
    return {
      name: "update_stock_board",
      description: "Call it once after the pharmacies answered a stock check, with one entry per pharmacy you asked, copied from its STOCK line. Shows the answers on the stock board of this page (the visitor can clear it). Use no_answer when a pharmacy did not answer or the visitor declined. Returns the board.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["product_code", "answers"],
        properties: {
          product_code: {type: "string", enum: GROUP_CODES, description: "The product group code that was checked."},
          answers: {
            type: "array",
            minItems: 1,
            maxItems: 4,
            description: "One entry per pharmacy asked.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["pharmacy", "status"],
              properties: {
                pharmacy: {type: "string", enum: PHARMACIES, description: "The partner tool name of the pharmacy."},
                status: {type: "string", enum: ["in_stock", "few_left", "out_of_stock", "not_stocked", "no_answer"], description: "From its STOCK line: in stock = in_stock, few left = few_left, out of stock = out_of_stock, not stocked = not_stocked; no_answer if it did not answer."},
                opening: {type: "string", maxLength: 80, description: "Its opening text, such as Open now until 23:00."},
                restock: {type: "string", maxLength: 40, description: "Its restock date, or -."},
              },
            },
          },
        },
      },
      execute: (args) => App.page.updateBoard(args),
    };
  }

  /**
   * Show a pickup code a pharmacy gave after the visitor confirmed in its own window.
   *
   * :return: The action definition.
   */
  static recordReservationAction() {
    return {
      name: "record_reservation",
      description: "Call it after a pharmacy confirmed a hold and gave a pickup code. Shows the code on the stock board of this page. Never call it without a code from the pharmacy's answer.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["pharmacy", "product_code", "pickup_code"],
        properties: {
          pharmacy: {type: "string", enum: PHARMACIES, description: "The partner tool name of the pharmacy that holds it."},
          product_code: {type: "string", enum: PRODUCT_CODES, description: "The product group code or pack code that is held."},
          pickup_code: {type: "string", minLength: 7, maxLength: 7, description: "The pickup code from the pharmacy's answer, such as NO-7KQ2."},
          held_until: {type: "string", maxLength: 80, description: "Until when it is held, from the pharmacy's answer."},
        },
      },
      execute: (args) => App.page.recordReservation(args),
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
