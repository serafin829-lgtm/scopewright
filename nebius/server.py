#!/usr/bin/env python3
"""Scopewright API for Nebius AI Cloud.

Run on a Nebius AI Cloud VM or serverless container:
  NEBIUS_API_KEY=... python3 nebius/server.py

The process serves the same JSON contract as the Cloudflare demo.
Extraction calls Nebius Token Factory directly when NEBIUS_API_KEY is set.
Pricing stays in this process and never comes from the model.
"""
import json
import os
import re
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

NEBIUS_URL = "https://api.tokenfactory.nebius.com/v1/chat/completions"
MODEL = os.environ.get("NEBIUS_MODEL", "meta-llama/Llama-3.3-70B-Instruct")

BASES = {"landing": 900, "business": 1800, "booking": 2600, "shop": 3400}
ADDONS = {"bilingual": 450, "copywriting": 350, "seo": 400, "payments": 600, "cms": 500, "photos": 280}


def rehearse(brief: str) -> dict:
    text = brief or ""
    project = "business"
    if re.search(r"\b(shop|store|ecommerce|checkout)\b", text, re.I):
        project = "shop"
    elif re.search(r"\b(book|booking|appointment|reservation)\b", text, re.I):
        project = "booking"
    elif re.search(r"\b(landing|one-page)\b", text, re.I):
        project = "landing"
    features = []
    if re.search(r"\b(english|bilingual|spanish and english)\b", text, re.I):
        features.append("bilingual")
    if re.search(r"\b(seo|google)\b", text, re.I):
        features.append("seo")
    if re.search(r"\b(cms|edit|editable)\b", text, re.I):
        features.append("cms")
    if re.search(r"\b(copywriting|copy)\b", text, re.I):
        features.append("copywriting")
    if re.search(r"\b(photo|photos)\b", text, re.I):
        features.append("photos")
    budget = None
    m = re.search(r"(?:under|below|up to|budget(?: of)?)\s*€?\s*(\d[\d.,]*)|(\d[\d.,]*)\s*(?:€|euros?)", text, re.I)
    if m:
        raw = (m.group(1) or m.group(2) or "").replace(".", "").replace(",", ".")
        try:
            budget = float(raw)
        except ValueError:
            budget = None
    days = None
    dm = re.search(r"(\d+)\s*days?", text, re.I)
    wm = re.search(r"(\d+|two|three|four)\s*weeks?", text, re.I)
    if dm:
        days = int(dm.group(1))
    elif wm:
        words = {"two": 2, "three": 3, "four": 4}
        w = words.get(wm.group(1).lower(), None)
        if w is None:
            try:
                w = int(wm.group(1))
            except ValueError:
                w = None
        if w:
            days = w * 7
    return {
        "business": "Local business",
        "projectType": project,
        "features": features,
        "budgetMax": budget,
        "deadlineDays": days,
        "rejectsShop": bool(re.search(r"do not want a shop|no shop|not a shop", text, re.I)),
    }


def price(extracted: dict) -> dict:
    kind = extracted.get("projectType") if extracted.get("projectType") in BASES else "business"
    lines = [{"key": kind, "amount": BASES[kind]}]
    for feature in extracted.get("features") or []:
        if feature in ADDONS:
            lines.append({"key": feature, "amount": ADDONS[feature]})
    subtotal = sum(l["amount"] for l in lines)
    days = extracted.get("deadlineDays")
    rush = isinstance(days, (int, float)) and 0 < days <= 14
    if rush:
        lines.append({"key": "rush", "amount": round(subtotal * 0.25)})
    total = sum(l["amount"] for l in lines)
    return {"currency": "EUR", "lines": lines, "subtotal": subtotal, "rush": rush, "total": total}


def call_nebius(brief: str) -> dict:
    payload = json.dumps({
        "model": MODEL,
        "temperature": 0.1,
        "messages": [
            {"role": "system", "content": "Extract JSON with projectType, features, budgetMax, deadlineDays, rejectsShop. Do not set a price."},
            {"role": "user", "content": brief},
        ],
    }).encode()
    req = urllib.request.Request(
        NEBIUS_URL,
        data=payload,
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + os.environ["NEBIUS_API_KEY"]},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=40) as res:
        body = json.loads(res.read().decode())
    content = body["choices"][0]["message"]["content"]
    start, end = content.find("{"), content.rfind("}")
    return json.loads(content[start:end + 1])


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, payload):
        data = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/api/health":
            self._send(200, {"ok": True, "host": "nebius-ai-cloud", "nebiusConfigured": bool(os.environ.get("NEBIUS_API_KEY"))})
            return
        self._send(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/api/scope":
            self._send(404, {"error": "not found"})
            return
        length = int(self.headers.get("Content-Length", "0"))
        try:
            payload = json.loads(self.rfile.read(length) or b"{}")
        except json.JSONDecodeError:
            self._send(400, {"error": "invalid json"})
            return
        brief = str(payload.get("brief") or "").strip()
        if len(brief) < 12:
            self._send(400, {"error": "brief too short"})
            return
        mode = "rehearsal"
        extracted = rehearse(brief)
        if os.environ.get("NEBIUS_API_KEY"):
            try:
                extracted = {**extracted, **call_nebius(brief)}
                mode = "nebius"
            except Exception as exc:
                mode = "rehearsal-fallback"
                extracted["fallbackReason"] = str(exc)[:180]
        pricing = price(extracted)
        contradictions = []
        if extracted.get("budgetMax") is not None and pricing["total"] > extracted["budgetMax"]:
            contradictions.append("Budget is below the scoped work")
        self._send(200, {"extracted": extracted, "pricing": pricing, "contradictions": contradictions, "meta": {"mode": mode, "model": MODEL if mode == "nebius" else "deterministic-rehearsal"}})

    def log_message(self, fmt, *args):
        return


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8080"))
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
