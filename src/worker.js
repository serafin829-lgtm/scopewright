import { compose, rehearseExtract, SCENARIOS } from "./engine.js";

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

export async function handleScope(brief, env = {}) {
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
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404 });
  },
};
