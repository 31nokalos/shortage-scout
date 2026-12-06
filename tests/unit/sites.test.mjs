// Checks the built prod sites (sites/) against the spec and this project's own rules,
// including the agentify-website skill's validator (build_network.mjs --check).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SKILL = path.join(ROOT, "vendor", "agentify-website");
const config = JSON.parse(await readFile(path.join(ROOT, "sites.config.json"), "utf8"));
const env = config.envs.prod;
const SITES = ["hub", "linden", "harbor", "nightowl"];
const json = async (...p) => JSON.parse(await readFile(path.join(ROOT, "sites", ...p), "utf8"));

/**
 * Every file under a folder.
 *
 * :param dir: The folder.
 * :return: A promise of paths.
 */
async function files(dir) {
  const out = [];
  for (const entry of await readdir(dir, {withFileTypes: true})) {
    const p = path.join(dir, entry.name);
    out.push(...(entry.isDirectory() ? await files(p) : [p]));
  }
  return out;
}

for (const site of SITES) {
  test(`${site}: the skill's validator passes (build_network.mjs --check)`, async () => {
    const manifest = await json(site, "public", "agent-manifest.json");
    const name = manifest.networks[0].name;
    const pub = path.join(ROOT, "sites", site, "public");
    const out = execFileSync(process.execPath, [path.join(SKILL, "scripts", "build_network.mjs"), path.join(pub, `${name}.hocon`), "--manifest", path.join(pub, "agent-manifest.json"), "--runtime", path.join(pub, "runtime"), "--check"], {encoding: "utf8"});
    assert.ok(!/ERROR:|WARNING:/.test(out), out);
    assert.match(out, /OK: these files are up to date/);
  });

  test(`${site}: manifest follows the spec's minimum public files and inference rules`, async () => {
    const m = await json(site, "public", "agent-manifest.json");
    const n = m.networks[0];
    assert.ok(n.name && n.front_man && n.hocon);
    const network = await json(site, "public", n.hocon.replace("./", ""));
    assert.ok(network.tools.some((t) => t.name === n.front_man), "front_man is an agent of the network");
    assert.equal(m.peer_policy.mode, "closed");
    assert.equal(m.llm_router.publisher_funded, true);
    assert.notEqual(m.llm_router.byok_router, m.llm_router.base_url, "A visitor key must never go to the publisher's proxy.");
    assert.equal(m.llm_router.base_url, `${env.hub}/v1`);
    assert.equal(m.deployment.mode, "static");
    assert.equal(m.actions.bridge, "./bridge/action-bridge.html");
    const headers = await readFile(path.join(ROOT, "sites", site, "public", "_headers"), "utf8");
    for (const file of ["/agent-manifest.json", `/${n.name}.network.json`, "/links.json"]) {
      assert.match(headers, new RegExp(`${file.replace(/[.]/g, "\\.")}\\n  Access-Control-Allow-Origin: \\*`), file);
    }
    assert.match(headers, /\/runtime\/sandbox-worker\.js\n  Content-Security-Policy: default-src 'none'/);
    assert.match(headers, /script-src 'self'/);
    for (const t of network.tools.flatMap((a) => a.tools || []).filter((t) => typeof t === "string" && t.includes("://"))) {
      assert.ok(t.startsWith("https://"), `Peer URL must be https in prod: ${t}`);
    }
  });

  test(`${site}: no secrets, keys or exact inventory in the public files`, async () => {
    const pub = path.join(ROOT, "sites", site, "public");
    for (const file of await files(pub)) {
      if (!/\.(js|json|html|hocon|css)$/.test(file) || file.includes(`${path.sep}runtime${path.sep}`)) {
        continue;
      }
      const text = await readFile(file, "utf8");
      assert.ok(!/"qty"\s*:/.test(text), `Inventory count in ${file}`);
      assert.ok(!/\b(sk-[A-Za-z0-9]{10,}|sk-or-|otk_[a-z0-9]|AIza[0-9A-Za-z_-]{20,}|Bearer [A-Za-z0-9._-]{20,})/.test(text), `Key-like string in ${file}`);
      assert.ok(!/oauth_token|IP_SALT\s*[:=]\s*["'][^"']+/.test(text), `Secret in ${file}`);
    }
  });
}

test("hub: two-agent network, three https peers in allowed_peers with consent labels", async () => {
  const m = await json("hub", "public", "agent-manifest.json");
  const network = await json("hub", "public", "shortage_scout.network.json");
  assert.deepEqual(network.tools.map((t) => t.name), ["scout", "medicine_matcher"]);
  const scout = network.tools[0];
  assert.ok(scout.tools.includes("medicine_matcher"));
  const peers = scout.tools.filter((t) => t.includes("://"));
  assert.equal(peers.length, 3);
  assert.deepEqual(m.allowed_peers.sort(), peers.map((p) => new URL(p).origin).sort());
  for (const p of peers) {
    assert.ok(network.link_labels[p], `No consent label for ${p}`);
  }
});

test("pharmacies: reservations are shared only with the hub, never with every site", async () => {
  for (const site of ["linden", "harbor", "nightowl"]) {
    const callers = await readFile(path.join(ROOT, "sites", site, "public", "bridge", "callers.js"), "utf8");
    const list = JSON.parse(callers.match(/RESERVE_CALLERS = (\[[\s\S]*?\]);/)[1]);
    assert.deepEqual(list, [env.hub]);
    assert.match(callers, new RegExp(env.hub.replace(/[.]/g, "\\.")));
    const bridge = await readFile(path.join(ROOT, "sites", site, "public", "bridge", "reserve-window.js"), "utf8");
    assert.match(bridge, /callerOrigins: RESERVE_CALLERS/);
    assert.match(bridge, /effect: "irreversible"/);
  }
});

test("hub router: Workers config binds AI and the budget, allows only the four origins and one model", async () => {
  const w = await json("hub", "wrangler.jsonc");
  assert.equal(w.name, "shortage-scout-agentic");
  assert.equal(w.ai.binding, "AI");
  assert.deepEqual(w.vars.ALLOWED_ORIGINS.split(",").sort(), Object.values(env).sort());
  assert.equal(w.vars.MODELS, config.model);
  const net = await json("hub", "public", "shortage_scout.network.json");
  assert.equal(net.llm_config.model_name, config.model);
});
