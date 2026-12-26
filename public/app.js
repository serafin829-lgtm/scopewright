const briefEl = document.querySelector("#brief");
const runBtn = document.querySelector("#run");
const scenariosEl = document.querySelector("#scenarios");
const providerEl = document.querySelector("#provider");
const emptyEl = document.querySelector("#empty");
const resultEl = document.querySelector("#result");
const ledger = document.querySelector("#ledger");
const ledgerList = document.querySelector("#ledger-list");
const ledgerMeta = document.querySelector("#ledger-meta");

function eur(n) {
  return new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);
}

async function loadHealth() {
  const res = await fetch("/api/health");
  const data = await res.json();
  providerEl.textContent = data.nebiusConfigured
    ? "Nebius Token Factory connected"
    : "Rehearsal mode · Nebius key not configured";
  providerEl.dataset.mode = data.nebiusConfigured ? "nebius" : "rehearsal";
}

async function loadScenarios() {
  const res = await fetch("/api/scenarios");
  const data = await res.json();
  scenariosEl.innerHTML = "";
  for (const s of data.scenarios) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = s.name;
    b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", () => {
      briefEl.value = s.brief;
      for (const other of scenariosEl.querySelectorAll("button")) other.setAttribute("aria-pressed", "false");
      b.setAttribute("aria-pressed", "true");
    });
    scenariosEl.appendChild(b);
  }
  if (data.scenarios[0]) {
    briefEl.value = data.scenarios[0].brief;
    scenariosEl.querySelector("button")?.setAttribute("aria-pressed", "true");
  }
}

function render(data) {
  emptyEl.hidden = true;
  resultEl.hidden = false;
  const p = data.proposal;
  const lines = data.pricing.lines.map(l => `<div class="price-row"><span>${escapeHtml(l.label)}</span><span>${eur(l.amount)}</span></div>`).join("");
  const issues = data.contradictions.length
    ? data.contradictions.map(i => `<div class="issue ${i.severity}"><strong>${escapeHtml(i.title)}</strong><p>${escapeHtml(i.detail)}</p></div>`).join("")
    : "<p>No contradiction found between budget, deadline and scope.</p>";
  const missing = data.missing.length
    ? `<ul class="chips">${data.missing.map(m => `<li>${escapeHtml(m)}</li>`).join("")}</ul>`
    : "<p>No missing decision flagged.</p>";
  const quotes = (data.extracted.quotes || []).map(q => `<blockquote>${escapeHtml(q)}</blockquote>`).join("");
  resultEl.innerHTML = `
    <div class="result-grid">
      <div>
        <p class="kicker">${escapeHtml(data.meta.mode === "nebius" ? "Structured by Nebius Token Factory" : "Structured in rehearsal mode")}</p>
        <h2>${escapeHtml(p.title)}</h2>
        <p>${escapeHtml(p.summary)}</p>
      </div>
      <div>
        ${lines}
        <p class="total">${eur(data.pricing.total)}</p>
        <p class="range">Suggested range ${eur(data.pricing.range.low)} – ${eur(data.pricing.range.high)}</p>
      </div>
      <div>
        <h3>Contradictions</h3>
        ${issues}
      </div>
      <div>
        <h3>Still undecided</h3>
        ${missing}
      </div>
      <div class="proposal">
        <h3>Next step</h3>
        <p>${escapeHtml(p.nextStep)}</p>
        <h3>Out of scope</h3>
        <ul class="chips">${p.outOfScope.map(x => `<li>${escapeHtml(x)}</li>`).join("")}</ul>
      </div>
      <div>
        <h3>From the brief</h3>
        ${quotes}
      </div>
    </div>`;
  ledger.hidden = false;
  ledgerMeta.textContent = `${data.meta.mode} · ${data.meta.latencyMs} ms · ${data.meta.model}`;
  ledgerList.innerHTML = data.meta.steps.map(s => `<li>${escapeHtml(s)}</li>`).join("");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

runBtn.addEventListener("click", async () => {
  const brief = briefEl.value.trim();
  if (brief.length < 12) {
    briefEl.focus();
    return;
  }
  runBtn.disabled = true;
  runBtn.textContent = "Building…";
  try {
    const res = await fetch("/api/scope", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ brief }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Request failed");
    render(data);
  } catch (err) {
    emptyEl.hidden = true;
    resultEl.hidden = false;
    resultEl.innerHTML = `<p>${escapeHtml(err.message)}</p>`;
  } finally {
    runBtn.disabled = false;
    runBtn.textContent = "Build the proposal";
  }
});

await Promise.all([loadHealth(), loadScenarios()]);
