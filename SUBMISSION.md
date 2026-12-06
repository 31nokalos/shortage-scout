# Devpost submission draft: Shortage Scout

**Name:** Shortage Scout

**Tagline (≤ 200 chars):** Ask once. Every pharmacy's own agent checks its own shelf. Find the medicine that is actually in stock tonight, with no platform in the middle.

**Live site:** https://shortage-scout-agentic.zuhause-server.workers.dev/
**Pharmacy sites (each its own origin and agent network):**
- https://linden-pharmacy-agentic.zuhause-server.workers.dev/ (`/linden_pharmacy`)
- https://harbor-pharmacy-agentic.zuhause-server.workers.dev/ (`/harbor_street_pharmacy`)
- https://nightowl-pharmacy-agentic.zuhause-server.workers.dev/ (`/night_owl_pharmacy`)

**Agent network JSON:** https://shortage-scout-agentic.zuhause-server.workers.dev/shortage_scout.network.json
**Manifest:** https://shortage-scout-agentic.zuhause-server.workers.dev/agent-manifest.json
**Code:** https://github.com/31nokalos/shortage-scout (Apache-2.0; to be made public before submitting)
**Otari:** not used (optional). The runtime's settings panel offers it as one BYOK option.
**Video:** YouTube link TBD (draft: `video/demo.mp4`, 1:29)

**Testing instructions for judges:** Open the live site and click "Children's ibuprofen syrup tonight". No key is needed: the site pays for a small model (Cloudflare Workers AI, `@cf/google/gemma-4-26b-a4b-it`). That free allowance is shared and capped per day, so if it is used up, add your own key in ⚙ AI model settings (below). Allow the three consent cards, watch the stock board fill in, then type "Please hold one bottle for me at Night Owl Pharmacy", allow the card, click **Open Night Owl Pharmacy**, type any name and confirm. To use your own model, open ⚙ AI model settings (Otari, OpenRouter, OpenAI or any OpenAI-compatible router that allows browser calls; pick a model that does tool calls). Works with small models; tested on a 26B MoE (4B active).

---

## Inspiration

Medicine shortages stopped being news and became routine: children's fever syrups, amoxicillin suspension, salbutamol inhalers and newer drugs have all been short at the same time in Europe and the US. The experience on the ground is always the same: a parent at 8 pm, a feverish child, and phone call after phone call to pharmacies that each know their own shelf. Each pharmacy has a website, but a website only knows itself. The platforms that aggregate stock want the full inventory feed and a commission, and decide the ranking; most small independent pharmacies stay out.

The Open Agentic Web asks what a site can do when it publishes its own agents. For a pharmacy the answer is small and powerful: publish one question others may ask ("is this exact product on your shelf?") and answer it with your own code, on your own site, without handing anyone your inventory.

## What it does

- **You ask in your own words** on Shortage Scout: "My 4-year-old has a fever, I need children's ibuprofen syrup tonight."
- **A matcher agent pins the exact product** from a formulary with deterministic filters: an ingredient, form or strength the visitor names must match exactly, so "ibuprofen 200 mg tablets" or "amoxicillin 125 mg/5 ml" get "not listed, ask a pharmacist" instead of the nearest product, and the double-strength 200 mg/5 ml syrup is never a swap for the 100 mg/5 ml one. When the words fit several products ("ibuprofen syrup for my 10-year-old", "insulin") it asks which one is on the pack. It never gives dosing advice.
- **Each pharmacy's own agent answers.** Shortage Scout asks three pharmacy websites, each on its own origin with its own published agent network. Before anything is sent, a consent card names the pharmacy, its host and the exact request. The pharmacy's network then runs in your browser; its stock check runs the pharmacy's own code on the pharmacy's own site (bridge frame) and answers with a band: in stock, few left, or out with a restock date. Never a count.
- **A live stock board** on the page fills in as the pharmacies answer. The page fills it itself from each pharmacy's own stock-check result (read from the runtime's trace and bound to that pharmacy's origin), not from the model's summary; the scout agent only adds a "suggested" marker.
- **Hold it where it is.** Ask to hold it and the pharmacy's own window opens. You type your name there, not in the chat; the pharmacy's server checks the shelf and issues a pickup code, and the chat and the board only get that code. (Demo: the server keeps no record, and your name stays in your browser, where the pharmacy's page shows your hold.)
- **Every pharmacy is a full agentic website on its own:** a page with its own stock desk agent, opening hours, a stock search and a pickup form the agent can fill in for you.
- **Callable by anyone:** a pediatrician's site, a care-home planner or a directory can add a pharmacy's network URL to its agent's tools, or run the whole `shortage_scout` network in its own visitors' browsers.

## How we built it

- **Spec artifacts on four origins:** each site publishes `agent-manifest.json`, a resolved `<network>.network.json` (Neuro SAN HOCON data model, built from a `.hocon`), `links.json`, `agent-mcp.json` and `.well-known/nsdeploy*.json`, with CORS for callers, a strict CSP on the pages and a locked-down sandbox worker.
- **Runtime:** the challenge's agentify-website browser runtime (patched nsdeploy), copied unchanged into each site. It validates the networks, runs the agent loop, shows consent cards, runs partner networks on the caller's model and step limit, and fails closed.
- **Networks:** Shortage Scout's `shortage_scout` has two agents (`scout` front agent + internal `medicine_matcher`) and three partner-network tools listed in `allowed_peers` (`peer_policy: closed`). Site actions: `find_medicine`, `list_pharmacies` (reads) and `suggest_pharmacy` (a page write the visitor can clear). Each pharmacy network has one stock-desk agent with `check_stock`, `get_pharmacy_info` and `prefill_reservation` on its own page.
- **Bridge sharing:** each pharmacy shares its two reads with every site (they only say what the pharmacy would say on the phone) and shares the irreversible `reserve_for_pickup` only with Shortage Scout, as an own-window write with `confirmsInWindow`.
- **Privacy:** exact counts live only in each pharmacy's Cloudflare Worker (`/api/stock` returns bands, no CORS, and a pharmacy with few left holds one pack, so a refusal never reveals the count); names are typed only on the pharmacy's origin; no `sly_data` crosses sites. Partner requests carry a product code: the agents are instructed never to include personal data, and the visitor sees each request on its consent card before anything is sent.
- **Pluggable inference:** the default router is a publisher-funded proxy (`llm_router.publisher_funded`) on Cloudflare Workers AI's free tier (a free account cannot be billed). An origin allow-list stops other web pages; for scripts, a Durable Object enforces a per-visitor minute limit and daily budgets weighted by request size (IPv6 counted per /64, IPs hashed with a secret salt), plus a model allow-list, its own `max_tokens` and a body-size cap. Limits answer `429 text/plain`, pointing to BYOK. BYOK goes only to the visitor's router; with BYOK nothing passes through Shortage Scout's servers.
- **Stock Desk kit (shared with the community):** `kit/make-stock-desk.mjs` turns a pharmacy's profile and inventory into a complete, validated agentic site plus a self-contained Worker in one command. The three pharmacies are generated with it. It currently uses the shared demo formulary (`src/shared/formulary.js`), which a real deployment replaces with its national product list.
- **Tests:** 40 unit and conformance tests (matcher hard filters, stock bands, opening hours, pharmacy API, router limits, the skill's `build_network.mjs --check` on every site, no keys or counts in public files, the kit); a Playwright end-to-end test through the real runtime (consent cards, nothing sent before Allow, decline honoured, bridge frames, the pharmacy window, the pickup code on both sites), run locally with a scripted model and live against the deployed sites with the real model (7/7); `check_partner.mjs` passes for all four live network URLs.

## Challenges we ran into

- **Small models and multi-agent fan-out:** a 26B MoE model has to call a matcher, three partner networks, a board update and answer within the runtime's 90-second budget. Short, single-purpose agents and a one-line `STOCK` format that pharmacies begin their answers with made the hand-offs reliable.
- **"Close enough" is dangerous here:** matching "kids' ibuprofen syrup" must never land on the double-strength syrup. We moved that judgement out of the model into a deterministic formulary with explicit non-interchangeable groups, and made the matcher ask rather than decide by age.
- **Thinking models eat budgets:** the model spent the whole token budget on hidden reasoning until the proxy switched thinking off.
- **Truthful boards:** letting the model copy answers onto the page invites copying errors (or a dishonest peer marking competitors out of stock). The board now reads each pharmacy's own tool result from the runtime's trace, bound to that pharmacy's origin.
- **The partner limit:** the runtime allows 4 partner calls per message, so a real town needs a directory that picks the nearest pharmacies first (see What's next).
- **Free inference without abuse:** a public router URL invites scripts, so the proxy enforces exact limits through a single Durable Object and never forwards credentials.

## Accomplishments that we're proud of

- A real cross-origin agent conversation a non-technical visitor can follow: consent cards, the agents panel, the board filling in, and the pharmacy's own window.
- Pharmacies keep their inventory private and still answer any agent that asks.
- All four sites pass the challenge's own validator and partner check, and the whole flow passes end to end on the live sites with a real model.
- The kit: one command from inventory file to agentic site.

## What we learned

- The agentic web is most useful where the knowledge is spread over many small sites that will never feed a central platform.
- Consent cards and own-origin windows are not friction: they are what makes it safe to let an agent talk to a pharmacy on your behalf.
- Deterministic code should own the facts and the risky decisions; the model should route, explain and ask.

## What's next

- Wire the kit's `check_stock` to real pharmacy management systems through an authenticated MCP endpoint, and add signed manifests so callers can verify a pharmacy's identity (NANDA Index).
- Shortage-aware alternatives approved by a pharmacist (e.g. a different pack size), never a different strength.
- Directory discovery: find the participating pharmacies nearest the visitor through a registry (NANDA Index, Agent Atlas) and ask the closest four, instead of a fixed list.
- A pharmacy-side record of holds (staff view) instead of the demo's browser-only record.
- Other "who has it" problems with the same kit: baby formula, insulin pens, spare parts at repair shops.

## Built with

`javascript` `html5` `css3` `json` `hocon` `neuro-san` `nsdeploy` `open-agentic-web` `cloudflare-workers` `cloudflare-workers-ai` `durable-objects` `gemma` `node.js` `playwright`

## How the project addresses each judging criterion (for the description)

- **Technological implementation:** four conforming sites, two-agent caller network, three cross-origin peer networks, bridge reads and an own-window write, publisher-funded + BYOK inference, validator and e2e tests passing on the live sites.
- **Design:** one coherent flow (ask → approve → board → hold → pickup code), readable consent cards, a stock board filled from the pharmacies' own results, pharmacy sites that work for people too.
- **Potential impact:** a specific, recurring problem (medicine shortages) for a specific audience (parents, carers, chronic patients, independent pharmacies), plus the Stock Desk kit for anyone to reuse.
- **Quality of the idea:** agents as privacy-preserving shelf oracles owned by each pharmacy, not a chatbot on top of a database; the risky judgement (interchangeability) is deterministic.

---

## Video narration (owner: please record this in your own voice)

The draft video uses a macOS synthetic voice as a placeholder. The Devpost overview says the
video "must include the Entrant explaining the Project (not AI generated)", so record these
lines yourself and replace `video/work/audio/<scene>.wav` (or narrate over `video/work/video_only.mp4`), then run `python3 video/build.py`.

1. problem: "Medicine shortages are the new normal: fever syrups, antibiotics, inhalers. At night, parents phone pharmacy after pharmacy. Each pharmacy knows its own shelf, but no website can ask them all."
2. ask: "This is Shortage Scout, an open agentic website. I ask in my own words. A matcher agent pins the exact product: same ingredient, strength and form. It never swaps in the double strength syrup."
3. consent: "Each pharmacy is its own website, with its own published agent network. Nothing is sent until I allow it, on a card that names the pharmacy and the exact question."
4. board: "Their networks run right here in my browser, and each stock check runs the pharmacy's own code on its own site. They answer with a band, never a count. Night Owl has it, open until eleven."
5. hold: "I ask Night Owl to hold one. After another card, Night Owl's own window opens."
6. window: "I type my name there, not in the chat, and confirm. The chat and the board only get the pickup code."
7. pharmacy: "On Night Owl's site, the hold is waiting. Its manifest and network are public, so any agentic site, like a doctor's office, can call it."
8. close: "No platform in the middle. Pharmacies keep their data. You keep control of the model, the contacts and your name. The demo pays for a small model, or bring your own key. And the Stock Desk kit turns any pharmacy's inventory into an agentic site with one command."

Screenshots for Devpost: `video/screenshots/01.jpg` … `06.jpg`.
