// Registers Shortage Scout's page operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
import { App } from "./js/app.js";
import { DIRECTORY } from "./js/directory.js";

const PHARMACIES = DIRECTORY.map((p) => p.network);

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
    actions.register(SiteActions.suggestAction());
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
   * Mark the pharmacy the agent suggests on the stock board. The board's rows come from
   * the pharmacies' own stock checks; this only adds the suggestion.
   *
   * :return: The action definition.
   */
  static suggestAction() {
    return {
      name: "suggest_pharmacy",
      description: "Call it once after the pharmacies answered, only if one has the product on its shelf: marks that pharmacy as suggested on this page's stock board, with a short reason (open now, nearest). The board itself is filled in by the pharmacies' own stock checks. Returns the board, or ok false when that pharmacy did not report it on its shelf.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["pharmacy", "reason"],
        properties: {
          pharmacy: {type: "string", enum: PHARMACIES, description: "The partner tool name of the pharmacy to suggest."},
          reason: {type: "string", maxLength: 120, description: "Why, in a few words, such as: in stock and open until 23:00."},
        },
      },
      execute: (args) => App.page.suggestPharmacy(args),
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
