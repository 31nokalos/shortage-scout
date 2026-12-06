// Shortage Scout's Worker: serves the static site, and the publisher-funded default LLM
// router at /v1 (see router.js for its limits), backed by Cloudflare Workers AI.

import { DurableObject } from "cloudflare:workers";
import { handleRouter, takeFromBudget } from "./router.js";

/**
 * Counts model calls per visitor and per day. One instance holds all counters, so the
 * limits are exact across Cloudflare locations.
 */
export class Budget extends DurableObject {
  /**
   * Take one call from the budget, or refuse.
   *
   * :param visitor: A hash of the visitor's IP address.
   * :param limits: {perIpPerMinute, perIpPerDay, globalPerDay}.
   * :param cost: Units this call costs against the daily budgets.
   * :return: {ok: true} or {ok: false, reason}.
   */
  async take(visitor, limits, cost = 1) {
    return takeFromBudget(this.ctx.storage, visitor, limits, Date.now(), cost);
  }
}

export default {
  /**
   * Serve /v1/* from the router; everything else comes from the static assets.
   *
   * :param request: The Request.
   * :param env: The Worker's environment.
   * :return: A promise of the Response.
   */
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/v1" || url.pathname.startsWith("/v1/")) {
      return handleRouter(request, env, (model, input) => env.AI.run(model, input));
    }
    return env.ASSETS.fetch(request);
  },
};
