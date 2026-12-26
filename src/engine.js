// Scopewright engine: deterministic pricing and brief checks.
// The language model may extract structure. It never sets the price.

export const CATALOG = {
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

export function money(n) {
  return Math.round(n);
}

export function priceScope(extracted) {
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

export function findContradictions(extracted, pricing) {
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

export function missingDecisions(extracted) {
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

export function rehearseExtract(brief) {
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

export function buildProposal(extracted, pricing, contradictions, missing) {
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

export function compose(extracted, meta) {
  const pricing = priceScope(extracted);
  const contradictions = findContradictions(extracted, pricing);
  const missing = missingDecisions(extracted);
  const proposal = buildProposal(extracted, pricing, contradictions, missing);
  return { extracted, pricing, contradictions, missing, proposal, meta };
}

export const SCENARIOS = [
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
