// The Stock Desk kit makes a complete, valid site for a new shop from a profile alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { makeStockDesk } from "../../kit/make-stock-desk.mjs";

test("kit: a new pharmacy profile becomes a validated agentic site and a self-contained Worker", async () => {
  const out = await mkdtemp(path.join(os.tmpdir(), "stockdesk-"));
  try {
    const profile = {
      id: "elm", network: "elm_pharmacy", front_man: "elm_pharmacy_desk", name: "Elm Pharmacy", prefix: "EL",
      tagline: "Test pharmacy.", address: "1 Elm Street", phone: "555-0100", area: "Elm", distance_km: 1,
      hours: {mon: ["08:00", "18:00"], tue: null, wed: null, thu: null, fri: null, sat: null, sun: null},
      services: ["Prescriptions"], theme: {primary: "#123456", accent: "#eeeeee", icon: "E"},
      inventory: {"CET-TAB-10-30": {qty: 9}},
    };
    const result = await makeStockDesk({profile, origin: "https://elm.example", router: "https://hub.example/v1", reserveCallers: ["https://hub.example"], out, model: "test-model", quiet: true, workerName: "elm-test"});
    assert.equal(result.networkUrl, "https://elm.example/elm_pharmacy");
    for (const f of ["public/agent-manifest.json", "public/elm_pharmacy.network.json", "public/bridge/action-bridge.html", "public/bridge/bridge-actions.js", "public/runtime/index.js", "public/_headers", "worker/index.js", "worker/stock.js", "wrangler.jsonc"]) {
      await stat(path.join(out, f));
    }
    const profileJs = await readFile(path.join(out, "public", "js", "profile.js"), "utf8");
    assert.ok(!profileJs.includes("qty"), "The inventory must stay out of public/.");
    const inventory = JSON.parse(await readFile(path.join(out, "worker", "inventory.json"), "utf8"));
    assert.equal(inventory.inventory["CET-TAB-10-30"].qty, 9);
    const worker = await import(path.join(out, "worker", "pharmacy-server.js"));
    const res = await worker.handlePharmacyApi(new Request("https://elm.example/api/stock?product=CET-TAB-10"), inventory);
    assert.equal((await res.json()).status, "in_stock");
  } finally {
    await rm(out, {recursive: true, force: true});
  }
});
