# Devpost submission: Scopewright

Status: ready to paste. Do not submit until Serafín approves, the public GitHub repository is online, the demo video is public on YouTube, and Nebius extraction has been shown with a real Token Factory run (`nebiusConfigured: true`).

---

## Project name

Scopewright

## Tagline (under 60 characters)

Brief in. Scope, price and contradictions out.

(46 characters)

## Try it out links

- Live demo: https://scopewright.serafin829.workers.dev/
- Real deployment of the same idea (Kreativa Webs): https://kreativawebs.com/presupuesto/
- Code repository (MIT): https://github.com/serafin829-lgtm/scopewright
- Demo video: `/workspace/hackathons/nebius-ai-builder/scopewright_nebius_demo.mp4` (2:12, English narration and burned-in English subtitles). Upload it as a public YouTube video and paste the YouTube URL here.

## Built with

Nebius Token Factory, Nebius AI Cloud, Llama 3.3 70B Instruct, Cloudflare Workers, JavaScript, Python, Node.js

---

## Inspiration

Studios and local service businesses quote from messy messages: a WhatsApp note, an email, a voice-note transcript. The expensive mistake is rarely slow writing. It is sending a price for a scope the brief already contradicts.

Our running example is a dental clinic: online booking, Spanish and English, live in two weeks, budget under 2,000 EUR, and no shop. Every sentence is reasonable on its own. Together they cannot all be true. A studio that quotes that message as written either loses money or loses trust.

We had already seen this pattern on a real commercial site, Kreativa Webs, where prospects describe their project in their own words before asking for a closed quote. We wanted a version where the reasoning is fully visible, and where AI helps read the client without being allowed to invent the price.

## What it does

Scopewright turns a messy client brief into a scoped, priced proposal that shows its work.

1. It structures the brief: business, project type, features, pages, budget ceiling, deadline, explicit exclusions and who approves.
2. It prices the scope from a fixed catalog: base package, add-ons, and a 25 % rush line when the deadline is 14 days or less.
3. It flags contradictions: budget below the scoped work, a brief that both asks for and rejects a shop, rush delivery combined with a tight budget, a second language on a very small budget.
4. It lists the decisions still missing before a closed quote.
5. It drafts the proposal: scope, out of scope, assumptions and the next step.
6. It shows a run ledger with the mode, the model, the latency and every step, so the user can see exactly how the answer was produced.

On the dental-clinic brief, Scopewright returns **3,813 EUR** and **two contradictions**, and shows the client's own sentences next to the findings. On the plumbing brief, used as a control, it returns 2,700 EUR inside a 2,800 EUR budget and raises no contradiction.

## How we built it

**Nebius Token Factory reads the brief.** When a Nebius key is configured, the Cloudflare Worker calls Nebius Token Factory directly at `https://api.tokenfactory.nebius.com/v1/chat/completions`, with `meta-llama/Llama-3.3-70B-Instruct` at temperature 0.1. There is no third-party router in between. The system prompt asks for strict JSON only (business, goal, audience, project type, features, pages, budget, deadline, exclusions, decision maker, exact quotes) and explicitly forbids inventing a price. The response is parsed and validated against an allow-list of project types and features, so anything the model invents outside the catalog is dropped before pricing.

**The catalog prices, in code.** `src/engine.js` computes every line, the rush surcharge, the suggested range, the contradiction rules and the missing decisions. The same brief always produces the same price, and the test suite locks that behavior.

**The ledger keeps it honest.** Every run records whether the brief was structured by Nebius Token Factory (`nebius`), by the deterministic rehearsal extractor (`rehearsal`), or by the fallback after a Nebius error (`rehearsal-fallback`). Nothing is hidden from the user or the jury.

**Nebius AI Cloud.** `nebius/server.py` implements the same `/api/scope` and `/api/health` contract in Python, using only the standard library, so the service can run on a Nebius AI Cloud VM or container and call Token Factory directly.

**Cloudflare Workers** hosts the interface and the API at the edge. The interface is a single, fast page with three sample briefs, designed to be readable on a phone and on a desktop.

**Tests.** `node tests/run.mjs` runs 11 tests, including the rule that unknown model features can never change the price.

## Challenges we ran into

- **Trusting a model with money.** Language models are good at reading messy text and bad at being consistent about prices. We separated the two jobs: the model structures, the catalog prices, and validation makes sure the model cannot smuggle in a new priced item.
- **Contradictions hidden in polite language.** "We do not want a shop" sits next to "online booking" and "payments" in many briefs. We had to detect exclusions explicitly and stop a rejection of a shop from being read as a request for one.
- **Being honest about the runtime.** Until the Nebius Builder Program key is configured, the public demo runs in a labeled rehearsal mode. We chose to show that state in the header and the ledger rather than imply a model call that did not happen.
- **Deadlines written as people write them.** "Two weeks", "14 days", "about 5 weeks": the extraction schema normalizes these into days so the rush rule stays deterministic.

## Accomplishments that we're proud of

- **The idea is already in commercial use.** The same workflow is live for real clients at https://kreativawebs.com/presupuesto/, where a visitor writes a brief as they would on WhatsApp and receives a starting price from the published catalog plus the points to clarify. On the same dental-clinic example, it flags that the stated budget is below the scope.
- A clear, defensible architecture: Nebius Token Factory for understanding, deterministic code for money.
- A working public demo with a run ledger that shows its own mode and steps.
- 11 automated tests passing, and a dependency-free Python server ready for Nebius AI Cloud.
- A 2:12 demo video with English narration and subtitles that shows the clinic case, the plumbing control, the architecture, the ledger and the live Kreativa page.

## What we learned

- For business decisions with money attached, the best use of a strong open model is structured extraction, not free-form generation.
- Showing the evidence matters as much as the answer. Quoting the client's own sentences next to each contradiction turns a warning into a conversation the studio can have with the client.
- A visible ledger builds more trust than a confident answer with no trace.
- Calling Token Factory directly keeps the integration simple: one endpoint, one key, an OpenAI-compatible request.

## What's next

- Activate Nebius Token Factory on the public demo with the free Nebius Builder Program credits, and show `mode: "nebius"` in the ledger.
- Deploy `nebius/server.py` on Nebius AI Cloud as the primary API.
- Let each studio load its own catalog and currency, so prices match its published rates.
- Generate a client-ready reply that proposes options to resolve each contradiction (reduce scope, extend the deadline, or raise the budget).
- Support briefs in Spanish and English natively, and accept pasted email threads.
- Connect the proposal to the quote flow already used on Kreativa Webs.

---

## Exact pending step

1. **Free sign-up to the Nebius Builder Program** (https://nebius.com/builder-program, linked from the hackathon page): new eligible members receive 25 $ in Token Factory credits, 25 $ in Nebius AI Cloud credits and 25 $ in Tavily credits. Then create a Token Factory API key.
2. Store it as a Worker secret: `npx wrangler secret put NEBIUS_API_KEY` (never commit it).
3. Confirm `https://scopewright.serafin829.workers.dev/api/health` returns `"nebiusConfigured": true` and that a run shows `mode: "nebius"` in the ledger. Record that run.
4. Publish the repository at https://github.com/serafin829-lgtm/scopewright with the MIT license visible.
5. Upload `scopewright_nebius_demo.mp4` as a public YouTube video (3 minutes or less, English audio explaining the Nebius use).
6. Submit on Devpost only after Serafín says yes.

Deadline: 11 March 2027, 12:00 PST (21:00 Madrid time).
