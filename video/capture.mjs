#!/usr/bin/env node
// Records the demo footage from the live sites with the real model, scene by scene, as
// screenshots with timestamps (video/work/frames/<scene>/). build.py fits each
// scene to its voice-over and assembles the video.
//   node video/capture.mjs
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const WORK = path.join(DIR, "work", "frames");
const HUB = "https://shortage-scout-agentic.zuhause-server.workers.dev";
const OWL = "https://nightowl-pharmacy-agentic.zuhause-server.workers.dev";

await rm(WORK, {recursive: true, force: true});
const browser = await chromium.connectOverCDP(process.env.GODMODE_BROWSER_CDP_URL);
const context = await browser.newContext({viewport: {width: 1536, height: 864}, deviceScaleFactor: 1.25});

const frames = [];
let scene = "pre";
let active = null;
const sessions = new Map();

let recording = true;
/**
 * Screenshot the active page in a loop (about 8 to 10 frames a second).
 */
async function recorder() {
  while (recording) {
    const page = active;
    if (!page || page.isClosed()) {
      await new Promise((r) => setTimeout(r, 50));
      continue;
    }
    try {
      const buf = await page.screenshot({type: "jpeg", quality: 85, timeout: 5000});
      if (page !== active) {
        continue;
      }
      const dir = path.join(WORK, scene);
      await mkdir(dir, {recursive: true});
      const file = path.join(dir, `${String(frames.length).padStart(5, "0")}.jpg`);
      frames.push({scene, file, t: Date.now() / 1000});
      await writeFile(file, buf);
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

/**
 * Kept for symmetry: pages need no setup for the screenshot recorder.
 *
 * :param page: The page.
 */
async function record(page) {
  sessions.set(page, true);
}

/**
 * Switch the scene, keeping the last frame as the new scene's first.
 *
 * :param id: The scene id.
 */
async function setScene(id) {
  const last = frames.at(-1);
  scene = id;
  if (last) {
    const dir = path.join(WORK, id);
    await mkdir(dir, {recursive: true});
    const file = path.join(dir, `${String(frames.length).padStart(5, "0")}.jpg`);
    const {copyFile} = await import("node:fs/promises");
    await copyFile(last.file, file);
    frames.push({scene: id, file, t: Date.now() / 1000});
  }
}

const pause = (page, ms) => page.waitForTimeout(ms);
const idle = (page) => page.evaluate(() => {
  const b = document.querySelector("#ns-send");
  return !!b && !b.disabled && b.textContent.trim() === "Send";
});

const hub = await context.newPage();
active = hub;
await record(hub);
const loop = recorder();

// Scene 1: title card, then the hub's hero.
await setScene("problem");
await hub.setContent(`<html><body style="margin:0;height:100vh;display:grid;place-items:center;background:linear-gradient(135deg,#e6f4f2,#f3f8ff);font-family:system-ui,-apple-system,sans-serif;color:#17202b">
<div style="text-align:center;max-width:1100px">
<div style="font-size:30px;color:#0b4f4a;font-weight:700;letter-spacing:.5px">Open Agentic Web Challenge</div>
<h1 style="font-size:84px;margin:12px 0 8px">Shortage Scout</h1>
<div style="font-size:36px">Ask once. Every pharmacy's own agent checks its own shelf.</div>
<div style="margin-top:46px;display:flex;gap:18px;justify-content:center;font-size:24px">
<span style="background:#fff;border:1px solid #dde3ea;border-radius:999px;padding:10px 22px">Fever syrup: out</span>
<span style="background:#fff;border:1px solid #dde3ea;border-radius:999px;padding:10px 22px">Amoxicillin: out</span>
<span style="background:#fff;border:1px solid #dde3ea;border-radius:999px;padding:10px 22px">Inhaler: call back tomorrow</span>
</div></div></body></html>`);
await pause(hub, 6500);
await hub.goto(`${HUB}/`);
await hub.waitForFunction(() => /connected/i.test(document.querySelector("#assistant-status")?.textContent || ""), null, {timeout: 30_000});
await pause(hub, 5500);

// Scene 2: the question and the matcher.
await setScene("ask");
await hub.evaluate(() => window.scrollTo({top: document.querySelector("#assistant").offsetTop - 70, behavior: "smooth"}));
await pause(hub, 900);
await hub.locator("#ns-input").click();
await hub.locator("#ns-input").pressSequentially("My 4-year-old has a fever. I need children's ibuprofen syrup tonight.", {delay: 38});
await pause(hub, 500);
await hub.locator("#ns-send").click();
const cards = hub.locator(".ns-consent:not(.ns-action-window) .ns-consent-actions");
await cards.first().waitFor({timeout: 120_000});

// Scene 3: three consent cards.
await setScene("consent");
for (let i = 0; i < 3; i += 1) {
  await cards.first().waitFor({timeout: 120_000});
  await pause(hub, i === 0 ? 3200 : 1600);
  await cards.first().locator('button[data-d="allow"]').click();
}

// Scene 4: the board fills.
await setScene("board");
for (let i = 0; i < 300 && !(await idle(hub) && (await hub.locator("#board-rows .pill.ok, #board-rows .pill.warn, #board-rows .pill.bad").count()) >= 3); i += 1) {
  await pause(hub, 400);
}
await pause(hub, 4000);

// Scene 5: hold at Night Owl in its own window.
await setScene("hold");
await hub.locator("#ns-input").click();
await hub.locator("#ns-input").pressSequentially("Please hold one bottle for me at Night Owl Pharmacy.", {delay: 34});
await hub.locator("#ns-send").click();
let popup = null;
for (let i = 0; i < 400 && !popup; i += 1) {
  if (await cards.count()) {
    await pause(hub, 1200);
    await cards.first().locator('button[data-d="allow"]').click();
  }
  const open = hub.locator('.ns-action-window button[data-d="open"]');
  if (await open.count()) {
    await pause(hub, 1500);
    [popup] = await Promise.all([context.waitForEvent("page"), open.first().click()]);
  }
  await pause(hub, 300);
}
await popup.setViewportSize({width: 1536, height: 864}).catch(() => {});
await record(popup);
await setScene("window");
active = popup;
await popup.waitForSelector("#reserve-window-name", {timeout: 30_000});
await pause(popup, 2500);
await popup.locator("#reserve-window-name").pressSequentially("Alex Morgan", {delay: 70});
await pause(popup, 700);
await popup.click("button[type=submit]");
await pause(hub, 1800);
// Cut the wait for the model (the chat records the code): resume once the board shows it.
active = null;
await hub.bringToFront();
await hub.waitForFunction(() => [...document.querySelectorAll("#board-rows td:nth-child(4)")].some((td) => /[A-Z]{2}-[A-Z0-9]{4}/.test(td.textContent)), null, {timeout: 120_000});
active = hub;
for (let i = 0; i < 100 && !(await idle(hub)); i += 1) {
  await pause(hub, 300);
}
await pause(hub, 3500);

// Scene 6: Night Owl's own site.
await setScene("pharmacy");
const owl = await context.newPage();
await record(owl);
active = owl;
await owl.goto(`${OWL}/`);
await owl.waitForSelector("#reservations li", {timeout: 20_000});
await pause(owl, 3500);
await owl.evaluate(() => window.scrollTo({top: document.querySelector(".agents-box").offsetTop - 80, behavior: "smooth"}));
await pause(owl, 3500);
await owl.goto(`${OWL}/agent-manifest.json`);
await pause(owl, 3000);

// Scene 7: privacy, BYOK and the kit.
await setScene("close");
active = hub;
await hub.bringToFront();
await hub.evaluate(() => window.scrollTo({top: document.querySelector(".privacy").offsetTop - 90, behavior: "smooth"}));
await pause(hub, 4000);
const settings = hub.locator('[data-ns-slot="settings"] summary, [data-ns-slot="settings"] .ns-settings-toggle').first();
if (await settings.count()) {
  await settings.scrollIntoViewIfNeeded();
  await settings.click().catch(() => {});
  await pause(hub, 4500);
}
await hub.evaluate(() => window.scrollTo({top: document.querySelector("#kit").offsetTop - 70, behavior: "smooth"}));
await pause(hub, 5500);

recording = false;
await loop;
await writeFile(path.join(DIR, "work", "frames.json"), JSON.stringify(frames, null, 1));
console.log(`Captured ${frames.length} frames:`, Object.entries(frames.reduce((a, f) => ({...a, [f.scene]: (a[f.scene] || 0) + 1}), {})).map(([k, v]) => `${k} ${v}`).join(", "));
await context.close();
process.exit(0);
