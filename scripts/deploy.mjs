#!/usr/bin/env node
// Builds the prod sites and deploys the four Workers named in sites.config.json.
// Only these four names are ever deployed; the script refuses any other.
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(await readFile(path.join(ROOT, "sites.config.json"), "utf8"));
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
execFileSync(process.execPath, [path.join(ROOT, "scripts", "build.mjs"), "--env", "prod"], {stdio: "inherit"});
for (const id of ["linden", "harbor", "nightowl", "hub"]) {
  if (only.length && !only.includes(id)) {
    continue;
  }
  const dir = path.join(ROOT, "sites", id);
  const wrangler = JSON.parse(await readFile(path.join(dir, "wrangler.jsonc"), "utf8"));
  if (wrangler.name !== config.workers[id] || !wrangler.name.endsWith("-agentic")) {
    throw new Error(`Refusing to deploy unexpected Worker name ${wrangler.name}.`);
  }
  console.log(`\n== deploy ${wrangler.name}`);
  execFileSync("npx", ["wrangler", "deploy"], {cwd: dir, stdio: "inherit"});
}
