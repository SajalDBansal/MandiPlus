"""Fuzzy name matching for spoken party names and commodities (pure, no I/O).

Rules (learnt from the Bolo prototype):
  * An exact name/alias wins outright.
  * If the words said match several parties equally ("Afzal"), it is ambiguous — ask.
  * Weak matches are not accepted; better to ask than to bill the wrong party.
"""

from __future__ import annotations

import re
import unicodedata
from difflib import SequenceMatcher, get_close_matches

HONORIFICS = {"ji", "jee", "bhai", "bhaiya", "sahab", "saab", "seth", "sethji", "babu", "ko", "ka", "ki", "ke", "se", "mr", "shri", "sri"}
GENERIC = {"traders", "trader", "trading", "co", "company", "and", "sons", "store", "stores", "mill", "mills", "foods", "farms", "agro", "enterprises", "brothers"}


def norm(text: str) -> str:
    t = unicodedata.normalize("NFKD", text or "").lower().replace("&", " and ")  # STT says "and", the khata says "&"
    t = re.sub(r"[^a-z0-9ऀ-ॿ ]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def tokens(text: str) -> list[str]:
    return [w for w in norm(text).split() if w not in HONORIFICS]


def score(query: str, name: str, alias: str = "") -> float:
    q = " ".join(tokens(query))
    if not q:
        return 0.0
    n, a = " ".join(tokens(name)), " ".join(tokens(alias))
    if q in (n, a):
        return 1.0
    qt = q.split()
    nt = n.split() + a.split()
    # Every spoken word starts a word of the name ("ram trad" -> Ramesh Traders)
    if all(any(w.startswith(x) or x.startswith(w) and len(x) >= 3 for w in nt) for x in qt):
        distinctive = [x for x in qt if x not in GENERIC]
        return 0.9 if distinctive else 0.6
    best = max(SequenceMatcher(None, q, n).ratio(), SequenceMatcher(None, q, a).ratio() if a else 0)
    return round(best * 0.85, 3)


def match(query: str, candidates: list[dict], *, threshold: float = 0.75) -> dict:
    """{'match': party|None, 'options': [...], 'ambiguous': bool}"""
    scored = sorted(((score(query, c["name"], c.get("alias", "")), c) for c in candidates), key=lambda x: -x[0])
    good = [(s, c) for s, c in scored if s >= threshold]
    if not good:
        return {"match": None, "options": [c for _, c in scored[:3] if _ >= 0.5], "ambiguous": False}
    top = good[0][0]
    tied = [c for s, c in good if top - s < 0.05]
    if top == 1.0 and sum(1 for s, _ in good if s == 1.0) == 1:
        return {"match": good[0][1], "options": [], "ambiguous": False}
    if len(tied) > 1:
        return {"match": None, "options": tied[:4], "ambiguous": True}
    return {"match": good[0][1], "options": [], "ambiguous": False}


# ------------------------------------------------------------------ commodities

COMMODITY_WORDS: dict[str, list[str]] = {
    "Wheat": ["gehun", "gehu", "gehoon", "gahu", "gaihu", "wheat", "गेहूं", "गेहूँ"],
    "Mustard": ["sarson", "sarso", "mustard", "सरसों"],
    "Chana": ["chana", "channa", "gram", "चना"],
    "Paddy": ["dhaan", "dhan", "paddy", "chawal", "basmati", "धान"],
    "Onion": ["pyaaz", "pyaz", "piyaz", "onion", "kanda", "प्याज"],
    "Moong": ["moong", "mung", "मूंग"],
}


def commodity(text: str, known: list[dict] | None = None) -> str | None:
    """'gehun' -> 'Wheat'. Uses the firm's stock items (and their aliases) when given."""
    t = norm(text)
    if not t:
        return None
    for item in known or []:
        names = [item["commodity"], item.get("hindi") or "", *(item.get("aliases") or [])]
        if any(norm(n) and (norm(n) == t or re.search(rf"\b{re.escape(norm(n))}\b", t)) for n in names):
            return item["commodity"]
    for canonical, words in COMMODITY_WORDS.items():
        if any(re.search(rf"\b{re.escape(w)}\b", t) for w in words) or t == canonical.lower():
            return canonical
    # Speech-to-text near misses ("chala" for chana): one close word of 4+ letters
    names = {norm(n): item["commodity"] for item in known or [] for n in [item["commodity"], item.get("hindi") or "", *(item.get("aliases") or [])] if len(norm(n)) >= 4}
    names |= {norm(w): c for c, words in COMMODITY_WORDS.items() for w in words if len(w) >= 4}
    close = get_close_matches(t, list(names), n=1, cutoff=0.8) if len(t) >= 4 else []
    return names[close[0]] if close else None
