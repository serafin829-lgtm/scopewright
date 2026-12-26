// Scopewright engine: deterministic pricing and brief checks.
// The language model may extract structure. It never sets the price.

const CATALOG = {
  currency: "EUR",
  bases: {
    landing: { label: "Landing page", amount: 900 },
    business: { label: "Business website", amount: 1800 },
    booking: { label: "Booking website", amount: 2600 },
    shop: { label: "Online shop", amount: 3400 },
  },
  addons: {
    bilingual: { label: "Second language", amount: 450 },
    copy: { label: "Copywriting", amount: 350 },
    seo: { label: "Local SEO setup", amount: 400 },
    payments: { label: "Online payments", amount: 600 },
    cms: { label: "Editable content", amount: 500 },
    photos: { label: "Photo direction", amount: 280 },
  },
  rushRate: 0.25,
  rushDays: 14,
};

const FEATURE_TO_ADDON = {
  bilingual: "bilingual",
  copywriting: "copy",
  seo: "seo",
  payments: "payments",
  cms: "cms",
  photos: "photos",
};

function money(n) {
  return Math.round(n);
}

function priceScope(extracted) {
  const kind = CATALOG.bases[extracted.projectType] ? extracted.projectType : "business";
  const lines = [{ key: kind, label: CATALOG.bases[kind].label, amount: CATALOG.bases[kind].amount }];
  const seen = new Set();
  for (const feature of extracted.features || []) {
    const addon = FEATURE_TO_ADDON[feature];
    if (!addon || seen.has(addon)) continue;
    seen.add(addon);
    lines.push({ key: addon, label: CATALOG.addons[addon].label, amount: CATALOG.addons[addon].amount });
  }
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const rush = Number.isFinite(extracted.deadlineDays) && extracted.deadlineDays > 0 && extracted.deadlineDays <= CATALOG.rushDays;
  const rushAmount = rush ? money(subtotal * CATALOG.rushRate) : 0;
  if (rush) lines.push({ key: "rush", label: "Rush delivery (14 days or less)", amount: rushAmount });
  const total = subtotal + rushAmount;
  const low = money(total * 0.92);
  const high = money(total * 1.12);
  return { currency: "EUR", lines, subtotal, rush, total, range: { low, high } };
}

function findContradictions(extracted, pricing) {
  const issues = [];
  const features = new Set(extracted.features || []);
  if (extracted.budgetMax != null && pricing.total > extracted.budgetMax) {
    issues.push({
      severity: "high",
      title: "Budget is below the scoped work",
      detail: "The brief caps the budget at " + extracted.budgetMax + " EUR, while the catalog prices this scope at " + pricing.total + " EUR.",
    });
  }
  if (extracted.rejectsShop && (extracted.projectType === "shop" || features.has("payments"))) {
    issues.push({
      severity: "high",
      title: "The brief both asks for and rejects a shop",
      detail: "A shop or payment flow appears in the request, and the same brief says a shop is not wanted.",
    });
  }
  if (pricing.rush && extracted.budgetMax != null && extracted.budgetMax < pricing.total) {
    issues.push({
      severity: "medium",
      title: "Rush delivery and a tight budget pull in opposite directions",
      detail: "A deadline of " + extracted.deadlineDays + " days adds a rush line, which makes the budget gap larger.",
    });
  }
  if (features.has("bilingual") && extracted.budgetMax != null && extracted.budgetMax < 1500) {
    issues.push({
      severity: "medium",
      title: "A second language is requested on a very small budget",
      detail: "Bilingual delivery adds " + CATALOG.addons.bilingual.amount + " EUR before design and build.",
    });
  }
  return issues;
}

function missingDecisions(extracted) {
  const missing = [];
  if (!extracted.audience) missing.push("Who the site is for");
  if (!extracted.deadlineDays) missing.push("A real delivery date");
  if (extracted.budgetMax == null) missing.push("A budget ceiling");
  if (!(extracted.pages || []).length) missing.push("The pages that must exist at launch");
  if (!extracted.decisionMaker) missing.push("Who approves the proposal");
  return missing;
}

const TYPE_RULES = [
  ["shop", /\b(shop|store|ecommerce|e-commerce|cart|checkout)\b/i],
  ["booking", /\b(book|booking|appointments?|reservations?|reserve)\b/i],
  ["landing", /\b(landing|one[- ]page|single page)\b/i],
];

function rehearseExtract(brief) {
  const text = String(brief || "");
  let projectType = "business";
  const rejectsShopEarly = /do not want a shop|don't want a shop|no shop|without a shop|not a shop/i.test(text);
  for (const [kind, re] of TYPE_RULES) {
    if (kind === "shop" && rejectsShopEarly) continue;
    if (re.test(text)) { projectType = kind; break; }
  }
  const features = [];
  if (/\b(english|bilingual|two languages|spanish and english|ingl[eé]s)\b/i.test(text)) features.push("bilingual");
  if (/\b(copy|copywriting|write the text|texts)\b/i.test(text)) features.push("copywriting");
  if (/\b(seo|google)\b/i.test(text)) features.push("seo");
  if (/\b(pay|payment|payments|card)\b/i.test(text) && !/do not want a shop|don't want a shop|no shop/i.test(text)) features.push("payments");
  if (/\b(cms|edit|editable|update ourselves)\b/i.test(text)) features.push("cms");
  if (/\b(photo|photos|photography)\b/i.test(text)) features.push("photos");

  const budgetMatch = text.match(/(?:under|below|max(?:imum)?|budget(?: of)?|up to)\s*€?\s*(\d[\d.,]*)|(\d[\d.,]*)\s*(?:€|euros?)/i);
  let budgetMax = null;
  if (budgetMatch) {
    const raw = (budgetMatch[1] || budgetMatch[2] || "").replace(/\./g, "").replace(",", ".");
    const n = Number(raw);
    if (Number.isFinite(n)) budgetMax = n;
  }
  const dayMatch = text.match(/(\d+)\s*(days?|d[ií]as)/i);
  const weekMatch = text.match(/(\d+|two|three|four)\s*weeks?/i);
  let deadlineDays = null;
  if (dayMatch) deadlineDays = Number(dayMatch[1]);
  else if (weekMatch) {
    const w = { two: 2, three: 3, four: 4 }[weekMatch[1].toLowerCase()] || Number(weekMatch[1]);
    if (Number.isFinite(w)) deadlineDays = w * 7;
  }
  const pages = [];
  for (const [label, re] of [
    ["Home", /\bhome|homepage\b/i],
    ["Treatments", /\btreatment/i],
    ["Services", /\bservices?\b/i],
    ["Menu", /\bmenu\b/i],
    ["Booking", /\bbook|appointment|reservation/i],
    ["Contact", /\bcontact\b/i],
    ["About", /\babout\b/i],
  ]) {
    if (re.test(text)) pages.push(label);
  }
  const audience = /\b(patients?|families|tourists|locals|clients|customers|diners)\b/i.exec(text)?.[0] || "";
  const rejectsShop = /do not want a shop|don't want a shop|no shop|without a shop|not a shop/i.test(text);
  const businessMatch = text.match(/\b((?:dental|medical|local|neighborhood)\s+)?(clinic|restaurant|plumbing company|plumber|studio|hotel|school|bakery|law firm)\b/i);
  const business = businessMatch ? businessMatch[0] : "Local business";
  return {
    business: business[0].toUpperCase() + business.slice(1),
    goal: text.trim().slice(0, 220),
    audience,
    projectType,
    features,
    pages,
    budgetMax,
    deadlineDays,
    rejectsShop,
    decisionMaker: /\b(owner|director|manager)\b/i.test(text),
    quotes: text.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean).slice(0, 6),
  };
}

function buildProposal(extracted, pricing, contradictions, missing) {
  const inScope = pricing.lines.filter(l => l.key !== "rush").map(l => l.label);
  const out = [];
  if (extracted.rejectsShop) out.push("Online shop and checkout");
  out.push("Ongoing advertising spend");
  out.push("Legal review of published claims");
  return {
    title: "Proposal for " + (extracted.business || "the client"),
    summary: (extracted.business || "The client") + " asked for " + (CATALOG.bases[extracted.projectType]?.label || "a business website").toLowerCase() + ". The scope below is priced from a fixed catalog, not from the model.",
    inScope,
    outOfScope: out,
    assumptions: [
      "Prices are catalog estimates in EUR, excluding VAT.",
      "One revision round is included after the first design review.",
      "Client supplies logo, legal texts and final photographs unless photo direction is in scope.",
    ],
    nextStep: contradictions.length
      ? "Resolve the contradictions before sending a fixed price."
      : missing.length
        ? "Confirm the missing decisions, then send the proposal."
        : "Send the proposal and book a 20-minute review.",
    price: pricing,
    contradictions,
    missing,
  };
}

function compose(extracted, meta) {
  const pricing = priceScope(extracted);
  const contradictions = findContradictions(extracted, pricing);
  const missing = missingDecisions(extracted);
  const proposal = buildProposal(extracted, pricing, contradictions, missing);
  return { extracted, pricing, contradictions, missing, proposal, meta };
}

const SCENARIOS = [
  {
    id: "clinic",
    name: "Dental clinic, tight budget",
    brief: "We are a dental clinic. We need a calm website in Spanish and English, online booking, and a page for treatments. Budget is tight, under 2000 euros, and we want it live in two weeks. We do not want a shop. Patients should understand treatments before they call.",
  },
  {
    id: "plumber",
    name: "Emergency plumbing",
    brief: "Local plumbing company. We need a business website with services, a quote form and contact. Locals search Google for emergency repairs. We can edit the content ourselves. Budget up to 2800 euros. Delivery in 30 days. The owner approves.",
  },
  {
    id: "restaurant",
    name: "Restaurant reservations",
    brief: "A neighborhood restaurant wants a website with the menu, photos, and table reservations. Diners visit from phones. We also want copywriting. Budget up to 4000 euros. About 5 weeks. The manager decides.",
  },
];


const NEBIUS_URL = "https://api.tokenfactory.nebius.com/v1/chat/completions";
const DEFAULT_MODEL = "meta-llama/Llama-3.3-70B-Instruct";

const SYSTEM = `You extract structure from a client brief for a web studio.
Return ONLY JSON with keys:
business (string), goal (string), audience (string),
projectType (landing|business|booking|shop),
features (array of bilingual|copywriting|seo|payments|cms|photos),
pages (array of strings),
budgetMax (number or null),
deadlineDays (number or null),
rejectsShop (boolean),
decisionMaker (boolean),
quotes (array of short exact sentences copied from the brief).
Do not invent a price. Do not add keys.`;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function normalizeExtracted(raw, brief) {
  const fallback = rehearseExtract(brief);
  const src = raw && typeof raw === "object" ? raw : {};
  const types = new Set(["landing", "business", "booking", "shop"]);
  const allowed = new Set(["bilingual", "copywriting", "seo", "payments", "cms", "photos"]);
  const features = Array.isArray(src.features) ? src.features.filter(f => allowed.has(f)) : fallback.features;
  return {
    business: typeof src.business === "string" && src.business.trim() ? src.business.trim().slice(0, 80) : fallback.business,
    goal: typeof src.goal === "string" && src.goal.trim() ? src.goal.trim().slice(0, 280) : fallback.goal,
    audience: typeof src.audience === "string" ? src.audience.trim().slice(0, 80) : fallback.audience,
    projectType: types.has(src.projectType) ? src.projectType : fallback.projectType,
    features,
    pages: Array.isArray(src.pages) ? src.pages.map(String).slice(0, 8) : fallback.pages,
    budgetMax: Number.isFinite(src.budgetMax) ? src.budgetMax : fallback.budgetMax,
    deadlineDays: Number.isFinite(src.deadlineDays) ? src.deadlineDays : fallback.deadlineDays,
    rejectsShop: typeof src.rejectsShop === "boolean" ? src.rejectsShop : fallback.rejectsShop,
    decisionMaker: typeof src.decisionMaker === "boolean" ? src.decisionMaker : fallback.decisionMaker,
    quotes: Array.isArray(src.quotes) && src.quotes.length ? src.quotes.map(String).slice(0, 6) : fallback.quotes,
  };
}

function parseModelJson(text) {
  const trimmed = String(text || "").trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Model did not return JSON");
  return JSON.parse(trimmed.slice(start, end + 1));
}

async function extractWithNebius(brief, env) {
  const model = env.NEBIUS_MODEL || DEFAULT_MODEL;
  const started = Date.now();
  const res = await fetch(NEBIUS_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + env.NEBIUS_API_KEY,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: brief },
      ],
    }),
  });
  const latencyMs = Date.now() - started;
  if (!res.ok) {
    const detail = await res.text();
    throw new Error("Nebius Token Factory returned " + res.status + ": " + detail.slice(0, 180));
  }
  const body = await res.json();
  const content = body?.choices?.[0]?.message?.content;
  const extracted = normalizeExtracted(parseModelJson(content), brief);
  return {
    extracted,
    model,
    latencyMs,
    usage: body.usage || null,
  };
}

async function handleScope(brief, env = {}) {
  const clean = String(brief || "").trim();
  if (clean.length < 12) return { status: 400, body: { error: "Write a brief of at least 12 characters." } };
  if (clean.length > 4000) return { status: 400, body: { error: "Brief is longer than 4000 characters." } };
  const started = Date.now();
  const steps = ["Brief accepted (" + clean.length + " characters)."];
  let extracted;
  let mode = "rehearsal";
  let model = "deterministic-rehearsal";
  let usage = null;
  let modelLatency = 0;
  if (env.NEBIUS_API_KEY) {
    try {
      const neb = await extractWithNebius(clean, env);
      extracted = neb.extracted;
      mode = "nebius";
      model = neb.model;
      usage = neb.usage;
      modelLatency = neb.latencyMs;
      steps.push("Nebius Token Factory structured the brief in " + modelLatency + " ms.");
    } catch (err) {
      extracted = rehearseExtract(clean);
      steps.push("Nebius call failed, rehearsal extractor used: " + err.message);
      mode = "rehearsal-fallback";
    }
  } else {
    extracted = rehearseExtract(clean);
    steps.push("No Nebius key configured. Deterministic rehearsal extractor structured the brief.");
  }
  const result = compose(extracted, {});
  steps.push("Catalog priced " + result.pricing.lines.length + " lines. Total " + result.pricing.total + " EUR.");
  steps.push(result.contradictions.length + " contradiction(s), " + result.missing.length + " missing decision(s).");
  result.meta = {
    mode,
    model,
    latencyMs: Date.now() - started,
    modelLatencyMs: modelLatency,
    usage,
    steps,
    endpoint: mode === "nebius" ? NEBIUS_URL : null,
  };
  return { status: 200, body: result };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return json({
        ok: true,
        service: "scopewright",
        nebiusConfigured: Boolean(env.NEBIUS_API_KEY),
        nebiusEndpoint: NEBIUS_URL,
        model: env.NEBIUS_MODEL || DEFAULT_MODEL,
      });
    }
    if (url.pathname === "/api/scenarios") return json({ scenarios: SCENARIOS });
    if (url.pathname === "/api/scope" && request.method === "POST") {
      let payload;
      try { payload = await request.json(); }
      catch { return json({ error: "Send JSON with a brief field." }, 400); }
      const out = await handleScope(payload?.brief, env);
      return json(out.body, out.status);
    }
    if (url.pathname === "/" || url.pathname === "/index.html") return new Response(INDEX_HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
    if (url.pathname === "/styles.css") return new Response(STYLES, { headers: { "content-type": "text/css; charset=utf-8" } });
    if (url.pathname === "/app.js") return new Response(APP_JS, { headers: { "content-type": "text/javascript; charset=utf-8" } });
    return new Response("Not found", { status: 404 });
  },
};

const INDEX_HTML = "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"utf-8\">\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n  <title>Scopewright — from a messy brief to a proposal</title>\n  <meta name=\"description\" content=\"Scopewright turns a messy client brief into a scoped, priced proposal, and shows every contradiction before a price is sent.\">\n  <link rel=\"icon\" href=\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23141210'/%3E%3Cpath d='M8 22V10h6c4 0 6 2 6 5s-2 5-6 5h-3v2H8zm3-5h3c2 0 3-1 3-2s-1-2-3-2h-3v4z' fill='%23d7a15f'/%3E%3C/svg%3E\">\n  <link rel=\"stylesheet\" href=\"/styles.css\">\n</head>\n<body>\n  <header class=\"top\">\n    <a class=\"brand\" href=\"/\">Scopewright</a>\n    <p class=\"tag\">Brief in. Scope, price and contradictions out.</p>\n    <p class=\"provider\" id=\"provider\">Checking model route…</p>\n  </header>\n\n  <main>\n    <section class=\"intro\">\n      <p class=\"kicker\">For studios that quote from a messy message</p>\n      <h1>A proposal that shows its work.</h1>\n      <p class=\"lede\">Paste the client’s own words. Scopewright extracts the request, prices it from a fixed catalog, and stops you before you send a number the brief cannot support.</p>\n    </section>\n\n    <section class=\"workspace\" aria-label=\"Brief workspace\">\n      <div class=\"panel input-panel\">\n        <div class=\"panel-head\">\n          <h2>The brief</h2>\n          <span>Client’s words, unedited</span>\n        </div>\n        <div class=\"scenarios\" id=\"scenarios\" role=\"list\"></div>\n        <label class=\"sr\" for=\"brief\">Client brief</label>\n        <textarea id=\"brief\" rows=\"9\" maxlength=\"4000\" placeholder=\"Paste a client message…\"></textarea>\n        <div class=\"actions\">\n          <button id=\"run\" type=\"button\">Build the proposal</button>\n          <p class=\"hint\">Prices are calculated in code. The model only structures the brief.</p>\n        </div>\n      </div>\n\n      <div class=\"panel output-panel\" id=\"output\" aria-live=\"polite\">\n        <div class=\"empty\" id=\"empty\">\n          <p class=\"kicker\">Waiting for a brief</p>\n          <h2>The proposal will land here.</h2>\n          <p>Choose a sample or paste a message, then build. You will see the scope, the catalog price, contradictions, and the sentences those findings came from.</p>\n        </div>\n        <div id=\"result\" hidden></div>\n      </div>\n    </section>\n\n    <section class=\"ledger\" id=\"ledger\" hidden>\n      <div class=\"panel-head\">\n        <h2>Run ledger</h2>\n        <span id=\"ledger-meta\"></span>\n      </div>\n      <ol id=\"ledger-list\"></ol>\n    </section>\n\n    <section class=\"method\">\n      <article>\n        <h2>What the model is allowed to do</h2>\n        <p>Structure the brief: business, pages, features, budget, deadline. It does not invent a price.</p>\n      </article>\n      <article>\n        <h2>What stays deterministic</h2>\n        <p>Catalog lines, rush surcharge, budget gaps and contradiction rules are computed in code and covered by tests.</p>\n      </article>\n      <article>\n        <h2>Where Nebius fits</h2>\n        <p>When a Nebius key is configured, extraction calls Nebius Token Factory directly. The same service can run on Nebius AI Cloud. Without a key, the demo stays usable in a labeled rehearsal mode.</p>\n      </article>\n    </section>\n  </main>\n\n  <footer>\n    <p>Scopewright · a working demo for turning inbound briefs into proposals · no client data is stored</p>\n  </footer>\n  <script src=\"/app.js\" type=\"module\"></script>\n</body>\n</html>\n";
const STYLES = ":root {\n  --bg: #141210;\n  --panel: #1c1916;\n  --panel-2: #231f1b;\n  --ink: #f3ece3;\n  --muted: #b7aa9c;\n  --line: #3a332c;\n  --accent: #d7a15f;\n  --accent-ink: #1a140e;\n  --good: #8fbf9f;\n  --warn: #e0b15a;\n  --bad: #e08a78;\n  --serif: \"Iowan Old Style\", \"Palatino Linotype\", Palatino, \"Book Antiqua\", Georgia, serif;\n  --sans: \"Avenir Next\", \"Segoe UI\", \"Helvetica Neue\", sans-serif;\n}\n* { box-sizing: border-box; }\nhtml, body { margin: 0; background: var(--bg); color: var(--ink); font-family: var(--sans); }\nbody { min-height: 100vh; }\n.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }\n.top {\n  display: flex; align-items: baseline; gap: 16px; flex-wrap: wrap;\n  padding: 18px 22px; border-bottom: 1px solid var(--line);\n}\n.brand { color: var(--ink); text-decoration: none; font-family: var(--serif); font-size: 22px; letter-spacing: -0.02em; }\n.tag, .provider, .hint, .kicker, footer { color: var(--muted); }\n.tag { margin: 0; font-size: 14px; }\n.provider { margin: 0 0 0 auto; font-size: 13px; }\nmain { width: min(1180px, calc(100% - 32px)); margin: 0 auto; padding: 28px 0 48px; }\n.intro { max-width: 720px; margin-bottom: 22px; }\n.kicker { text-transform: uppercase; letter-spacing: 0.14em; font-size: 11px; margin: 0 0 8px; }\nh1 { font-family: var(--serif); font-weight: 500; font-size: clamp(34px, 6vw, 64px); line-height: 0.98; letter-spacing: -0.03em; margin: 0 0 12px; }\n.lede { font-size: 17px; line-height: 1.5; margin: 0; color: #e7dccf; }\n.workspace { display: grid; grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr); gap: 16px; }\n.panel { background: var(--panel); border: 1px solid var(--line); border-radius: 18px; padding: 16px; min-width: 0; }\n.panel-head { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; margin-bottom: 12px; flex-wrap: wrap; }\n.panel-head h2 { white-space: nowrap; }\n.panel-head h2, .method h2, .empty h2 { font-family: var(--serif); font-weight: 500; margin: 0; font-size: 24px; }\n.panel-head span { color: var(--muted); font-size: 13px; }\n.scenarios { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }\n.scenarios button {\n  background: transparent; color: var(--ink); border: 1px solid var(--line); border-radius: 999px;\n  padding: 7px 11px; font: inherit; font-size: 13px; cursor: pointer;\n}\n.scenarios button[aria-pressed=\"true\"] { border-color: var(--accent); color: var(--accent); }\ntextarea {\n  width: 100%; resize: vertical; min-height: 180px; background: var(--panel-2); color: var(--ink);\n  border: 1px solid var(--line); border-radius: 12px; padding: 12px; font: inherit; line-height: 1.45;\n}\n.actions { display: flex; gap: 12px; align-items: center; margin-top: 12px; flex-wrap: wrap; }\n#run {\n  background: var(--accent); color: var(--accent-ink); border: 0; border-radius: 999px;\n  padding: 11px 16px; font: inherit; font-weight: 650; cursor: pointer;\n}\n#run:disabled { opacity: 0.6; cursor: wait; }\n.hint { margin: 0; font-size: 13px; }\n.empty p { line-height: 1.5; }\n.result-grid { display: grid; gap: 14px; }\n.price-row { display: flex; justify-content: space-between; gap: 12px; padding: 7px 0; border-bottom: 1px solid var(--line); font-variant-numeric: tabular-nums; }\n.total { font-family: var(--serif); font-size: 32px; margin: 8px 0 0; }\n.range { color: var(--muted); margin: 4px 0 0; }\n.chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 0; margin: 8px 0 0; list-style: none; }\n.chips li { border: 1px solid var(--line); border-radius: 999px; padding: 4px 9px; font-size: 13px; }\n.issue { border-left: 3px solid var(--warn); padding: 4px 0 4px 10px; margin: 8px 0; }\n.issue.high { border-color: var(--bad); }\n.issue strong { display: block; }\n.issue p, .proposal p, blockquote { margin: 4px 0 0; line-height: 1.45; color: #e7dccf; }\nblockquote { border-left: 2px solid var(--line); padding-left: 10px; color: var(--muted); font-size: 14px; }\n.ledger { margin-top: 16px; background: var(--panel); border: 1px solid var(--line); border-radius: 18px; padding: 16px; }\n.ledger ol { margin: 0; padding-left: 18px; }\n.ledger li { margin: 6px 0; color: #e7dccf; }\n.method { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 16px; }\n.method article { border-top: 1px solid var(--line); padding-top: 12px; }\n.method p { color: var(--muted); line-height: 1.45; }\nfooter { border-top: 1px solid var(--line); padding: 16px 22px 28px; font-size: 13px; }\nfooter p { margin: 0; }\n@media (max-width: 860px) {\n  .workspace, .method { grid-template-columns: 1fr; }\n  .provider { margin-left: 0; width: 100%; }\n  main { width: min(1180px, calc(100% - 24px)); padding-top: 20px; }\n}\n@media (max-width: 360px) {\n  .top, footer { padding-left: 12px; padding-right: 12px; }\n  .panel { padding: 12px; border-radius: 14px; }\n  h1 { font-size: 32px; }\n}\n";
const APP_JS = "const briefEl = document.querySelector(\"#brief\");\nconst runBtn = document.querySelector(\"#run\");\nconst scenariosEl = document.querySelector(\"#scenarios\");\nconst providerEl = document.querySelector(\"#provider\");\nconst emptyEl = document.querySelector(\"#empty\");\nconst resultEl = document.querySelector(\"#result\");\nconst ledger = document.querySelector(\"#ledger\");\nconst ledgerList = document.querySelector(\"#ledger-list\");\nconst ledgerMeta = document.querySelector(\"#ledger-meta\");\n\nfunction eur(n) {\n  return new Intl.NumberFormat(\"en-IE\", { style: \"currency\", currency: \"EUR\", maximumFractionDigits: 0 }).format(n);\n}\n\nasync function loadHealth() {\n  const res = await fetch(\"/api/health\");\n  const data = await res.json();\n  providerEl.textContent = data.nebiusConfigured\n    ? \"Nebius Token Factory connected\"\n    : \"Rehearsal mode · Nebius key not configured\";\n  providerEl.dataset.mode = data.nebiusConfigured ? \"nebius\" : \"rehearsal\";\n}\n\nasync function loadScenarios() {\n  const res = await fetch(\"/api/scenarios\");\n  const data = await res.json();\n  scenariosEl.innerHTML = \"\";\n  for (const s of data.scenarios) {\n    const b = document.createElement(\"button\");\n    b.type = \"button\";\n    b.textContent = s.name;\n    b.setAttribute(\"aria-pressed\", \"false\");\n    b.addEventListener(\"click\", () => {\n      briefEl.value = s.brief;\n      for (const other of scenariosEl.querySelectorAll(\"button\")) other.setAttribute(\"aria-pressed\", \"false\");\n      b.setAttribute(\"aria-pressed\", \"true\");\n    });\n    scenariosEl.appendChild(b);\n  }\n  if (data.scenarios[0]) {\n    briefEl.value = data.scenarios[0].brief;\n    scenariosEl.querySelector(\"button\")?.setAttribute(\"aria-pressed\", \"true\");\n  }\n}\n\nfunction render(data) {\n  emptyEl.hidden = true;\n  resultEl.hidden = false;\n  const p = data.proposal;\n  const lines = data.pricing.lines.map(l => `<div class=\"price-row\"><span>${escapeHtml(l.label)}</span><span>${eur(l.amount)}</span></div>`).join(\"\");\n  const issues = data.contradictions.length\n    ? data.contradictions.map(i => `<div class=\"issue ${i.severity}\"><strong>${escapeHtml(i.title)}</strong><p>${escapeHtml(i.detail)}</p></div>`).join(\"\")\n    : \"<p>No contradiction found between budget, deadline and scope.</p>\";\n  const missing = data.missing.length\n    ? `<ul class=\"chips\">${data.missing.map(m => `<li>${escapeHtml(m)}</li>`).join(\"\")}</ul>`\n    : \"<p>No missing decision flagged.</p>\";\n  const quotes = (data.extracted.quotes || []).map(q => `<blockquote>${escapeHtml(q)}</blockquote>`).join(\"\");\n  resultEl.innerHTML = `\n    <div class=\"result-grid\">\n      <div>\n        <p class=\"kicker\">${escapeHtml(data.meta.mode === \"nebius\" ? \"Structured by Nebius Token Factory\" : \"Structured in rehearsal mode\")}</p>\n        <h2>${escapeHtml(p.title)}</h2>\n        <p>${escapeHtml(p.summary)}</p>\n      </div>\n      <div>\n        ${lines}\n        <p class=\"total\">${eur(data.pricing.total)}</p>\n        <p class=\"range\">Suggested range ${eur(data.pricing.range.low)} – ${eur(data.pricing.range.high)}</p>\n      </div>\n      <div>\n        <h3>Contradictions</h3>\n        ${issues}\n      </div>\n      <div>\n        <h3>Still undecided</h3>\n        ${missing}\n      </div>\n      <div class=\"proposal\">\n        <h3>Next step</h3>\n        <p>${escapeHtml(p.nextStep)}</p>\n        <h3>Out of scope</h3>\n        <ul class=\"chips\">${p.outOfScope.map(x => `<li>${escapeHtml(x)}</li>`).join(\"\")}</ul>\n      </div>\n      <div>\n        <h3>From the brief</h3>\n        ${quotes}\n      </div>\n    </div>`;\n  ledger.hidden = false;\n  ledgerMeta.textContent = `${data.meta.mode} · ${data.meta.latencyMs} ms · ${data.meta.model}`;\n  ledgerList.innerHTML = data.meta.steps.map(s => `<li>${escapeHtml(s)}</li>`).join(\"\");\n}\n\nfunction escapeHtml(value) {\n  return String(value ?? \"\").replace(/[&<>\"']/g, c => ({ \"&\": \"&amp;\", \"<\": \"&lt;\", \">\": \"&gt;\", '\"': \"&quot;\", \"'\": \"&#39;\" }[c]));\n}\n\nrunBtn.addEventListener(\"click\", async () => {\n  const brief = briefEl.value.trim();\n  if (brief.length < 12) {\n    briefEl.focus();\n    return;\n  }\n  runBtn.disabled = true;\n  runBtn.textContent = \"Building…\";\n  try {\n    const res = await fetch(\"/api/scope\", {\n      method: \"POST\",\n      headers: { \"content-type\": \"application/json\" },\n      body: JSON.stringify({ brief }),\n    });\n    const data = await res.json();\n    if (!res.ok) throw new Error(data.error || \"Request failed\");\n    render(data);\n  } catch (err) {\n    emptyEl.hidden = true;\n    resultEl.hidden = false;\n    resultEl.innerHTML = `<p>${escapeHtml(err.message)}</p>`;\n  } finally {\n    runBtn.disabled = false;\n    runBtn.textContent = \"Build the proposal\";\n  }\n});\n\nawait Promise.all([loadHealth(), loadScenarios()]);\n";
