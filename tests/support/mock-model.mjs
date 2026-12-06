// A scripted stand-in for an LLM, for the local end-to-end test. It plays the three kinds
// of agents in this project (scout, medicine_matcher, a pharmacy stock desk) by reading
// the system prompt, the visitor's request and the tool results so far, and answers in
// the OpenAI chat-completions format. It lets the test exercise the real browser runtime,
// consent cards, bridges and windows without a model or a key.

/**
 * The text of a message's content.
 *
 * :param m: A message.
 * :return: The text.
 */
function text(m) {
  return typeof m?.content === "string" ? m.content : JSON.stringify(m?.content ?? "");
}

/**
 * A tool call.
 *
 * :param name: The tool name.
 * :param args: The arguments.
 * :param i: Its index in the reply.
 * :return: The OpenAI tool call.
 */
function call(name, args, i = 0) {
  return {id: `call_${name}_${Date.now()}_${i}`, type: "function", function: {name, arguments: JSON.stringify(args)}};
}

/**
 * A completion with content or tool calls.
 *
 * :param model: The model name.
 * :param content: Text, or "".
 * :param calls: Tool calls.
 * :return: The completion.
 */
function completion(model, content, calls = []) {
  return {id: `mock-${Date.now()}`, model, choices: [{index: 0, message: {role: "assistant", content, tool_calls: calls.length ? calls : undefined}, finish_reason: calls.length ? "tool_calls" : "stop"}], usage: {prompt_tokens: 0, completion_tokens: 0, total_tokens: 0}};
}

const CODE = /[A-Z]{2,5}-[A-Z]{3,6}-\d{2,3}/;

/**
 * Answer one model call.
 *
 * :param model: The model name.
 * :param input: {messages, tools}.
 * :return: The completion.
 */
export function mockModel(model, input) {
  const messages = input.messages || [];
  const system = text(messages.find((m) => m.role === "system"));
  const lastUserIndex = messages.map((m) => m.role).lastIndexOf("user");
  const request = text(messages[lastUserIndex]);
  const results = messages.slice(lastUserIndex + 1).filter((m) => m.role === "tool");
  const calledNames = messages.slice(lastUserIndex + 1).filter((m) => m.role === "assistant").flatMap((m) => (m.tool_calls || []).map((t) => t.function.name));
  const toolNames = (input.tools || []).map((t) => t.function.name);
  const partnerTools = toolNames.filter((n) => /pharmacy$/.test(n));

  if (system.includes("match a visitor's words to one product")) {
    if (!results.length) {
      return completion(model, "", [call("website_find_medicine", {query: request.slice(0, 150)})]);
    }
    const receipt = JSON.parse(text(results[0]));
    const r = receipt.result || {};
    if (r.matches?.length && !r.ambiguous) {
      const m = r.matches[0];
      return completion(model, `CODE ${m.code} | ${m.name} | ${m.prescription} | swaps: ${m.interchangeable_packs.join("; ")} | not a swap: ${m.not_interchangeable.join("; ") || "-"}`);
    }
    if (r.ambiguous) {
      return completion(model, `AMBIGUOUS ${r.matches.map((m) => m.code).join(", ")} | ask: which strength is on the pack?`);
    }
    return completion(model, "NO MATCH | ask for the name on the pack or prescription.");
  }

  if (system.includes("You are the stock desk of")) {
    const code = (request.match(CODE) || [])[0] || request;
    const wantsHold = /\b(hold|reserve)\b/i.test(request);
    if (!results.length) {
      if (wantsHold && toolNames.includes("website_reserve_for_pickup")) {
        const qty = Number((request.match(/(\d)\s*x/i) || [])[1] || 1);
        return completion(model, "", [call("website_reserve_for_pickup", {product: code, quantity: qty})]);
      }
      if (wantsHold && toolNames.includes("website_prefill_reservation")) {
        return completion(model, "", [call("website_prefill_reservation", {product: code, quantity: 1})]);
      }
      return completion(model, "", [call("website_check_stock", {product: code})]);
    }
    const receipt = JSON.parse(text(results[0]));
    const r = receipt.result || {};
    if (calledNames.includes("website_reserve_for_pickup")) {
      return completion(model, r.ok ? `HELD pickup code ${r.pickup_code}: ${r.quantity} x ${r.product}, held ${r.held_until}.` : `NOT HELD: ${r.reason || receipt.status}`);
    }
    if (calledNames.includes("website_prefill_reservation")) {
      return completion(model, r.ok ? "I filled in the pickup form. Type your name and press Reserve." : `I could not fill the form: ${r.reason}`);
    }
    if (!r.ok) {
      return completion(model, `STOCK ${code}: unknown · - · restock -\n${r.reason}`);
    }
    return completion(model, `STOCK ${r.code}: ${r.status.replace(/_/g, " ")} · ${r.opening} · restock ${r.restock_expected || "-"}\n${r.prescription}.`);
  }

  // The scout.
  const wantsHold = /\b(hold|reserve)\b/i.test(request);
  const history = messages.slice(0, lastUserIndex).map(text).join("\n");
  if (!results.length) {
    if (wantsHold) {
      const target = /night owl/i.test(request) ? "night_owl_pharmacy" : /harbor/i.test(request) ? "harbor_street_pharmacy" : "linden_pharmacy";
      const code = (request.match(CODE) || history.match(CODE) || ["IBU-SUSP-100"])[0];
      return completion(model, "", [call(target, {request: `Please hold 1 x ${code} for pickup.`})]);
    }
    return completion(model, "", [call("medicine_matcher", {request: request.slice(0, 200)})]);
  }
  const byName = (name) => messages.slice(lastUserIndex + 1).filter((m) => m.role === "tool" && (m.name === name));
  if (calledNames.includes("website_record_reservation")) {
    return completion(model, "Done: the pickup code is on the stock board.");
  }
  if (wantsHold) {
    const answer = text(results[results.length - 1]);
    const code = (answer.match(/[A-Z]{2}-[A-Z0-9]{4}\b/) || [])[0];
    const product = (request.match(CODE) || history.match(CODE) || ["IBU-SUSP-100"])[0];
    const pharmacy = calledNames.find((n) => /pharmacy$/.test(n));
    if (code && !calledNames.includes("website_record_reservation")) {
      return completion(model, "", [call("website_record_reservation", {pharmacy, product_code: product, pickup_code: code, held_until: "today"})]);
    }
    return completion(model, `The pharmacy did not hold it: ${answer.slice(0, 200)}`);
  }
  if (calledNames.includes("website_update_stock_board")) {
    return completion(model, "| Pharmacy | Shelf |\n|---|---|\n| see the stock board | |\nNight Owl Pharmacy has it and is open late.");
  }
  if (calledNames.includes("medicine_matcher") && !calledNames.some((n) => /pharmacy$/.test(n))) {
    const answer = text(results[0]);
    const code = (answer.match(CODE) || [])[0];
    if (!code || /AMBIGUOUS|NO MATCH/.test(answer)) {
      return completion(model, `Which one do you need? ${answer.slice(0, 200)}`);
    }
    return completion(model, "", partnerTools.map((name, i) => call(name, {request: `Stock check ${code}: in stock now? Open now?`}, i)));
  }
  // Partner answers are in: put them on the board.
  const code = (messages.slice(lastUserIndex + 1).map(text).join("\n").match(CODE) || ["IBU-SUSP-100"])[0];
  const answers = partnerTools.filter((n) => calledNames.includes(n)).map((name) => {
    const t = text(byName(name)[0]);
    const line = (t.match(/STOCK [A-Z0-9-]+: ([a-z ]+) · ([^·]*)· restock ([^"\\]*)/) || []);
    const status = (line[1] || "").trim().replace(/ /g, "_");
    return {pharmacy: name, status: status && status !== "unknown" ? status : "no_answer", opening: (line[2] || "").trim().slice(0, 80), restock: (line[3] || "-").trim().slice(0, 40)};
  });
  return completion(model, "", [call("website_update_stock_board", {product_code: code, answers})]);
}
