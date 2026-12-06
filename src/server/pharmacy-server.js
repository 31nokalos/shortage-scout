// The pharmacy's server: a Cloudflare Worker that serves the static site and two small
// same-origin endpoints. The inventory with exact counts lives only here.
//   GET  /api/stock?product=<code or words>   -> banded answer, never a count
//   POST /api/reservations {product, quantity} -> pickup code (the name stays in the browser)
// The endpoints send no CORS header: only the pharmacy's own page, bridge frame and
// reservation window (all on this origin) call them. Other sites reach them only through
// the bridge, which runs the pharmacy's own code on the pharmacy's origin.

import { checkHold, stockAnswer } from "../shared/stock.js";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * A JSON response with the security headers of the API.
 *
 * :param body: The JSON body.
 * :param status: The HTTP status.
 * :return: The Response.
 */
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * A random pickup code such as "NO-7KQ2".
 *
 * :param prefix: The pharmacy's two-letter prefix.
 * :return: The code.
 */
export function pickupCode(prefix) {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return `${prefix}-${[...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("")}`;
}

/**
 * Handle a request to /api/*, or return null for anything else.
 *
 * :param request: The incoming Request.
 * :param pharmacy: {inventory, prefix}.
 * :param now: The current time, a Date (for tests).
 * :return: A promise of a Response, or null.
 */
export async function handlePharmacyApi(request, pharmacy, now = new Date()) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) {
    return null;
  }
  if (url.pathname === "/api/stock" && request.method === "GET") {
    const product = (url.searchParams.get("product") || "").slice(0, 120);
    const answer = stockAnswer(pharmacy.inventory, product, now);
    return json(answer, answer.ok ? 200 : 404);
  }
  if (url.pathname === "/api/reservations" && request.method === "POST") {
    // Same-origin only: a browser sends Origin on a POST, and other sites have no CORS.
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) {
      return json({ok: false, reason: "Reservations are made on this pharmacy's own site."}, 403);
    }
    const text = await request.text();
    if (text.length > 2000) {
      return json({ok: false, reason: "Request too large."}, 413);
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return json({ok: false, reason: "Send JSON with product and quantity."}, 400);
    }
    const check = checkHold(pharmacy.inventory, body);
    if (!check.ok) {
      return json(check, 409);
    }
    return json({
      ok: true,
      pickup_code: pickupCode(pharmacy.prefix),
      product_code: check.pack.id,
      product_name: `${check.group.name}, ${check.pack.label}`,
      quantity: check.quantity,
      prescription_needed: check.group.rx,
    });
  }
  return json({ok: false, reason: "Not found."}, 404);
}
