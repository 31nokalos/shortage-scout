#!/usr/bin/env node
// Local stand-in for the four Cloudflare Workers, for development and the e2e test.
// Serves dist/local/<site>/public with the rules of its _headers file, the pharmacies'
// /api/* and the hub's /v1/* router. By default the router answers with the scripted mock
// model (tests/support/mock-model.mjs); with --live it calls Cloudflare Workers AI through
// the REST API using wrangler's login (for manual checks only).
//
//   node scripts/build.mjs --env local && node scripts/dev.mjs [--live]

import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handlePharmacyApi } from "../src/server/pharmacy-server.js";
import { handleRouter, takeFromBudget } from "../src/server/router.js";
import { mockModel } from "../tests/support/mock-model.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".hocon": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8"};

/**
 * Parse a Cloudflare _headers file into [{path, headers}].
 *
 * :param text: The file text.
 * :return: The rules.
 */
export function parseHeaders(text) {
  const rules = [];
  let current = null;
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) {
      continue;
    }
    if (!/^\s/.test(line)) {
      current = {path: line.trim(), headers: {}};
      rules.push(current);
    } else if (current) {
      const i = line.indexOf(":");
      current.headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return rules;
}

/**
 * A Map-backed storage with the Durable Object storage API used by takeFromBudget.
 *
 * :return: The storage.
 */
function memoryStorage() {
  const map = new Map();
  return {
    async get(key) {
      if (Array.isArray(key)) {
        return new Map(key.filter((k) => map.has(k)).map((k) => [k, map.get(k)]));
      }
      return map.get(key);
    },
    async put(key, value) {
      if (typeof key === "object") {
        for (const [k, v] of Object.entries(key)) {
          map.set(k, v);
        }
      } else {
        map.set(key, value);
      }
    },
    async deleteAll() {
      map.clear();
    },
  };
}

/**
 * Call Workers AI through the REST API with wrangler's OAuth login (manual checks only).
 *
 * :param model: The model.
 * :param input: The input.
 * :return: A promise of the completion.
 */
async function liveAi(model, input) {
  const config = readFileSync(path.join(os.homedir(), "Library/Preferences/.wrangler/config/default.toml"), "utf8");
  const token = (config.match(/oauth_token = "([^"]+)"/) || [])[1];
  const account = process.env.CF_ACCOUNT_ID;
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {method: "POST", headers: {Authorization: `Bearer ${token}`, "Content-Type": "application/json"}, body: JSON.stringify(input)});
  const body = await response.json();
  if (!body.success) {
    throw new Error(JSON.stringify(body.errors));
  }
  return body.result;
}

/**
 * Turn a Node request into a fetch Request.
 *
 * :param req: The Node request.
 * :param origin: The server's origin.
 * :return: A promise of the Request.
 */
async function toRequest(req, origin) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === "string") {
      headers.set(k, v);
    }
  }
  headers.set("CF-Connecting-IP", req.socket.remoteAddress || "127.0.0.1");
  return new Request(new URL(req.url, origin), {method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body});
}

/**
 * Send a fetch Response through a Node response.
 *
 * :param res: The Node response.
 * :param response: The Response.
 */
async function send(res, response) {
  const headers = {};
  response.headers.forEach((v, k) => {
    headers[k] = v;
  });
  res.writeHead(response.status, headers);
  res.end(Buffer.from(await response.arrayBuffer()));
}

/**
 * Start one site's server.
 *
 * :param site: {id, dir, origin, kind}.
 * :param options: {live, log}.
 * :return: A promise of the server.
 */
export async function startSite(site, options = {}) {
  const pub = path.join(site.dir, "public");
  const rules = parseHeaders(await readFile(path.join(pub, "_headers"), "utf8").catch(() => ""));
  const url = new URL(site.origin);
  let pharmacy = null;
  let env = null;
  if (site.kind === "pharmacy") {
    pharmacy = JSON.parse(await readFile(path.join(site.dir, "worker", "inventory.json"), "utf8"));
  } else {
    const config = JSON.parse(await readFile(path.join(site.dir, "wrangler.jsonc"), "utf8"));
    const storage = memoryStorage();
    env = {...config.vars, BUDGET: {idFromName: () => "global", get: () => ({take: (v, l, c) => takeFromBudget(storage, v, l, Date.now(), c)})}, ...(options.envOverrides || {})};
  }
  const server = http.createServer(async (req, res) => {
    try {
      const request = await toRequest(req, site.origin);
      const pathname = new URL(request.url).pathname;
      options.log?.({site: site.id, method: req.method, path: pathname, origin: req.headers.origin || "", auth: !!req.headers.authorization});
      if (pharmacy) {
        const api = await handlePharmacyApi(request, pharmacy);
        if (api) {
          return send(res, api);
        }
      }
      if (env && (pathname === "/v1" || pathname.startsWith("/v1/"))) {
        return send(res, await handleRouter(request, env, options.live ? liveAi : async (m, i) => mockModel(m, i)));
      }
      let file = path.join(pub, decodeURIComponent(pathname));
      if (!file.startsWith(pub)) {
        res.writeHead(403).end();
        return;
      }
      let info = await stat(file).catch(() => null);
      if (info?.isDirectory()) {
        file = path.join(file, "index.html");
        info = await stat(file).catch(() => null);
      }
      if (!info) {
        res.writeHead(404, {"Content-Type": "text/plain"}).end("Not found");
        return;
      }
      const headers = {"Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store"};
      for (const rule of rules) {
        if (rule.path === pathname || (rule.path === "/" && pathname === "/")) {
          Object.assign(headers, rule.headers);
        }
      }
      res.writeHead(200, headers);
      res.end(await readFile(file));
    } catch (error) {
      console.error(error);
      res.writeHead(500).end(String(error));
    }
  });
  await new Promise((resolve) => server.listen(Number(url.port), url.hostname === "localhost" ? "127.0.0.1" : url.hostname, resolve));
  return server;
}

/**
 * Start all four local sites.
 *
 * :param options: {live, log, envOverrides}.
 * :return: A promise of {servers, env}.
 */
export async function startAll(options = {}) {
  const config = JSON.parse(await readFile(path.join(ROOT, "sites.config.json"), "utf8"));
  const env = config.envs.local;
  const dist = path.join(ROOT, "dist", "local");
  const servers = [];
  for (const id of ["hub", "linden", "harbor", "nightowl"]) {
    servers.push(await startSite({id, dir: path.join(dist, id), origin: env[id], kind: id === "hub" ? "hub" : "pharmacy"}, options));
  }
  return {servers, env};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const live = process.argv.includes("--live");
  const {env} = await startAll({live});
  console.log(`Local sites (${live ? "live Workers AI" : "scripted mock model"}):`);
  for (const [id, origin] of Object.entries(env)) {
    console.log(`  ${id.padEnd(9)} ${origin}/`);
  }
}
