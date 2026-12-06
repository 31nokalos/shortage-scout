// The reads Shortage Scout shares with other agent sites, through its action bridge.
// Another site's assistant that runs the shortage_scout network gets the formulary
// look-up and the pharmacy directory. Both are public facts, so every site may use them.
// The stock board belongs to one visitor's page and is not shared.
import { DIRECTORY, HUB } from "../js/directory.js";
import { matchMedicine } from "../js/formulary.js";
import { isoDate, readableDate } from "../js/hours.js";

/**
 * The shared reads.
 */
class BridgeActions {
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads with the bridge's registry.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register({
      name: "find_medicine",
      description: "Look up the visitor's words in the Larkfield formulary. Returns up to three product groups (code, name, strength, form, prescription or not), the packs that are interchangeable within a group, the groups of the same ingredient that are NOT interchangeable, and whether the words are ambiguous. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: {type: "string", minLength: 2, maxLength: 160, description: "The medicine as the visitor said it, with any strength, form or age they gave."},
        },
      },
      execute: (args) => matchMedicine(args.query),
    });
    actions.register({
      name: "list_pharmacies",
      description: "Read today's date and time and the participating Larkfield pharmacies: name, area, distance, phone, page link and the partner tool that asks each one's own stock desk. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {type: "object", properties: {}, additionalProperties: false},
      execute: () => {
        const now = new Date();
        return {
          today: `${isoDate(now)} (${readableDate(now)})`,
          local_time: now.toTimeString().slice(0, 5),
          pharmacies: DIRECTORY.map((p) => ({partner_tool: p.network, name: p.name, area: p.area, distance_km: p.distance_km, page: `${p.origin}/`, network_url: `${p.origin}/${p.network}`, phone: p.phone})),
          site: `${HUB}/`,
        };
      },
    });
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
