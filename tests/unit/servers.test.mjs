import { test } from "node:test";
import assert from "node:assert/strict";
import { handlePharmacyApi } from "../../src/server/pharmacy-server.js";
import { cleanMessages, completionToSse, handleRouter, takeFromBudget, visitorKey } from "../../src/server/router.js";

const pharmacy = {prefix: "NO", inventory: {"IBU-SUSP-100-150": {qty: 7}, "IBU-SUSP-100-100": {qty: 0, restock_days: 2}}};
const SITE = "https://pharmacy.example";

test("pharmacy API: stock answer, no CORS header, unknown product 404", async () => {
  const ok = await handlePharmacyApi(new Request(`${SITE}/api/stock?product=IBU-SUSP-100`), pharmacy);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Access-Control-Allow-Origin"), null);
  const body = await ok.json();
  assert.equal(body.status, "in_stock");
  assert.ok(!JSON.stringify(body).includes('"7"') && !/qty/.test(JSON.stringify(body)));
  assert.equal((await handlePharmacyApi(new Request(`${SITE}/api/stock?product=unicorn`), pharmacy)).status, 404);
  assert.equal(await handlePharmacyApi(new Request(`${SITE}/index.html`), pharmacy), null);
});

test("pharmacy API: reservation returns a pickup code and takes no name", async () => {
  const post = (body, origin = SITE) => handlePharmacyApi(new Request(`${SITE}/api/reservations`, {method: "POST", headers: {"Content-Type": "application/json", Origin: origin}, body}), pharmacy);
  const res = await post(JSON.stringify({product: "IBU-SUSP-100", quantity: 1, name: "Should be ignored"}));
  assert.equal(res.status, 200);
  const r = await res.json();
  assert.match(r.pickup_code, /^NO-[A-Z2-9]{4}$/);
  assert.ok(!JSON.stringify(r).includes("ignored"));
  assert.equal((await post(JSON.stringify({product: "IBU-SUSP-100-100", quantity: 1}))).status, 409);
  assert.equal((await post(JSON.stringify({product: "IBU-SUSP-100", quantity: 1}), "https://evil.example")).status, 403);
  const noOrigin = await handlePharmacyApi(new Request(`${SITE}/api/reservations`, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({product: "IBU-SUSP-100", quantity: 1})}), pharmacy);
  assert.equal(noOrigin.status, 403);
  assert.equal((await post("not json")).status, 400);
  assert.equal((await post("x".repeat(3000))).status, 413);
});

/**
 * A router environment with an in-memory budget.
 *
 * :param overrides: Extra variables.
 * :return: The env.
 */
function routerEnv(overrides = {}) {
  const map = new Map();
  const storage = {
    async get(k) {
      return Array.isArray(k) ? new Map(k.filter((x) => map.has(x)).map((x) => [x, map.get(x)])) : map.get(k);
    },
    async put(k, v) {
      if (typeof k === "object") {
        Object.entries(k).forEach(([a, b]) => map.set(a, b));
      } else {
        map.set(k, v);
      }
    },
    async deleteAll() {
      map.clear();
    },
  };
  return {ALLOWED_ORIGINS: "https://hub.example,https://pharmacy.example", MODELS: "@cf/google/gemma-4-26b-a4b-it", BUDGET: {idFromName: () => "g", get: () => ({take: (v, l, c) => takeFromBudget(storage, v, l, Date.now(), c)})}, ...overrides};
}
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const chat = (body, headers = {}) => new Request("https://hub.example/v1/chat/completions", {method: "POST", headers: {"Content-Type": "application/json", Origin: "https://hub.example", ...headers}, body: typeof body === "string" ? body : JSON.stringify(body)});
const okAi = async () => ({choices: [{message: {role: "assistant", content: "Hello"}}], usage: {prompt_tokens: 1, completion_tokens: 1, total_tokens: 2}});

test("router: CORS only for allowed origins; refuses calls without an allowed Origin", async () => {
  const env = routerEnv();
  const pre = await handleRouter(new Request("https://hub.example/v1/chat/completions", {method: "OPTIONS", headers: {Origin: "https://pharmacy.example"}}), env, okAi);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("Access-Control-Allow-Origin"), "https://pharmacy.example");
  const bad = await handleRouter(new Request("https://hub.example/v1/chat/completions", {method: "OPTIONS", headers: {Origin: "https://evil.example"}}), env, okAi);
  assert.equal(bad.status, 403);
  const noOrigin = await handleRouter(new Request("https://hub.example/v1/chat/completions", {method: "POST", body: "{}"}), env, okAi);
  assert.equal(noOrigin.status, 403);
  const evil = await handleRouter(chat({model: MODEL, messages: [{role: "user", content: "hi"}]}, {Origin: "https://evil.example"}), env, okAi);
  assert.equal(evil.status, 403);
  assert.equal(evil.headers.get("Access-Control-Allow-Origin"), null);
});

test("router: only allowed models, bounded size, its own max_tokens, no Authorization forwarded", async () => {
  const env = routerEnv();
  let seen;
  const spy = async (model, input) => {
    seen = {model, input};
    return okAi();
  };
  assert.equal((await handleRouter(chat({model: "@cf/openai/gpt-oss-120b", messages: [{role: "user", content: "hi"}]}), env, spy)).status, 400);
  assert.equal((await handleRouter(chat(JSON.stringify({model: MODEL, messages: [{role: "user", content: "x".repeat(100_000)}]})), env, spy)).status, 413);
  assert.equal((await handleRouter(chat({model: MODEL, messages: []}), env, spy)).status, 413);
  const res = await handleRouter(chat({model: MODEL, max_tokens: 99999, messages: [{role: "user", content: "hi"}]}, {Authorization: "Bearer sk-visitor"}), env, spy);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type").split(";")[0], "text/event-stream");
  assert.equal(seen.input.max_tokens, 900);
  assert.deepEqual(seen.input.chat_template_kwargs, {enable_thinking: false});
  assert.ok(!JSON.stringify(seen).includes("sk-visitor"));
});

test("router: per-visitor minute limit and daily cap answer 429 text/plain with CORS", async () => {
  const env = routerEnv({PER_IP_PER_MINUTE: "2", GLOBAL_PER_DAY: "3"});
  const body = {model: MODEL, messages: [{role: "user", content: "hi"}]};
  const ip = (n) => ({"CF-Connecting-IP": `10.0.0.${n}`});
  assert.equal((await handleRouter(chat(body, ip(1)), env, okAi)).status, 200);
  assert.equal((await handleRouter(chat(body, ip(1)), env, okAi)).status, 200);
  const fast = await handleRouter(chat(body, ip(1)), env, okAi);
  assert.equal(fast.status, 429);
  assert.match(fast.headers.get("Content-Type"), /^text\/plain/);
  assert.equal(fast.headers.get("Access-Control-Allow-Origin"), "https://hub.example");
  assert.equal((await handleRouter(chat(body, ip(2)), env, okAi)).status, 200);
  const day = await handleRouter(chat(body, ip(3)), env, okAi);
  assert.equal(day.status, 429);
  assert.match(await day.text(), /own key/);
});

test("router: provider quota errors become 429, other errors 502", async () => {
  const quota = await handleRouter(chat({model: MODEL, messages: [{role: "user", content: "hi"}]}), routerEnv(), async () => {
    throw new Error("4006: you have used up your daily free allocation of 10,000 neurons");
  });
  assert.equal(quota.status, 429);
  const down = await handleRouter(chat({model: MODEL, messages: [{role: "user", content: "hi"}]}), routerEnv(), async () => {
    throw new Error("boom");
  });
  assert.equal(down.status, 502);
});

test("router: completions become the OpenAI stream the runtime reads", () => {
  const sse = completionToSse({choices: [{message: {content: null, tool_calls: [{id: "c1", type: "function", function: {name: "check_stock", arguments: {product: "IBU-SUSP-100"}}}]}}]}, MODEL);
  const chunks = sse.split("\n\n").filter((l) => l.startsWith("data: {")).map((l) => JSON.parse(l.slice(6)));
  const call = chunks.find((c) => c.choices[0].delta.tool_calls).choices[0].delta.tool_calls[0];
  assert.equal(call.function.name, "check_stock");
  assert.equal(call.function.arguments, '{"product":"IBU-SUSP-100"}');
  assert.equal(chunks.at(-1).choices[0].finish_reason, "tool_calls");
  assert.ok(sse.trim().endsWith("data: [DONE]"));
  const cleaned = cleanMessages([{role: "assistant", content: null, tool_calls: [{id: "x", function: {name: "a", arguments: "{}"}, extra_content: {}}]}, {role: "tool", tool_call_id: "x", name: "a", content: "ok"}]);
  assert.equal(cleaned[0].content, "");
  assert.ok(!("extra_content" in cleaned[0].tool_calls[0]));
});

test("router: IPv6 visitors are counted per /64, and big requests cost more", async () => {
  assert.equal(visitorKey("2001:db8:aa:bb:1:2:3:4"), visitorKey("2001:db8:aa:bb:ffff::9"));
  assert.notEqual(visitorKey("2001:db8:aa:bb::1"), visitorKey("2001:db8:aa:cc::1"));
  assert.equal(visitorKey("203.0.113.9"), "203.0.113.9");
  const env = routerEnv({PER_IP_PER_DAY: "10"});
  const big = {model: MODEL, messages: [{role: "user", content: "x".repeat(30_000)}]};
  assert.equal((await handleRouter(chat(big, {"CF-Connecting-IP": "2001:db8:1:2::1"}), env, okAi)).status, 200);
  const again = await handleRouter(chat(big, {"CF-Connecting-IP": "2001:db8:1:2::99"}), env, okAi);
  assert.equal(again.status, 429, "The second 9-unit request from the same /64 must exceed 10 units.");
});
