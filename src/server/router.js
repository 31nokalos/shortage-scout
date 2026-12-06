// Shortage Scout's publisher-funded default LLM router (spec section 4, "Default inference") at /v1, backed by Cloudflare Workers AI.
//
// Anyone can read the router's URL in agent-manifest.json, so it protects itself:
//   - only the pages of Shortage Scout and its pharmacies may call it (Origin allow-list),
//   - only the models the networks name, with a max_tokens this Worker sets,
//   - a size limit on each request, and limits per visitor (hashed IP) and per day,
//   - it never forwards an Authorization header; visitors' own keys go to byok_router,
//   - when a limit is reached it answers 429 text/plain, which the chat shows as written.
// Workers AI on a free account also stops by itself at the daily free allocation, so this
// endpoint cannot run up a bill.

export const LIMITS = {
  bodyBytes: 98_304,
  messages: 80,
  tools: 16,
  maxTokens: 900,
  // Calls per minute per visitor, and a daily budget in units of about 1,000 input
  // tokens (request bytes / 3,500), so one large request costs more than a small one.
  perIpPerMinute: 30,
  perIpPerDay: 250,
  globalPerDay: 850,
};

const EXHAUSTED = "Today's free AI allowance on this demo is used up. To keep going, add your own key in ⚙ AI model settings (it stays in your browser).";
const TOO_FAST = "You are sending requests faster than this demo allows. Wait a minute, or add your own key in ⚙ AI model settings.";
const UNAVAILABLE = "The demo's AI model is not answering right now. Try again in a moment, or add your own key in ⚙ AI model settings.";

/**
 * Take one model call from the budget, or refuse. Pure logic over a storage object with
 * the Durable Object storage API (get, put, deleteAll), so tests can pass a Map wrapper.
 *
 * :param storage: The storage.
 * :param visitor: A hash of the visitor's IP address.
 * :param limits: {perIpPerMinute, perIpPerDay, globalPerDay}.
 * :param nowMs: The time in milliseconds.
 * :param cost: Units this call costs against the daily budgets (the minute limit counts calls).
 * :return: {ok: true, used_today} or {ok: false, reason: "minute" | "ip-day" | "day"}.
 */
export async function takeFromBudget(storage, visitor, limits, nowMs = Date.now(), cost = 1) {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const minute = Math.floor(nowMs / 60_000);
  if ((await storage.get("day")) !== day) {
    await storage.deleteAll();
    await storage.put("day", day);
  }
  const keys = {global: "g", ipDay: `d:${visitor}`, ipMinute: `m:${visitor}:${minute}`};
  const counts = await storage.get([keys.global, keys.ipDay, keys.ipMinute]);
  const global = counts.get(keys.global) || 0;
  const ipDay = counts.get(keys.ipDay) || 0;
  const ipMinute = counts.get(keys.ipMinute) || 0;
  if (global + cost > limits.globalPerDay) {
    return {ok: false, reason: "day"};
  }
  if (ipDay + cost > limits.perIpPerDay) {
    return {ok: false, reason: "ip-day"};
  }
  if (ipMinute >= limits.perIpPerMinute) {
    return {ok: false, reason: "minute"};
  }
  await storage.put({[keys.global]: global + cost, [keys.ipDay]: ipDay + cost, [keys.ipMinute]: ipMinute + 1});
  return {ok: true, used_today: global + cost};
}

/**
 * The origins allowed to call the router, from the ALLOWED_ORIGINS variable.
 *
 * :param env: The Worker's environment.
 * :return: A Set of origins.
 */
function allowedOrigins(env) {
  return new Set(String(env.ALLOWED_ORIGINS || "").split(",").map((o) => o.trim()).filter(Boolean));
}

/**
 * The models the router serves, from the MODELS variable.
 *
 * :param env: The Worker's environment.
 * :return: The list of model names.
 */
function allowedModels(env) {
  return String(env.MODELS || "").split(",").map((m) => m.trim()).filter(Boolean);
}

/**
 * Response headers for the router, with CORS for an allowed origin.
 *
 * :param origin: The request's Origin, already checked, or "".
 * :param extra: More headers.
 * :return: The headers object.
 */
function routerHeaders(origin, extra = {}) {
  const headers = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    Vary: "Origin",
    ...extra,
  };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "POST, GET, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "600";
  }
  return headers;
}

/**
 * A plain-text refusal that the chat shows as written.
 *
 * :param text: The message.
 * :param status: The HTTP status.
 * :param origin: The allowed origin, or "".
 * :return: The Response.
 */
function refuse(text, status, origin) {
  return new Response(text, {status, headers: routerHeaders(origin, {"Content-Type": "text/plain; charset=utf-8"})});
}

/**
 * The part of an address that identifies a visitor: the whole IPv4 address, or the /64
 * network of an IPv6 address (one home or phone gets a whole /64).
 *
 * :param ip: The address.
 * :return: The key.
 */
export function visitorKey(ip) {
  if (!ip.includes(":")) {
    return ip;
  }
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail !== undefined && tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  return `${groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * A hash of the visitor's IP address, so the counters never hold an address.
 *
 * :param ip: The address.
 * :param salt: A per-deployment salt.
 * :return: A promise of 16 hex characters.
 */
async function visitorHash(ip, salt) {
  const data = new TextEncoder().encode(`${salt}|${ip}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return [...digest.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Keep only the message fields Workers AI understands.
 *
 * :param messages: The OpenAI-format messages from the runtime.
 * :return: The cleaned list.
 */
export function cleanMessages(messages) {
  return messages.map((m) => {
    const out = {role: m.role, content: typeof m.content === "string" ? m.content : m.content == null ? "" : JSON.stringify(m.content)};
    if (m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length) {
      out.tool_calls = m.tool_calls.map((t) => ({id: t.id, type: "function", function: {name: t.function?.name, arguments: typeof t.function?.arguments === "string" ? t.function.arguments : JSON.stringify(t.function?.arguments || {})}}));
    }
    if (m.role === "tool") {
      out.tool_call_id = m.tool_call_id;
      if (m.name) {
        out.name = m.name;
      }
    }
    return out;
  });
}

/**
 * Turn one chat completion into the OpenAI stream the runtime reads.
 *
 * :param completion: The OpenAI-format completion from Workers AI.
 * :param model: The model name.
 * :return: The SSE text.
 */
export function completionToSse(completion, model) {
  const message = completion?.choices?.[0]?.message || {};
  const id = completion?.id || `chatcmpl-${crypto.randomUUID()}`;
  const created = Math.floor(Date.now() / 1000);
  const chunk = (delta, finish = null, extra = {}) => `data: ${JSON.stringify({id, object: "chat.completion.chunk", created, model, choices: [{index: 0, delta, finish_reason: finish}], ...extra})}\n\n`;
  let text = chunk({role: "assistant", content: typeof message.content === "string" ? message.content : ""});
  const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  if (calls.length) {
    text += chunk({tool_calls: calls.map((t, index) => ({
      index,
      id: t.id || `call_${index}_${crypto.randomUUID().slice(0, 8)}`,
      type: "function",
      function: {name: t.function?.name || "", arguments: typeof t.function?.arguments === "string" ? t.function.arguments : JSON.stringify(t.function?.arguments || {})},
    }))});
  }
  const usage = completion?.usage ? {prompt_tokens: completion.usage.prompt_tokens, completion_tokens: completion.usage.completion_tokens, total_tokens: completion.usage.total_tokens} : undefined;
  text += chunk({}, calls.length ? "tool_calls" : "stop", usage ? {usage} : {});
  text += "data: [DONE]\n\n";
  return text;
}

/**
 * Handle /v1/*: the publisher-funded router.
 *
 * :param request: The Request.
 * :param env: The Worker's environment (AI, BUDGET, ALLOWED_ORIGINS, MODELS, IP_SALT).
 * :param ai: The function that runs a model: (model, input) => completion.
 * :return: A promise of the Response.
 */
export async function handleRouter(request, env, ai) {
  const url = new URL(request.url);
  const originHeader = request.headers.get("Origin") || "";
  const origin = allowedOrigins(env).has(originHeader) ? originHeader : "";
  const models = allowedModels(env);

  if (request.method === "OPTIONS") {
    return origin ? new Response(null, {status: 204, headers: routerHeaders(origin)}) : refuse("Origin not allowed.", 403, "");
  }
  if (url.pathname === "/v1/models" && request.method === "GET") {
    return new Response(JSON.stringify({object: "list", data: models.map((id) => ({id, object: "model", owned_by: "workers-ai"}))}), {headers: routerHeaders(origin, {"Content-Type": "application/json"})});
  }
  if (url.pathname !== "/v1/chat/completions" || request.method !== "POST") {
    return refuse("Not found.", 404, origin);
  }
  if (!origin) {
    return refuse("This model endpoint serves the Shortage Scout pages only. Use your own key with your own provider instead.", 403, "");
  }
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > LIMITS.bodyBytes) {
    return refuse("This chat got too long for the demo's model. Start a new chat, or add your own key in ⚙ AI model settings.", 413, origin);
  }
  const raw = await request.text();
  if (raw.length > LIMITS.bodyBytes) {
    return refuse("This chat got too long for the demo's model. Start a new chat, or add your own key in ⚙ AI model settings.", 413, origin);
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return refuse("The request is not valid JSON.", 400, origin);
  }
  if (!models.includes(body.model)) {
    return refuse(`The demo's router serves only ${models.join(", ")}. For other models, add your own key in ⚙ AI model settings.`, 400, origin);
  }
  if (!Array.isArray(body.messages) || !body.messages.length || body.messages.length > LIMITS.messages) {
    return refuse("This chat got too long for the demo's model. Start a new chat.", 413, origin);
  }
  if (body.tools && (!Array.isArray(body.tools) || body.tools.length > LIMITS.tools)) {
    return refuse("Too many tools for the demo's model.", 400, origin);
  }

  const visitor = await visitorHash(visitorKey(request.headers.get("CF-Connecting-IP") || "unknown"), env.IP_SALT || "shortage-scout");
  const stub = env.BUDGET.get(env.BUDGET.idFromName("global"));
  const limits = {
    perIpPerMinute: Number(env.PER_IP_PER_MINUTE || LIMITS.perIpPerMinute),
    perIpPerDay: Number(env.PER_IP_PER_DAY || LIMITS.perIpPerDay),
    globalPerDay: Number(env.GLOBAL_PER_DAY || LIMITS.globalPerDay),
  };
  const cost = Math.max(1, Math.ceil(raw.length / 3500));
  const taken = await stub.take(visitor, limits, cost);
  if (!taken.ok) {
    return refuse(taken.reason === "minute" ? TOO_FAST : EXHAUSTED, 429, origin);
  }

  const input = {messages: cleanMessages(body.messages), max_tokens: LIMITS.maxTokens, temperature: 0.2};
  // Reasoning models would spend the token budget on hidden thinking; agents here need
  // short, tool-calling replies.
  if (/gemma-4|glm-4|qwen3/.test(body.model)) {
    input.chat_template_kwargs = {enable_thinking: false};
  }
  if (Array.isArray(body.tools) && body.tools.length) {
    input.tools = body.tools.map((t) => ({type: "function", function: {name: t.function?.name, description: t.function?.description, parameters: t.function?.parameters}}));
    input.tool_choice = "auto";
  }
  let completion;
  try {
    completion = await ai(body.model, input);
  } catch (error) {
    const text = String(error?.message || error);
    console.log(JSON.stringify({event: "ai_error", model: body.model, error: text.slice(0, 300)}));
    if (/4006|neuron|daily free|allocation|quota|exceeded/i.test(text)) {
      return refuse(EXHAUSTED, 429, origin);
    }
    return refuse(UNAVAILABLE, 502, origin);
  }
  return new Response(completionToSse(completion, body.model), {headers: routerHeaders(origin, {"Content-Type": "text/event-stream; charset=utf-8", "X-Nsdeploy-LLM-Route": "publisher-funded"})});
}

