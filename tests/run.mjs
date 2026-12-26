import assert from "node:assert/strict";
import { priceScope, rehearseExtract, compose, findContradictions, SCENARIOS } from "../src/engine.js";
import { handleScope } from "../src/worker.js";
import worker from "../src/worker.js";
import { readFile } from "node:fs/promises";

let passed = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => {
    passed++;
    console.log("PASS", name);
  }).catch(err => {
    console.error("FAIL", name);
    console.error(err);
    process.exitCode = 1;
  });
}

await test("clinic brief detects booking, bilingual, budget and two-week deadline", () => {
  const x = rehearseExtract(SCENARIOS[0].brief);
  assert.equal(x.projectType, "booking");
  assert.ok(x.features.includes("bilingual"));
  assert.equal(x.budgetMax, 2000);
  assert.equal(x.deadlineDays, 14);
  assert.equal(x.rejectsShop, true);
});

await test("catalog price is deterministic and adds rush at 14 days", () => {
  const pricing = priceScope({ projectType: "booking", features: ["bilingual"], deadlineDays: 14 });
  assert.equal(pricing.subtotal, 2600 + 450);
  assert.equal(pricing.rush, true);
  assert.equal(pricing.total, 3050 + Math.round(3050 * 0.25));
});

await test("no rush after 14 days", () => {
  const pricing = priceScope({ projectType: "business", features: [], deadlineDays: 15 });
  assert.equal(pricing.rush, false);
  assert.equal(pricing.total, 1800);
});

await test("clinic contradiction: budget below scope", () => {
  const x = rehearseExtract(SCENARIOS[0].brief);
  const out = compose(x, {});
  assert.ok(out.contradictions.some(c => c.title.includes("Budget")));
  assert.ok(out.proposal.nextStep.includes("contradictions"));
});

await test("plumber scenario stays inside budget", () => {
  const x = rehearseExtract(SCENARIOS[1].brief);
  const out = compose(x, {});
  assert.equal(x.projectType, "business");
  assert.ok(x.features.includes("seo"));
  assert.ok(x.features.includes("cms"));
  assert.equal(out.contradictions.some(c => c.title.includes("Budget")), false);
});

await test("rejects short brief", async () => {
  const out = await handleScope("too short", {});
  assert.equal(out.status, 400);
});

await test("rehearsal mode when no key", async () => {
  const out = await handleScope(SCENARIOS[2].brief, {});
  assert.equal(out.status, 200);
  assert.equal(out.body.meta.mode, "rehearsal");
  assert.equal(out.body.extracted.projectType, "booking");
  assert.ok(out.body.pricing.total > 0);
});

await test("health reports missing key", async () => {
  const res = await worker.fetch(new Request("https://example.test/api/health"), {});
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.nebiusConfigured, false);
  assert.match(body.nebiusEndpoint, /api\.tokenfactory\.nebius\.com/);
});

await test("scope endpoint rejects invalid json", async () => {
  const res = await worker.fetch(new Request("https://example.test/api/scope", { method: "POST", body: "nope" }), {});
  assert.equal(res.status, 400);
});

await test("model price is never trusted: catalog ignores unknown features", () => {
  const pricing = priceScope({ projectType: "landing", features: ["gold-plating"], deadlineDays: 40 });
  assert.equal(pricing.total, 900);
});

await test("static sources exist", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(html, /Scopewright/);
  assert.doesNotMatch(html, /Seraf/i);
});

console.log(passed + " passed");
