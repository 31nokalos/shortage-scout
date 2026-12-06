# Concept: Shortage Scout

**Tagline:** Ask once. Every pharmacy's own agent checks its own shelf. Find the medicine
that is actually in stock tonight, without a platform in the middle.

## The problem (real, specific, recurring)
Medicine shortages are now chronic: in 2023–2025 hundreds of products were on the EU and US
shortage lists at the same time (children's fever syrups, amoxicillin suspension, salbutamol
inhalers, ADHD and GLP-1 drugs). The lived reality for a parent at 8 pm with a feverish child
is: phone or drive to pharmacy after pharmacy. Each pharmacy knows its own shelf, but:
- there is no neutral way to ask all of them at once — the big platforms that aggregate
  stock want commissions and the full inventory feed, which small independent pharmacies
  won't or can't give;
- a plain website cannot help: each site only knows itself, the visitor has to know product
  codes, strengths and which products are interchangeable, and the answers live on N sites.

## Why this needs an *agentic* web (not a chatbot)
- **Each pharmacy publishes its own agent network** (agent-manifest.json + network JSON) and
  shares exactly one read with the world through its action bridge: a stock check that runs
  the pharmacy's own code on the pharmacy's own origin and answers with a coarse band
  ("in stock" / "few left" / "out — restock Thu") — never counts, never the inventory list.
  This is the "privacy-preserving query across organisations" pattern NANDA/MIT talk about,
  built only from today's web (CORS, iframes, popups).
- **Shortage Scout (the caller site)** turns a vague need ("kids' ibuprofen syrup, she's 4")
  into an exact product group with a pharmacist-style matcher agent (same active
  ingredient + strength + form only; never "close enough"), then fans out to the pharmacies'
  agents — each after a consent card that names the pharmacy's origin and the exact request.
  The pharmacy networks run in the visitor's browser on the visitor's (or the site's) model.
- **The reservation happens on the pharmacy's own origin**: a shared irreversible write opens
  the pharmacy's window where the visitor types their name; the chat only gets a pickup code.
  Personal data never passes through any agent.
- **No registry, no platform cut, no hidden ranking:** BYOK means the recommendation is
  made by the visitor's model, not by a marketplace paid for placement.
- The pharmacies can be called by *any* agentic site (stock read shared with `*`): a
  pediatrician's site, a care-home planner, a health-insurer bot, a directory like Agent Atlas.

## Demo in < 2 minutes
1. Hub page "Shortage Scout — Larkfield". Visitor types: "My 4-year-old has a fever. I need
   children's ibuprofen syrup tonight."
2. Matcher agent resolves → "Ibuprofen 100 mg/5 ml oral suspension, OTC, 2 interchangeable
   products"; it refuses to treat 200 mg/5 ml as equivalent (shows safety).
3. Three consent cards (Linden Pharmacy, Harbor Street Pharmacy, Night Owl Pharmacy, each on its
   own origin) → visitor clicks Allow / Always allow → "Agents working for you" shows the
   three peer networks running; the **Stock board** on the page fills in live:
   Linden: out (restock in 3 days) · Harbor: few left, closes 18:30 · Night Owl: in stock,
   open until 23:00 (on duty tonight).
4. "Reserve one at Night Owl" → Night Owl's own window opens (its origin, its form), visitor
   types a name, confirms → chat + board show pickup code NO-xxxx.
5. Show the pharmacy site itself: the same agent desk works on its own page, and the
   public files (agent-manifest.json, network JSON, bridge) are what made it callable.

## Architecture (all zero cost)
- 4 origins on Cloudflare Workers (free plan): hub `shortage-scout-agentic` and three
  pharmacy sites `linden-pharmacy-agentic`, `harbor-pharmacy-agentic`,
  `nightowl-pharmacy-agentic` (static assets + `_headers` for CORS/CSP).
- Reference runtime (cognizant agentify-website runtime, unchanged, Apache-2.0).
- Hub network `shortage_scout` = 2 agents: `scout` (front, fan-out, board updates) +
  `medicine_matcher` (internal; formulary knowledge) + 3 peer-network tools.
  Site actions: `find_medicine` (read), `list_pharmacies` (read), `suggest_pharmacy` (write);
  the stock board is filled by the page from each pharmacy's own tool results (runtime trace).
- Each pharmacy network = 1 front agent with bridge reads `check_stock`, `get_pharmacy_info`
  (callerOrigins `*`) and bridge write `reserve_for_pickup` (irreversible, own window,
  callerOrigins = hub only). Same actions locally on the pharmacy's own page.
- Inference: **publisher-funded default router** = hub Worker `/v1/chat/completions` proxy to
  Cloudflare Workers AI (free tier, hard-capped by Cloudflare; plus our own per-IP and daily
  limits, model allow-list, max_tokens, body-size cap, origin allow-list, 429 text/plain).
  **BYOK** via the runtime's settings panel (Otari / OpenRouter / OpenAI / any compatible).
- **Community contribution: "Stock Desk kit"** — one command turns a pharmacy's (or any
  shop's) profile + inventory JSON into a complete, validated agentic stock desk (manifest,
  network, bridge with a privacy-banded stock read and an own-window reservation write,
  page, tests). The three pharmacies are generated with it.

## Fit to judging criteria
- **Tech implementation:** full use of the spec — multi-origin peer loading, consent cards,
  bridge reads + own-window writes, sly_data never crosses, publisher-funded + BYOK router,
  validator (`build_network --check`, `check_partner`) passing on all four sites, e2e tests.
- **Design:** one coherent product: chat + live stock board + reservation, mobile friendly,
  pharmacy pages look like real small-business sites.
- **Impact:** concrete audience (parents, carers, chronic patients; independent pharmacies)
  and a concrete failure of today's web; the kit lets any pharmacy join in minutes.
- **Idea quality:** agents as *privacy-preserving shelf oracles*, not chat skins; the
  matcher refuses unsafe substitutions; nothing personal ever leaves the pharmacy window.

## Honest limits (stated on the site)
Fictional town and synthetic stock; not medical advice; dosing questions go to a
pharmacist; real deployment needs pharmacies' PMS integration (the kit's `check_stock`
is the single function to wire).
