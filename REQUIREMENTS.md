# Open Agentic Web Challenge — what is required

Sources read on 2026-12-06: Devpost overview, /rules, /resources, /updates (incl. the
Nov 24 office-hour Q&A), and github.com/cognizant-ai-labs/agentic-web @ 973af21
(README, docs/worldwide_agentic_web_mvp_spec.md = MVP Profile 0.3, skills/agentify-website,
examples/). `/details/faqs` returns 404; the FAQ lives on /resources and in the repo README.

## Dates
- Submission deadline: **Mon 11 Jan 2027, 08:00 PST (16:00 UTC)**. Edits allowed until then.
- Judging: 11–18 Jan 2027. Winners ~19 Jan (announced at Davos).
- Site must stay live at least until **18 Jan 2027 17:00 PT** (longer if a winner is asked).

## Stage 1 (pass/fail, partly automated): a conforming open agentic website
Public URL that contains:
1. A publicly accessible conforming **`.json` agent-network file** (Neuro SAN HOCON data
   model, resolved, data-only; agents in top-level `tools`, each with `name`,
   `function.description` + JSON-Schema `parameters`, `instructions`, `tools`).
2. **`agent-manifest.json`** at the site base: `networks[]` with `name`, `front_man`,
   `hocon` (path to the network JSON); `llm_router`; `peer_policy` / `allowed_peers`.
   Served with `Access-Control-Allow-Origin: *`. Also `links.json` (peer link map).
3. A **runtime** that runs the network in the browser (JS): parse + validate, agent loop
   with tool calls and agent-to-agent delegation, site actions with JSON Schema +
   effect (read/write/irreversible) and runtime-owned confirmation, bounded execution
   (depth, invocations, remote calls, time), fail-closed, consent before any third-party
   origin, sly_data deny-by-default across sites.
4. An **interface** for users (or agents) to interact with the network.
5. Optional: an interface to configure LLM router / model / key (BYOK). Key only ever sent
   to the chosen router, never to peers, URLs, prompts, traces.
6. The network **interacts with the website** (site actions), optionally with other agentic
   sites (peer-network URL in `tools`, consent card), and/or can be called by others
   (bridge page + shared actions + CORS).
- MVP interop checks (spec §6): two-agent network + manifest on HTTPS host; runs with the
  site's default router (and BYOK if offered); calls an internal agent and a grounded
  capability (MCP or site action); loads an exact named network from a second origin after
  approval; key never reaches the peer; private context absent at peer; invalid network,
  cycle, over-budget and denied origin stop with visible errors.
- Validation: the repo's `skills/agentify-website/scripts/build_network.mjs --check`
  (own files) and `check_partner.mjs <network URL>` (live site as other sites see it).
  An "official, simpler validation tool" is promised before the deadline — re-run it then.
- Reference runtime (`skills/agentify-website/runtime/`, Apache-2.0, patched nsdeploy)
  may be copied unchanged; own runtime allowed. Only hard requirement: spec compliance.

## Models / keys / cost
- Any LLM. The challenge model is **bring-your-own-key** (visitors pay). A site MAY offer a
  publisher-funded default router (`llm_router.publisher_funded: true`) via a proxy that
  must have its own limits (hard cap, per-visitor limit, model allow-list, max_tokens,
  request size limit, 429 text/plain when exhausted). Judges are told they pay their own
  tokens, so BYOK must work well; a free demo path is a bonus.
- Small models should work: keep agents simple, few tools each.

## Stage 2 judging (equal weight; tie-break in this order)
1. **Technological implementation** – how well built, how effectively it uses the spec.
2. **Design** – complete, coherent product experience, not a tech demo.
3. **Potential impact** – credible, specific real problem for a real audience, solved in
   what is demonstrated; community tools/services shared count here.
4. **Quality of the idea** – creative, non-obvious use of an agentic website; understanding
   of the problem space.
Office hours: "Usefulness. Show a problem agents solve that the plain site can't."
Judges read the description first; automated ranking may be used → the text must address
every criterion explicitly. Visible agent communication, consent cards and approvals help.

## Deliverables on Devpost
- URL of the public agentic website (HTTPS).
- Text description of features/functionality (English).
- **Video < 2:00** (judges need not watch beyond 2:00), on **YouTube, public**, showing the
  project running in a browser, with the **entrant explaining it**. Overview page says
  "(not AI generated)"; office hours said "A voiceover tool is fine" → safest: owner records
  the narration himself. No third-party trademarks or copyrighted music.
- One or more screenshots.
- If Otari used: Otari account email + one problem faced. (We do not use Otari.)
- Optional: extra community tools/services built, described + linked (counts for impact).
- Code repo is not explicitly required, but "everything you build is open source" → a
  public repo is expected (owner approval needed to make it public).
- Eligibility: owner must not be an employee of Cognizant/Mozilla/MIT/AWS/UT Austin/AI
  Commons or affiliates (else Employee Prize only). Project must be new in the period.
