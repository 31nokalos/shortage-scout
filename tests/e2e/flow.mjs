#!/usr/bin/env node
// End-to-end check of the whole flow in a real browser, through the real runtime:
// hub page -> matcher agent -> consent cards -> three pharmacy networks on three other
// origins (bridge frames) -> stock board -> reservation in the pharmacy's own window ->
// pickup code on the board and on the pharmacy's page. Also checks a declined card, the
// pharmacy's own assistant, and that no pharmacy is contacted before its card is allowed.
//
//   Local (scripted mock model):  node tests/e2e/flow.mjs
//   Deployed (real model):        node tests/e2e/flow.mjs --prod
//
// It connects to the shared browser at GODMODE_BROWSER_CDP_URL (or launches nothing and
// fails), opens its own context and closes it afterwards.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PROD = process.argv.includes("--prod");
const SHOTS = process.argv.includes("--shots") ? path.join(ROOT, "video", "work", "shots") : null;
const config = JSON.parse(await readFile(path.join(ROOT, "sites.config.json"), "utf8"));
const env = config.envs[PROD ? "prod" : "local"];
const TURN_MS = PROD ? 150_000 : 30_000;

const requests = [];
let lastAsk = 0;
let servers = [];
if (!PROD) {
  const { startAll } = await import("../../scripts/dev.mjs");
  ({servers} = await startAll({log: (entry) => requests.push({...entry, at: Date.now()})}));
}

const results = [];
/**
 * Run one named check and record it.
 *
 * :param name: The check's name.
 * :param fn: The check.
 */
async function check(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({name, ok: true, ms: Date.now() - started});
    console.log(`ok   ${name}`);
  } catch (error) {
    results.push({name, ok: false, error: error.message});
    console.log(`FAIL ${name}\n     ${error.message.split("\n").join("\n     ")}`);
  }
}

const browser = await chromium.connectOverCDP(process.env.GODMODE_BROWSER_CDP_URL);
const context = await browser.newContext({viewport: {width: 1440, height: 900}});
const consoleErrors = [];

/**
 * Open a page in this test's own context.
 *
 * :param url: The address.
 * :return: A promise of the page.
 */
async function open(url) {
  const page = await context.newPage();
  page.on("console", (m) => {
    if (m.type() === "error") {
      consoleErrors.push(`${new URL(page.url() || url).host}: ${m.text()}`);
    }
  });
  page.on("pageerror", (e) => consoleErrors.push(`${url}: ${e.message}`));
  await page.goto(url, {waitUntil: "domcontentloaded"});
  return page;
}

/**
 * Send a chat message on a page with the assistant.
 *
 * :param page: The page.
 * :param message: The text.
 */
async function ask(page, message) {
  lastAsk = Date.now();
  await page.locator("#ns-input").fill(message);
  await page.locator("#ns-send").click();
}

/**
 * Answer every consent card as it appears, until the turn ends.
 *
 * :param page: The page.
 * :param answers: Map of label fragment -> "allow" | "always" | "decline"; default allow.
 * :param until: A function that resolves true when the turn is done.
 * :return: A promise of the labels seen.
 */
async function answerCards(page, answers, until, turnStart = Date.now()) {
  const seen = [];
  const deadline = Date.now() + TURN_MS;
  while (Date.now() < deadline) {
    const pending = page.locator(".ns-consent:not(.ns-action-window) .ns-consent-actions");
    if (await pending.count()) {
      const card = pending.first().locator("xpath=..");
      const title = await card.locator(".ns-consent-title").innerText();
      const host = await card.locator(".ns-consent-sub").innerText();
      seen.push(title);
      const key = Object.keys(answers).find((k) => title.includes(k));
      const decision = key ? answers[key] : "allow";
      // Nothing may reach a pharmacy before its card is answered.
      if (!PROD) {
        const site = Object.keys(env).find((id) => new URL(env[id]).host === host.split(" ")[0]);
        const early = requests.filter((r) => r.site === site && r.at >= turnStart);
        assert.equal(early.length, 0, `${site} was contacted before its card was answered: ${JSON.stringify(early[0])}`);
      }
      await card.locator(`button[data-d="${decision}"]`).click();
      continue;
    }
    if (await until()) {
      return seen;
    }
    await page.waitForTimeout(400);
  }
  throw new Error(`Turn did not finish in ${TURN_MS} ms. Cards seen: ${seen.join(" / ")}`);
}

/**
 * Whether the runtime is idle (Send is enabled and says Send).
 *
 * :param page: The page.
 * :return: A promise of a boolean.
 */
async function idle(page) {
  return page.evaluate(() => {
    const b = document.querySelector("#ns-send");
    return !!b && !b.disabled && b.textContent.trim() === "Send";
  });
}

/**
 * The board's rows as {name: {shelf, open, restock, held}}.
 *
 * :param page: The hub page.
 * :return: A promise of the rows.
 */
async function board(page) {
  return page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#board-rows tr")].map((tr) => {
    const td = tr.querySelectorAll("td");
    return [td[0].querySelector("a").textContent, {shelf: td[1].querySelector(".pill").innerText.trim(), restock: (td[1].querySelector("div")?.innerText || "").trim(), open: td[2].innerText.trim(), held: td[3].innerText.trim()}];
  })));
}

let hub;
let pickup = "";
try {
  await check("hub page loads and the assistant connects without a key (publisher-funded router)", async () => {
    hub = await open(`${env.hub}/`);
    await hub.waitForFunction(() => /connected/i.test(document.querySelector("#assistant-status")?.textContent || ""), null, {timeout: 20_000});
    const inUse = await hub.locator("#ns-in-use").textContent().catch(() => "");
    assert.match(inUse, /site|pays|paid/i, `In-use line: ${inUse}`);
    if (SHOTS) {
      await hub.screenshot({path: path.join(SHOTS, "01-hub.png")});
    }
  });

  await check("stock check fans out to three pharmacy networks after consent and fills the board", async () => {
    await ask(hub, "My 4-year-old has a fever. I need children's ibuprofen syrup tonight.");
    const cards = await answerCards(hub, {}, async () => (await idle(hub)) && (await board(hub))["Night Owl Pharmacy"].shelf !== "—", lastAsk);
    assert.equal(cards.length, 3, `Expected 3 consent cards, saw ${cards.length}: ${cards.join(" / ")}`);
    for (const name of ["Linden Pharmacy", "Harbor Street Pharmacy", "Night Owl Pharmacy"]) {
      assert.ok(cards.some((c) => c.includes(name)), `No card for ${name}`);
    }
    const rows = await board(hub);
    const product = await hub.locator("#board-product").innerText();
    assert.match(product, /IBU-SUSP-100/, `Board product: ${product}`);
    if (!PROD) {
      assert.equal(rows["Night Owl Pharmacy"].shelf, "In stock");
      assert.equal(rows["Linden Pharmacy"].shelf, "Out of stock");
      assert.equal(rows["Harbor Street Pharmacy"].shelf, "Few left");
    } else {
      for (const [name, row] of Object.entries(rows)) {
        assert.notEqual(row.shelf, "—", `${name} has no row: ${JSON.stringify(rows)}`);
      }
    }
    if (SHOTS) {
      await hub.screenshot({path: path.join(SHOTS, "02-board.png")});
    }
  });

  if (!PROD) {
    await check("pharmacies never received the visitor's chat, a key or an Authorization header", async () => {
      const toPharmacies = requests.filter((r) => r.site !== "hub");
      assert.ok(toPharmacies.length > 0);
      assert.equal(toPharmacies.filter((r) => r.auth).length, 0);
      const modelCalls = requests.filter((r) => r.path === "/v1/chat/completions");
      assert.ok(modelCalls.every((r) => r.site === "hub"), "A model call went to a pharmacy.");
      assert.equal(modelCalls.filter((r) => r.auth).length, 0, "The publisher-funded router got an Authorization header.");
    });
  }

  await check("hold at Night Owl: pharmacy window opens, name typed there, pickup code on the board", async () => {
    await ask(hub, "Please hold one bottle of the children's ibuprofen syrup IBU-SUSP-100 for me at Night Owl Pharmacy.");
    const deadline = Date.now() + TURN_MS;
    let popup = null;
    while (Date.now() < deadline && !popup) {
      const card = hub.locator(".ns-consent:not(.ns-action-window) .ns-consent-actions");
      if (await card.count()) {
        await card.first().locator('button[data-d="allow"]').click();
      }
      const openButton = hub.locator('.ns-action-window button[data-d="open"]');
      if (await openButton.count()) {
        [popup] = await Promise.all([context.waitForEvent("page", {timeout: 15_000}), openButton.first().click()]);
        break;
      }
      await hub.waitForTimeout(400);
    }
    assert.ok(popup, "The pharmacy's window never opened.");
    await popup.waitForSelector("#reserve-window-name", {timeout: 20_000});
    assert.equal(new URL(popup.url()).origin, env.nightowl, `Window origin ${popup.url()}`);
    if (SHOTS) {
      await popup.setViewportSize({width: 900, height: 700}).catch(() => {});
      await popup.screenshot({path: path.join(SHOTS, "03-window.png")});
    }
    await popup.fill("#reserve-window-name", "Alex Example");
    await popup.click("button[type=submit]");
    await hub.waitForFunction(() => [...document.querySelectorAll("#board-rows tr td:nth-child(4)")].some((td) => /[A-Z]{2}-[A-Z0-9]{4}/.test(td.textContent)), null, {timeout: TURN_MS});
    const rows = await board(hub);
    pickup = (rows["Night Owl Pharmacy"].held.match(/NO-[A-Z0-9]{4}/) || [])[0];
    assert.ok(pickup, `No Night Owl pickup code on the board: ${JSON.stringify(rows)}`);
    const chat = await hub.locator("#ns-msgs").innerText();
    assert.ok(!chat.includes("Alex Example"), "The visitor's name reached the chat.");
    if (SHOTS) {
      await hub.screenshot({path: path.join(SHOTS, "04-held.png")});
    }
  });

  await check("the reservation shows on Night Owl's own page (same browser)", async () => {
    const owl = await open(`${env.nightowl}/`);
    await owl.waitForSelector("#reservations li", {timeout: 10_000});
    const text = await owl.locator("#reservations").innerText();
    assert.ok(text.includes(pickup), `Reservations: ${text}`);
    assert.ok(text.includes("Alex Example"));
    await owl.close();
  });

  await check("a declined card is honoured: nothing is sent to that pharmacy", async () => {
    const page = await open(`${env.hub}/`);
    await page.waitForFunction(() => /connected/i.test(document.querySelector("#assistant-status")?.textContent || ""), null, {timeout: 20_000});
    const before = requests.filter((r) => r.site === "linden").length;
    await ask(page, "Is there a salbutamol inhaler anywhere in Larkfield right now?");
    await answerCards(page, {"Linden Pharmacy": "decline"}, async () => (await idle(page)) && (await board(page))["Night Owl Pharmacy"].shelf !== "—", lastAsk);
    const rows = await board(page);
    assert.equal(rows["Linden Pharmacy"].shelf, "No answer", JSON.stringify(rows));
    if (!PROD) {
      assert.equal(requests.filter((r) => r.site === "linden").length, before, "Linden was contacted after a decline.");
    }
    await page.close();
  });

  await check("a pharmacy's own page: its stock desk answers from its own shelf", async () => {
    const linden = await open(`${env.linden}/`);
    await linden.waitForFunction(() => /connected/i.test(document.querySelector("#assistant-status")?.textContent || ""), null, {timeout: 20_000});
    await ask(linden, "Is IBU-SUSP-200 in stock, and are you open now?");
    const deadline = Date.now() + TURN_MS;
    while (Date.now() < deadline && !(await idle(linden) && (await linden.locator("#ns-msgs .ns-msg.bot").count()) > 1)) {
      await linden.waitForTimeout(400);
    }
    const reply = await linden.locator("#ns-msgs").innerText();
    assert.match(reply, /in stock|in_stock/i, reply.slice(-400));
    if (SHOTS) {
      await linden.screenshot({path: path.join(SHOTS, "05-linden.png")});
    }
    await linden.close();
  });

  await check("no uncaught page errors", async () => {
    const serious = consoleErrors.filter((e) => !/favicon|password field|agent-manifest\.json|ERR_ABORTED/i.test(e));
    assert.equal(serious.length, 0, serious.join("\n"));
  });
} finally {
  await context.close();
  for (const s of servers) {
    s.close();
  }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} e2e checks passed (${PROD ? "deployed sites, real model" : "local sites, scripted model"}).`);
process.exit(failed.length ? 1 : 0);
