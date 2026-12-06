#!/usr/bin/env node
// Validates the deployed sites the way other sites and the challenge's checks see them:
//  1. the skill's check_partner.mjs on each live network URL (as any site, and as the hub),
//  2. CORS on the public agent files, a CSP on the pages, framing allowed for bridge/,
//  3. the publisher-funded router refuses other origins and other models.
//   node scripts/validate.mjs [--local]
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(await readFile(path.join(ROOT, "sites.config.json"), "utf8"));
const envName = process.argv.includes("--local") ? "local" : "prod";
const env = config.envs[envName];
const NETWORKS = {hub: "shortage_scout", linden: "linden_pharmacy", harbor: "harbor_street_pharmacy", nightowl: "night_owl_pharmacy"};
const CHECK = path.join(ROOT, "vendor", "agentify-website", "scripts", "check_partner.mjs");
let failures = 0;

/**
 * Record one result.
 *
 * :param ok: Whether it passed.
 * :param name: What was checked.
 * :param detail: Extra text on failure.
 */
function report(ok, name, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `\n     ${detail}`}`);
  if (!ok) {
    failures += 1;
  }
}

for (const [id, network] of Object.entries(NETWORKS)) {
  const url = `${env[id]}/${network}`;
  for (const origin of id === "hub" ? [null] : [null, env.hub]) {
    let out = "";
    let ok = true;
    try {
      out = execFileSync(process.execPath, [CHECK, url, ...(origin ? ["--origin", origin] : [])], {encoding: "utf8"});
    } catch (error) {
      ok = false;
      out = `${error.stdout || ""}${error.stderr || ""}`;
    }
    const last = out.trim().split("\n").at(-1);
    report(ok && /^OK:/.test(last) && !/ERROR:/.test(out), `check_partner ${url}${origin ? ` --origin ${origin}` : " (any site)"}`, out.split("\n").filter((l) => /ERROR|WARNING|FAILED/.test(l)).join("\n     ") || last);
  }
  for (const file of ["agent-manifest.json", `${network}.network.json`, "links.json", "agent-mcp.json", ".well-known/nsdeploy.json"]) {
    const res = await fetch(`${env[id]}/${file}`, {headers: {Origin: "https://some-other-site.example"}});
    report(res.ok && res.headers.get("access-control-allow-origin") === "*", `${id}: ${file} is public with CORS *`, `${res.status} ${res.headers.get("access-control-allow-origin")}`);
  }
  if (envName === "prod") {
    const page = await fetch(`${env[id]}/`);
    const csp = page.headers.get("content-security-policy") || "";
    report(page.ok && /script-src 'self'/.test(csp), `${id}: page has a restrictive CSP`, csp);
    const bridge = await fetch(`${env[id]}/bridge/action-bridge.html`);
    report(bridge.ok && !bridge.headers.get("x-frame-options") && !/frame-ancestors/.test(bridge.headers.get("content-security-policy") || ""), `${id}: bridge/ can be framed by callers`);
  }
}

const router = `${env.hub}/v1/chat/completions`;
const body = JSON.stringify({model: config.model, messages: [{role: "user", content: "ping"}]});
const foreign = await fetch(router, {method: "POST", headers: {"Content-Type": "application/json", Origin: "https://evil.example"}, body});
report(foreign.status === 403 && !foreign.headers.get("access-control-allow-origin"), "router refuses a foreign origin", String(foreign.status));
const model = await fetch(router, {method: "POST", headers: {"Content-Type": "application/json", Origin: env.hub}, body: JSON.stringify({model: "@cf/openai/gpt-oss-120b", messages: [{role: "user", content: "ping"}]})});
report(model.status === 400, "router refuses a model the networks do not name", String(model.status));
const big = await fetch(router, {method: "POST", headers: {"Content-Type": "application/json", Origin: env.hub}, body: JSON.stringify({model: config.model, messages: [{role: "user", content: "x".repeat(120_000)}]})});
report(big.status === 413, "router refuses an oversized request", String(big.status));
const stock = await fetch(`${env.nightowl}/api/stock?product=IBU-SUSP-100`, {headers: {Origin: "https://evil.example"}});
const stockBody = await stock.text();
report(stock.ok && !stock.headers.get("access-control-allow-origin") && !/"qty"/.test(stockBody), "pharmacy stock API sends bands, no counts, no CORS", stockBody.slice(0, 200));
const hold = await fetch(`${env.nightowl}/api/reservations`, {method: "POST", headers: {"Content-Type": "application/json", Origin: "https://evil.example"}, body: JSON.stringify({product: "IBU-SUSP-100", quantity: 1})});
report(hold.status === 403, "pharmacy refuses a reservation posted from another origin", String(hold.status));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll validation checks passed.");
process.exit(failures ? 1 : 0);
