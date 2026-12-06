# Shortage Scout

**Ask once. Every pharmacy's own agent checks its own shelf.**

Shortage Scout is an open agentic website for medicine shortages. A visitor says what they
need in their own words ("my 4-year-old has a fever, I need children's ibuprofen syrup
tonight"). A matcher agent pins the exact product (same ingredient, strength and form,
never "close enough"); then, after the visitor approves each one on a consent card, the
agent networks of three independent pharmacy websites run in the visitor's browser and
check their own shelves through their own code. The answers land on a live stock board,
and the visitor can hold the medicine in that pharmacy's own window. The pharmacy never
reveals a count, the visitor's name never passes through an agent, and there is no
platform in the middle.

Built for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/) on the
[Worldwide Agentic Web MVP spec (Profile 0.3)](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md).

| Site | URL | Network URL |
| --- | --- | --- |
| Shortage Scout (caller) | https://shortage-scout-agentic.zuhause-server.workers.dev/ | `…/shortage_scout` |
| Linden Pharmacy | https://linden-pharmacy-agentic.zuhause-server.workers.dev/ | `…/linden_pharmacy` |
| Harbor Street Pharmacy | https://harbor-pharmacy-agentic.zuhause-server.workers.dev/ | `…/harbor_street_pharmacy` |
| Night Owl Pharmacy | https://nightowl-pharmacy-agentic.zuhause-server.workers.dev/ | `…/night_owl_pharmacy` |

Larkfield and its pharmacies are fictional; the stock is synthetic. Nothing here is medical
advice.

## How it uses the spec

- **Four origins, four published networks.** Each site serves `agent-manifest.json`, a
  resolved `<network>.network.json` (Neuro SAN HOCON data model, built from the `.hocon`
  next to it), `links.json`, `agent-mcp.json` and `.well-known/nsdeploy*.json`, all with
  `Access-Control-Allow-Origin: *`.
- **Browser runtime.** The agentify-website runtime (patched nsdeploy, Apache-2.0) is copied
  unchanged into each site's `runtime/`. It validates the network, runs the agent loop,
  shows consent cards, enforces step/partner/time limits and fails closed.
- **Two-agent caller network.** `shortage_scout` = `scout` (front) + `medicine_matcher`
  (internal agent with the formulary rules) + three partner-network tools (the pharmacies'
  network URLs, listed in `allowed_peers`, `peer_policy: closed`, labelled for the consent card).
- **Site actions.** The hub registers `find_medicine`, `list_pharmacies` (reads) and
  `suggest_pharmacy` (a page write the visitor can clear). The stock board itself is filled
  by the page from each pharmacy's own `check_stock` result in the runtime's trace, bound to
  that pharmacy's origin, so the model cannot misreport a shelf.
  Each pharmacy registers `check_stock`, `get_pharmacy_info` and `prefill_reservation`.
- **Bridge sharing.** Each pharmacy shares `check_stock` and `get_pharmacy_info` with every
  site (`callerOrigins: ["*"]`: they say only what the pharmacy would say on the phone),
  and shares `reserve_for_pickup` (irreversible) only with Shortage Scout. That write opens
  the pharmacy's own window, where the visitor types their name; the chat gets only the
  pickup code.
- **Private data stays private.** The inventory with exact counts lives only in each
  pharmacy's Worker (`/api/stock` answers with a band: in stock, few left, out, with a
  restock date). No `sly_data` crosses sites; partner requests carry a product code only.
- **Pluggable inference.** Default router = Shortage Scout's publisher-funded proxy
  (`llm_router.publisher_funded: true`) on Cloudflare Workers AI's free tier. BYOK works
  through the runtime's settings panel (Otari, OpenRouter, OpenAI, any OpenAI-compatible
  router that allows browser calls); a visitor's key goes only to their router.
- **Callable by others.** Any agentic site can add a pharmacy's network URL to its tools
  (or `…/shortage_scout` to run the whole search in its own visitor's browser).

## The publisher-funded router (`src/server/router.js`)

Accepts `POST /v1/chat/completions` (OpenAI format) only from the four sites' origins, only
for the model the networks name, up to 96 KB per request, with its own `max_tokens`
(900) and thinking switched off. A Durable Object enforces 30 calls/min per visitor and
daily budgets in units of ~1,000 input tokens (250 per visitor, 850 in total, inside Workers
AI's free allocation; the free account itself stops at the allocation, so nothing can be
billed). IPs are hashed with a secret salt, IPv6 is counted per /64. The Origin check stops
other web pages, not scripts; the budgets bound what a script can take. Limits answer `429 text/plain`, which
the chat shows as written, pointing the visitor to their own key. It never forwards an
`Authorization` header.

## The Stock Desk kit (`kit/make-stock-desk.mjs`)

One command turns a shop's profile + inventory into a complete open agentic site: page,
manifest, network, bridge (banded stock read for every site, own-window reservation for
named callers), runtime, CSP/CORS `_headers`, and a self-contained Worker that keeps the
counts server-side. The three pharmacies are generated with it.

```sh
node kit/make-stock-desk.mjs data/pharmacies/linden.json \
  --origin https://my-pharmacy.example --router https://my-proxy.example/v1 \
  --reserve-callers https://shortage-scout.example --out dist/my-pharmacy --worker-name my-pharmacy
cd dist/my-pharmacy && npx wrangler deploy
```

## Repository layout

```
src/shared/        formulary (product groups + matcher), opening hours, stock bands
src/hub/           Shortage Scout page, page object, site actions, bridge reads
src/pharmacy/      pharmacy page, actions, bridge (stock read, reservation window)
src/server/        pharmacy API, publisher-funded router, hub Worker
data/pharmacies/   the three pharmacies' profiles and synthetic inventories
kit/               Stock Desk kit
scripts/           build (prod -> sites/, local -> dist/local), dev servers, deploy, validate
sites/             built prod sites (public/ = static files, worker/, wrangler.jsonc)
tests/unit/        node:test: matcher, stock, hours, API, router limits, built sites, kit
tests/e2e/         Playwright flow through the real runtime (local mock model or prod)
vendor/            agentify-website skill (validator scripts, runtime, templates)
```

## Run and test

Node 22+.

```sh
npm install
node scripts/build.mjs --env prod && node scripts/build.mjs --env local
npm test                          # unit + spec checks (incl. build_network.mjs --check)
node scripts/dev.mjs              # four local sites on :8810-8813 with a scripted model
node tests/e2e/flow.mjs           # e2e against the local sites (needs GODMODE_BROWSER_CDP_URL or a CDP browser)
node scripts/validate.mjs         # check_partner.mjs + headers + router limits on the live sites
node tests/e2e/flow.mjs --prod    # e2e against the live sites with the real model
node scripts/deploy.mjs           # build prod and deploy the four Workers
```

## Limits

- Tab-scoped like every browser runtime: nothing runs after the tab closes.
- `write` site actions (the suggestion marker, the pharmacy form prefill) run without a
  dialog, as in the reference runtime; they only change what this visitor sees.
- The demo formulary is fixed and small; the matcher refuses rather than guesses.
- Reservations are a demo: the pharmacy server issues a pickup code and keeps no record;
  the visitor's name stays in their browser.
- Partner calls are limited by the runtime to 4 per message (we use 3).

## License

Apache-2.0. See `LICENSE` and `NOTICE`.
