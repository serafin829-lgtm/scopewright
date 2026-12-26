# Scopewright

**A proposal that shows its work.**

Scopewright turns a messy client brief into a scoped, priced proposal for a web studio. It structures the request, prices it from a fixed catalog, and flags contradictions before anyone sends a number the brief cannot support.

Built for the [Nebius AI Builder Hackathon](https://nebiusaibuilderhackathon.devpost.com/).

| | |
|---|---|
| Live demo | https://scopewright.serafin829.workers.dev/ |
| Real deployment of the same idea | https://kreativawebs.com/presupuesto/ |
| Demo video (2:12, English narration and subtitles) | [`scopewright_nebius_demo.mp4`](scopewright_nebius_demo.mp4) |
| Health check | https://scopewright.serafin829.workers.dev/api/health |
| License | MIT |

## The problem

Studios and local service businesses quote from messy messages: WhatsApp notes, emails, voice-note transcripts. The expensive mistake is not slow writing. It is sending a price for a scope the brief already contradicts.

The sample brief used throughout this project:

> We are a dental clinic. We need a calm website in Spanish and English, online booking, and a page for treatments. Budget is tight, under 2000 euros, and we want it live in two weeks. We do not want a shop.

Booking, a second language, a two-week deadline and a 2,000 EUR ceiling cannot all be true at once. Scopewright returns a catalog total of **3,813 EUR** and **two contradictions**, and places the client's own sentences next to the findings, so the studio resolves the conflict before a fixed price goes out.

## What it does

1. **Structures the brief.** Business, project type, features, pages, budget ceiling, deadline, explicit exclusions and decision maker.
2. **Prices from a fixed catalog.** Base package (landing 900, business 1,800, booking 2,600, shop 3,400 EUR), add-ons (second language, copywriting, local SEO, payments, editable content, photo direction) and a 25 % rush line when the deadline is 14 days or less.
3. **Flags contradictions.** Budget below the scoped work, a brief that both asks for and rejects a shop, rush delivery combined with a tight budget, a second language on a very small budget.
4. **Lists missing decisions.** Audience, delivery date, budget ceiling, launch pages, who approves.
5. **Writes the proposal.** Scope, out of scope, assumptions and the next step.
6. **Shows a run ledger.** Mode (`nebius`, `rehearsal` or `rehearsal-fallback`), model, latency and every step taken.

## Architecture: deterministic core + Nebius Token Factory

The design rule is simple: **the language model may structure the brief, it never sets the price.**

```
Browser
  |  POST /api/scope { brief }
  v
Cloudflare Worker  (interface + API at the edge)
  |
  |-- NEBIUS_API_KEY set:
  |     POST https://api.tokenfactory.nebius.com/v1/chat/completions
  |     model: meta-llama/Llama-3.3-70B-Instruct, temperature 0.1
  |     returns strict JSON (business, projectType, features, budgetMax,
  |     deadlineDays, rejectsShop, quotes...) and never a price
  |     -> output is validated against an allow-list of project types and features
  |
  |-- no key: deterministic rehearsal extractor (the page says "Rehearsal mode")
  |-- Nebius error: same extractor, ledger says "rehearsal-fallback"
  v
Catalog engine (src/engine.js)
  |-- base package + add-ons + rush if deadline <= 14 days
  |-- contradiction rules + missing decisions
  v
Proposal + run ledger
```

Why this split matters:

- **Nebius Token Factory does the hard part**: reading free-form, multilingual client language (Spanish, English, mixed) and turning it into a typed structure. It is called **directly** at `api.tokenfactory.nebius.com`, not through a third-party router, as the hackathon rules require for hosted inference.
- **The price stays auditable.** Unknown or invented model features are dropped before pricing, so a hallucinated feature cannot change the total. This is covered by a test.
- **Nebius AI Cloud.** `nebius/server.py` implements the same `/api/scope` and `/api/health` contract in Python with no dependencies, ready to run on a Nebius AI Cloud VM or container, calling Token Factory directly.

### Current state of the public demo

The public demo runs in **rehearsal mode** and says so in the header and in the ledger: the free Nebius Builder Program key is not configured on the Worker yet. Pricing, contradiction checks and the ledger are real. Nebius extraction is implemented and activates as soon as `NEBIUS_API_KEY` is set as a Worker secret.

## Real traction: Kreativa Webs

The same idea is already live for real clients on the commercial site of Kreativa Webs & Apps: **https://kreativawebs.com/presupuesto/**. A visitor writes the brief as they would on WhatsApp and gets the recommended service, a "desde" (starting) price from the published Kreativa catalog, what was understood, the points to clarify, and what is left out. On the same dental-clinic example, the page flags that the stated budget is below the scope. Scopewright is the English, Nebius-powered evolution of that workflow, with a run ledger and a strict separation between model extraction and pricing.

## Screenshots

| Clinic brief: 3,813 EUR and two contradictions | Plumbing brief: inside budget, no contradiction |
|---|---|
| ![Clinic result](docs/screenshots/scopewright-clinic-result.png) | ![Plumbing control](docs/screenshots/scopewright-plumber-control.png) |

| Kreativa Webs, live quote page | Kreativa Webs, points to clarify |
|---|---|
| ![Kreativa quote](docs/screenshots/kreativa-presupuesto-clinic.png) | ![Kreativa detail](docs/screenshots/kreativa-presupuesto-detail.png) |

## Run locally

Requires Node.js 18 or newer. No dependencies to install.

```bash
git clone https://github.com/serafin829-lgtm/scopewright.git
cd scopewright
node dev-server.mjs
# open http://127.0.0.1:8788
```

Run with Nebius Token Factory extraction locally:

```bash
NEBIUS_API_KEY=your_key node dev-server.mjs
```

On Nebius AI Cloud:

```bash
PORT=8080 NEBIUS_API_KEY=your_key python3 nebius/server.py
curl -s localhost:8080/api/health
```

## Deploy on Cloudflare Workers

```bash
npx wrangler deploy          # uses wrangler.toml
npx wrangler secret put NEBIUS_API_KEY
curl -s https://<your-worker>.workers.dev/api/health
# expect "nebiusConfigured": true
```

Never commit the key. It is read only from the environment or the Worker secret.

## API

```bash
curl -s https://scopewright.serafin829.workers.dev/api/health
curl -s https://scopewright.serafin829.workers.dev/api/scenarios
curl -s -X POST https://scopewright.serafin829.workers.dev/api/scope \
  -H 'content-type: application/json' \
  -d '{"brief":"We are a dental clinic. We need a website in Spanish and English, online booking. Under 2000 euros, live in two weeks."}'
```

Briefs must be 12 to 4,000 characters. Nothing is stored.

## Tests

```bash
node tests/run.mjs
```

11 tests: brief parsing, deterministic catalog pricing, rush threshold at 14 days, budget contradiction, the plumbing control case, short-brief rejection, rehearsal mode without a key, health output, invalid JSON, the rule that unknown model features cannot change the price, and a check that the page carries no private names.

## Project layout

```
src/engine.js        catalog, pricing, contradictions, missing decisions, rehearsal extractor
src/worker.js        Cloudflare Worker: API, direct Nebius Token Factory call, validation, ledger
public/              interface (HTML, CSS, JS)
nebius/server.py     same API contract for Nebius AI Cloud (Python standard library only)
dev-server.mjs       local server
tests/run.mjs        test suite
docs/screenshots/    screenshots used above
```

## License

MIT. See [LICENSE](LICENSE).
