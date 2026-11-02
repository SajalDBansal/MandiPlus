"""Munim's brain: everything the voice agent decides and does, without LiveKit.

Each action returns a Reply: the exact sentence to speak (built here from real
numbers — the LLM never says an amount) and UI events for the web app's AI work
panel (navigate, show a bill, ask for a mobile number, open WhatsApp …).

Pending questions ("Save karun?", "Cash, UPI ya udhaar?", "mobile number?") live
in `self.pending`, so a bare "haan" / "nahi" / a spoken number is handled by the
fast path without calling the LLM at all.
"""

from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import Decimal

from ..core import db, ids
from ..core.dates import IST, Span, now, span_from_speech, today
from ..core.errors import AppError, PartyPhoneRequired
from ..core.money import dec, inr, num
from ..domain import calc
from ..domain import match as matching
from ..services import bills as bills_svc
from ..services import books, ops, parties, payments, reports
from ..services import share as share_svc
from ..services import stock as stock_svc
from ..services.auth import normalize_phone
from ..services.common import Ctx
from . import pages

log = logging.getLogger("munim")

YES_WORDS = r"haan|ha|haa|han|hanji|haan ji|ji haan|ji|yes|ok|okay|theek hai|thik hai|kar do|karo|bana do|haan bana do|save( karo| kar do)?|kaat do|kato|bilkul|sahi hai|done|confirm|हां|हाँ|जी|हां जी|ठीक है|कर दो|बना दो|सेव करो|सेव कर दो|सेव|save"
NO_WORDS = r"nahi|nahin|na|no|cancel|mat karo|rehne do|ruk|ruko|chhodo|band karo|नहीं|ना|रहने दो|कैंसल"
# One or more of them: "haan", "हाँ बना दो", "ji haan, save karo"
YES = re.compile(rf"^\s*(?:{YES_WORDS})(?:[\s,]+(?:{YES_WORDS}))*\W*$", re.I)
NO = re.compile(rf"^\s*(?:{NO_WORDS})(?:[\s,]+(?:{NO_WORDS}))*\W*$", re.I)
PHONE = re.compile(r"(?:\+?91[\s-]*)?([6-9](?:[\s-]*\d){9})")
DIGIT_WORDS = {
    "zero": "0", "shunya": "0", "शून्य": "0", "ek": "1", "एक": "1", "do": "2", "दो": "2", "teen": "3", "तीन": "3",
    "char": "4", "chaar": "4", "चार": "4", "paanch": "5", "panch": "5", "पांच": "5", "पाँच": "5", "chhe": "6", "chhah": "6",
    # "saath"/"साठ" (sixty) never comes up when a number is said digit by digit: it is a mis-heard saat
    "छह": "6", "छः": "6", "saat": "7", "सात": "7", "saath": "7", "साठ": "7", "aath": "8", "आठ": "8", "nau": "9", "नौ": "9",
}


def spoken_phone(text: str) -> str | None:
    """A mobile number said digit by digit in words ("नौ आठ सात …") or in figures."""
    t = (text or "").translate(str.maketrans("०१२३४५६७८९", "0123456789"))
    t = " ".join(DIGIT_WORDS.get(w, w) for w in re.split(r"[\s,.।?!:-]+", t.lower()) if w)  # not \w: it splits Hindi vowel signs
    m = PHONE.search(t)
    return re.sub(r"\D", "", m.group(0))[-10:] if m else None
CACHE_SECONDS = 60
MODES = ("cash", "upi", "udhaar")
FROM = re.compile(r"(?:^|\s)(?:se|से)(?:\s|$)", re.I)  # "Raju se 15 quintal chana": bought from Raju
UNITS = {"quintal": Decimal(1), "kg": Decimal("0.01"), "ton": Decimal(10)}
# A bare payment answer ("UPI", "उधार") is handled without the LLM.
PAYMENT = re.compile(r"^\s*(?:payment\s+)?(cash|nakad|nagad|upi|online|gpay|phone ?pe|paytm|udhaar|udhar|khate mein|कैश|नकद|यूपीआई|ऑनलाइन|उधार)(?:\s+(?:mein|me|se|hai|kar do))?\W*$", re.I)
PAYMENT_WORD = {"cash": "cash", "nakad": "cash", "nagad": "cash", "कैश": "cash", "नकद": "cash", "udhaar": "udhaar", "udhar": "udhaar", "khate mein": "udhaar", "उधार": "udhaar"}


@dataclass
class Reply:
    say: str
    ui: list[dict] = field(default_factory=list)

    def add(self, **event) -> "Reply":
        self.ui.append(event)
        return self


class Brain:
    def __init__(self, firm_id: str, user_id: str | None, who: str, role: str = "owner") -> None:
        self.base = Ctx(firm_id=firm_id, user_id=user_id, who=f"{who} via Munim" if who else "Munim", role=role, source="voice")
        self.quote: str | None = None
        self.pending: dict | None = None
        self.bill_no: str | None = None  # last bill drafted or saved: "rate badal do" after saving edits it
        self._dir: list[dict] = []
        self._stock: list[dict] = []
        self._loaded_at = 0.0

    # ------------------------------------------------------------------ plumbing
    @property
    def ctx(self) -> Ctx:
        return Ctx(self.base.firm_id, self.base.user_id, self.base.who, self.base.role, "voice", self.quote)

    def heard(self, text: str) -> None:
        self.quote = text

    def invalidate(self) -> None:
        """Called when the firm's data changed (Redis event) — refresh the name index lazily."""
        self._loaded_at = 0.0

    async def keyterms(self) -> list[str]:
        """Party and crop names to bias speech recognition toward."""
        from .voice import keyterms

        await self._index()
        return keyterms(self._dir, self._stock)

    async def _index(self) -> None:
        if time.monotonic() - self._loaded_at < CACHE_SECONDS and self._dir:
            return
        async with db.read() as conn:
            self._dir = await parties.directory(conn, self.base.firm_id)
            self._stock = await stock_svc.known(conn, self.base.firm_id)
        self._loaded_at = time.monotonic()

    async def _party(self, spoken: str | None) -> tuple[dict | None, Reply | None]:
        """Resolve a spoken party name, or return the question to ask."""
        if not spoken:
            return None, Reply("Kis party ka? Naam boliye.")
        await self._index()
        m = matching.match(spoken, self._dir)
        if m["match"]:
            return m["match"], None
        if m["ambiguous"]:
            names = " ya ".join(o["name"] for o in m["options"][:3])
            return None, Reply(f"Kaun se {spoken}? {names}?").add(type="choose_party", options=[{"id": o["id"], "name": o["name"]} for o in m["options"]])
        hint = f" Kya aapka matlab {m['options'][0]['name']} hai?" if m["options"] else " Nayi party banani ho toh boliye 'naya party'."
        return None, Reply(f"{spoken} naam ki party nahi mili.{hint}")

    def _err(self, e: AppError) -> Reply:
        return Reply(e.say).add(type="toast", tone="danger", text=e.message)

    # ------------------------------------------------------------------ fast path (no LLM)
    async def fast(self, text: str) -> Reply | None:
        t = text.strip()
        if not t:
            return None
        p = self.pending
        if p and p["type"] == "need_phone":
            phone = spoken_phone(t)
            if phone:
                return await self.give_phone(phone)
            if NO.match(t):
                return await self.cancel()
        pm = PAYMENT.match(t)
        if p and p["type"] == "bill" and pm:
            return await self.update_bill(payment=PAYMENT_WORD.get(pm.group(1).lower(), "upi"))
        if p and YES.match(t):
            return await self.confirm()
        if p and NO.match(t):
            return await self.cancel()
        # "Ramesh ka khata dikhao" -> that party's page
        km = re.search(r"^(.+?)\s+(?:ka|ki|ke)\s+(?:khata|ledger|statement|hisaab)\b", t, re.I)
        if km and pages.wants_navigation(t):
            party, ask = await self._party(km.group(1))
            if party:
                return self.open_party(party, span_from_speech(t))
            return ask
        if pages.wants_navigation(t):
            page = pages.find_page(t)
            if page:
                return self.open_page(page.key)
        return None

    # ------------------------------------------------------------------ navigation
    def open_page(self, key: str, *, party_id: str | None = None, bill_no: str | None = None, period: Span | None = None) -> Reply:
        page = pages.BY_KEY.get(key) or pages.BY_KEY["dashboard"]
        href = page.href
        if period and key in ("ledgers", "activity", "reports"):
            href += ("&" if "?" in href else "?") + f"from={period.start}&to={period.end}"
        return Reply(page.say).add(type="navigate", href=href, label=page.label)

    def open_party(self, party: dict, period: Span | None = None) -> Reply:
        q = f"?from={period.start}&to={period.end}" if period else ""
        return Reply(f"{party['name']} ka khata khol raha hoon.").add(type="navigate", href=f"/parties/{party['id']}{q}", label=party["name"])

    async def open(self, page: str, party: str | None = None, bill_no: str | None = None, period_text: str | None = None) -> Reply:
        period = span_from_speech(period_text or "") if period_text else None
        if bill_no:
            return Reply(f"Bill {bill_no.upper()} khol raha hoon.").add(type="navigate", href=f"/bills/{bill_no.upper()}", label=bill_no.upper())
        if party:
            p, ask = await self._party(party)
            return self.open_party(p, period) if p else ask
        return self.open_page(page, period=period)

    # ------------------------------------------------------------------ bills
    # A bill is built across turns. What the trader said is kept in self.pending
    # (type "bill") and Munim asks only for what is missing: party, quantity, rate,
    # payment. When complete it becomes a draft in the DB ("confirm_bill"); every later
    # change (add / remove / rate / qty / party / payment) edits that draft, or the saved
    # bill after "haan" (self.bill_no remembers the last bill).

    def _commodity(self, name: str | None) -> str:
        return matching.commodity(name or "", self._stock) or (name or "").strip().title()

    def _board_rate(self, commodity: str) -> Decimal | None:
        board = next((s for s in self._stock if s["commodity"] == commodity and s["rate"]), None)
        return dec(board["rate"]) if board else None

    @staticmethod
    def _rate_per_quintal(rate: Decimal, qty_unit: str, rate_unit: str | None, ref: Decimal | None) -> Decimal:
        """What a spoken rate means per quintal. Mandi grain is priced per quintal even in small lots,
        fruit per kilo: with a known rate (the bill's or the stock board's) pick the closest reading;
        otherwise trust the unit said, and without one a kilo lot under ₹1,000 is per kilo."""
        if ref:
            return min((rate, rate * 100, rate / 10), key=lambda r: abs((r / ref).ln()))
        unit = rate_unit or ("kg" if qty_unit == "kg" and rate < 1000 else "quintal")
        return rate / UNITS.get(unit, UNITS["quintal"])

    def _to_quintal(self, it: dict, default_unit: str = "quintal", ref: Decimal | None = None) -> dict:
        """The app keeps quantity in quintal and rate per quintal; traders also say kilo and ton."""
        commodity = self._commodity(it.get("commodity"))
        qty_unit = it.get("unit") or default_unit
        qty, rate = dec(it.get("qty")), dec(it.get("rate"))
        per_qtl = self._rate_per_quintal(rate, qty_unit, it.get("rate_unit"), ref or self._board_rate(commodity)) if rate > 0 else None
        return {
            "commodity": commodity,
            "variety": it.get("variety") or "",
            "qty": qty * UNITS.get(qty_unit, UNITS["quintal"]) if qty > 0 else None,
            "rate": per_qtl.quantize(Decimal("0.01")) if per_qtl else None,
        }

    def _find(self, items: list[dict], name: str | None) -> int | None:
        want = self._commodity(name).lower()
        return next((i for i, it in enumerate(items) if it["commodity"].lower() == want), None)

    def _edit_items(self, items: list[dict], add=None, remove=None, commodity=None, qty=None, rate=None, unit=None) -> tuple[list[dict], Reply | None]:
        items = [dict(it) for it in items]
        if remove:
            k = self._find(items, remove)
            if k is None:
                return items, Reply(f"{remove} is bill mein nahi hai.")
            items.pop(k)
        blank = next((i for i, it in enumerate(items) if not it["commodity"]), None)  # "kaunsa maal?" is open
        if blank is not None and commodity and not add:
            items[blank]["commodity"] = self._commodity(commodity)
            commodity = None if not (qty or rate) else commodity
        elif not items and commodity and not add:  # "kya maal hai?" answered with just the crop
            items.append(self._to_quintal({"commodity": commodity, "qty": qty, "rate": rate, "unit": unit}))
            return items, None
        for a in add or []:
            new = self._to_quintal(a)
            if blank is not None and new["commodity"]:
                items[blank].update({"commodity": new["commodity"], **{f: new[f] for f in ("qty", "rate") if new[f] and not items[blank].get(f)}})
                blank = None
                continue
            k = self._find(items, new["commodity"])
            if k is not None and not (items[k].get("qty") and items[k].get("rate")):
                # The LLM sometimes answers "120 rupaye kilo" by restating the whole item: complete it, don't duplicate it.
                items[k].update({f: new[f] for f in ("qty", "rate") if new[f]})
            else:
                items.append(new)
        if qty or rate:
            if commodity:
                k = self._find(items, commodity)
                if k is None and not qty and len(items) == 1:
                    k = 0  # "apples ka rate" on a bill made as "seb": one item, so that one
                elif k is None:  # "aur 5 kilo kela" said as a change: treat it as a new item
                    items.append(self._to_quintal({"commodity": commodity, "qty": qty, "rate": rate, "unit": unit}))
                    return items, None
            else:
                missing = "rate" if rate else "qty"
                k = next((i for i, it in enumerate(items) if not it.get(missing)), None)
                if k is None and len(items) == 1:
                    k = 0
                if k is None and rate and not qty:  # "rate 130 kar do" on seb ₹120/kg + kela ₹40/kg: the one it fits
                    fit = sorted(
                        (abs((self._rate_per_quintal(dec(rate), "quintal", unit, dec(it["rate"])) / dec(it["rate"])).ln()), i)
                        for i, it in enumerate(items) if it.get("rate")
                    )
                    if fit and fit[0][0] < Decimal("0.4") and (len(fit) == 1 or fit[1][0] > fit[0][0] * 3):
                        k = fit[0][1]
                if k is None:
                    return items, Reply("Kis maal ka? Maal ka naam bhi boliye.")
            # A bare "15 kar do" on a kilo lot means 15 kilo; a bare rate is read against the item's rate.
            default = "kg" if items[k].get("qty") and dec(items[k]["qty"]) < 1 else "quintal"
            ref = dec(items[k]["rate"]) if items[k].get("rate") and not unit else None
            change = self._to_quintal({"commodity": items[k]["commodity"], "qty": qty, "rate": rate, "unit": unit, "rate_unit": unit}, default, ref)
            for f in ("qty", "rate"):
                if change[f]:
                    items[k][f] = change[f]
        return items, None

    async def _next(self) -> Reply:
        """Ask for the first missing piece of the bill being made, or draft it once complete."""
        b = self.pending
        await self._index()
        if not b["party"]:
            said = b.get("party_said")
            if not said:
                return Reply("Kis party ka bill banana hai? Naam boliye.").add(type="panel", tab="bill")
            m = matching.match(said, self._dir)
            if m["match"]:
                b["party"] = m["match"]
            elif m["ambiguous"]:
                names = " ya ".join(o["name"] for o in m["options"][:3])
                return Reply(f"Kaun se {said}? {names}?").add(type="choose_party", options=[{"id": o["id"], "name": o["name"]} for o in m["options"]])
            else:
                b["ask"] = "new_party"
                who = "customer" if b["kind"] == "sale" else "kisan"
                return Reply(f"{said.title()} naam ki party nahi hai. Naya {who} bana doon?").add(type="ask", question="new_party", name=said.title())
        p = b["party"]
        if b["kind"] == "sale" and p.get("type") in ("kisan", "supplier") and FROM.search(b.get("said") or ""):
            b["kind"] = "purchase"
        if not b["items"]:
            return Reply(f"{p['name']} ke liye kya maal hai? Jaise — 10 kilo seb, 120 rupaye kilo.")
        for it in b["items"]:
            it["commodity"] = self._commodity(it["commodity"])
            if not it["commodity"]:
                q = dec(it["qty"]) if it.get("qty") else None
                known = (f"{num(q * 100)} kilo " if q < 1 else f"{num(q)} quintal ") if q else ""
                return Reply(f"{p['name']} {'se' if b['kind'] == 'purchase' else 'ko'} {known}kaunsa maal?")
            if not it.get("qty"):
                return Reply(f"{it['commodity']} kitna? Kilo ya quintal mein boliye.")
            if not it.get("rate"):
                it["rate"] = self._board_rate(it["commodity"])  # today's mandi rate from the Stock page; read back so it can be corrected
                if not it["rate"]:
                    return Reply(f"{it['commodity']} ka rate kya hai?")
        if b.get("payment") not in MODES:
            return Reply(f"{p['name']} ke liye {self._items_text(b['items'])}. Payment cash, UPI ya udhaar?").add(
                type="ask", question="payment", options=["cash", "upi", "udhaar"], party={"id": p["id"], "name": p["name"]}
            )
        self.pending = None
        return await self._draft(kind=b["kind"], party=p, items=b["items"], payment=b["payment"], paid_now=b.get("paid_now"), paid_now_mode=b.get("paid_now_mode"))

    async def make_bill(self, party: str | None, items: list[dict], kind: str = "sale", payment: str | None = None, paid_now: float | None = None, paid_now_mode: str | None = None) -> Reply:
        await self._index()
        dropped = ""
        if self.pending and self.pending["type"] == "confirm_bill":  # the trader moved on without "haan"
            try:
                await bills_svc.cancel(self.ctx, self.pending["no"], "New bill started by voice")
                dropped = f"Pichla draft {self.pending['no']} hata diya. "
            except AppError:
                pass
        self.pending = {
            "type": "bill", "kind": kind, "party": None, "party_said": (party or "").strip() or None, "said": self.quote,
            "items": [self._to_quintal(i) for i in items or []], "payment": payment, "paid_now": paid_now, "paid_now_mode": paid_now_mode,
        }
        r = await self._next()
        r.say = dropped + r.say
        return r

    async def answer_payment(self, payment: str, paid_now: float | None = None, paid_now_mode: str | None = None) -> Reply:
        return await self.update_bill(payment=payment, paid_now=paid_now, paid_now_mode=paid_now_mode)

    async def update_bill(self, bill_no=None, party=None, add_items=None, remove=None, commodity=None, qty=None, rate=None, unit=None, payment=None, paid_now=None, paid_now_mode=None) -> Reply:
        """Any change to the bill being made, its draft, or a saved bill."""
        await self._index()
        b = self.pending
        if not bill_no and b and b["type"] == "bill":
            if party:
                b["party"], b["party_said"], b["ask"] = None, party, None
            if payment:
                b["payment"] = payment
            if paid_now:
                b["paid_now"], b["paid_now_mode"] = paid_now, paid_now_mode
            b["items"], ask = self._edit_items(b["items"], add_items, remove, commodity, qty, rate, unit)
            return ask or await self._next()

        no = (bill_no or (b["no"] if b and b["type"] == "confirm_bill" else None) or self.bill_no or "").upper()
        if not no:
            return Reply("Kaunsa bill badalna hai? Bill number boliye.")
        try:
            bill = await bills_svc.get(self.base.firm_id, no)
        except AppError as e:
            return self._err(e)
        current = [{"commodity": i["commodity"], "variety": i["variety"], "bags": i["bags"], "qty": dec(i["qty"]), "rate": dec(i["rate"])} for i in bill["items"]]
        items, ask = self._edit_items(current, add_items, remove, commodity, qty, rate, unit)
        if ask:
            return ask
        for it in items:
            if not it.get("qty"):
                return Reply(f"{it['commodity']} kitna? Poora boliye — jaise 5 kilo kela 40 rupaye kilo.")
            if not it.get("rate"):
                it["rate"] = self._board_rate(it["commodity"])
                if not it["rate"]:
                    return Reply(f"{it['commodity']} ka rate kya hai? Poora boliye — jaise 5 kilo kela 40 rupaye kilo.")
        if not items:
            return Reply("Bill mein kuch toh rehna chahiye. Poora bill cancel karna ho toh 'cancel' boliye.")
        patch: dict = {"items": items}
        if payment:
            patch["mode"] = payment
        if paid_now:
            patch["paidNow"], patch["paidNowMode"] = paid_now, paid_now_mode or "cash"
        if party:
            p, ask = await self._party(party)
            if not p:
                return ask
            patch["partyId"] = p["id"]
        try:
            bill = await bills_svc.update(self.ctx, no, patch)
        except AppError as e:
            return self._err(e)
        self.bill_no = bill["no"]
        if bill["status"] == "draft":
            self.pending = {"type": "confirm_bill", "no": bill["no"]}
            r = await self._read_back(bill)
            r.say = f"Badal diya. {r.say}"
            return r
        changes = "; ".join(f"{h['field']} {h['from']} se {h['to']}" for h in (bill.get("history") or [])[-3:])
        return Reply(f"{bill['no']} update ho gaya — naya total {inr(bill['total'])}.").add(type="bill", bill=bill, awaiting=None, changes=changes).add(type="panel", tab="bill")

    async def _draft(self, *, kind: str, party: dict, items: list[dict], payment: str, paid_now=None, paid_now_mode=None) -> Reply:
        data = {"kind": kind, "partyId": party["id"], "items": items, "mode": payment, "status": "draft", "paidNow": paid_now, "paidNowMode": paid_now_mode}
        try:
            bill = await bills_svc.create(self.ctx, data, idempotency_key=f"voice:{ids.new('k')}")
        except PartyPhoneRequired as e:
            # Udhaar needs the party's number: ask by voice AND open the number form in the AI panel.
            self.pending = {"type": "need_phone", "party": party, "retry": {"kind": kind, "party": party, "items": items, "payment": payment, "paid_now": paid_now, "paid_now_mode": paid_now_mode}}
            return Reply(e.say + " Number boliye ya screen par likh dijiye.").add(
                type="request_phone",
                party={"id": party["id"], "name": party["name"]},
                reason="udhaar",
                title=f"{party['name']} ka mobile number",
                message=f"Udhaar {'dene' if kind == 'sale' else 'lene'} ke liye mobile number zaroori hai — reminders aur statement isi number par jaate hain.",
                pendingBill={"kind": kind, "items": [{"commodity": i["commodity"], "qty": i["qty"], "rate": i["rate"]} for i in items], "mode": payment},
            )
        except AppError as e:
            return self._err(e)
        self.pending, self.bill_no = {"type": "confirm_bill", "no": bill["no"]}, bill["no"]
        return await self._read_back(bill)

    async def _read_back(self, bill: dict) -> Reply:
        full = await bills_svc.get(self.base.firm_id, bill["no"], with_impact=True)
        party = full["party"]
        who = party.get("alias") or party["name"]
        mode = {"cash": "Cash", "upi": "UPI"}.get(full["mode"]) or (f"Udhaar, due {full['dueDate'].strftime('%d %b')}" if full.get("dueDate") else "Udhaar")
        if full["mode"] == "udhaar" and full.get("paidNow"):
            mode += f", {inr(full['paidNow'])} abhi"
        say = f"{full['no']} taiyaar: {who}, {self._items_text(full['items'])}, kul {inr(full['total'])}. {mode}."
        summary = full.get("partySummary") or {}
        if summary.get("overdue", 0) > 0 and full["kind"] == "sale":
            say += f" Dhyan dein — {who} ka {inr(summary['overdue'])} pehle se overdue hai."
        if (full.get("impact") or {}).get("overLimit"):
            say += " Yeh credit limit se upar jaayega."
        say += " Save karun?"
        return Reply(say).add(type="bill", bill=full, awaiting="confirm").add(type="panel", tab="bill")

    def _items_text(self, items: list[dict]) -> str:
        """Spoken in the trader's words: '40 quintal gehun', not 'Wheat'."""
        hindi = {s["commodity"]: (s.get("hindi") or "").lower() for s in self._stock}
        out = []
        for i in items:
            name, qty, rate = hindi.get(i["commodity"]) or i["commodity"], dec(i["qty"]), dec(i["rate"])
            if qty < 1:  # small lots are spoken by the kilo
                out.append(f"{num(qty * 100)} kilo {name} {inr(rate / 100)} kilo ke rate pe")
            else:
                out.append(f"{num(qty)} quintal {name} {inr(rate)} ke rate pe")
        return ", ".join(out)

    async def give_phone(self, phone: str, party_id: str | None = None, party: str | None = None) -> Reply:
        p = self.pending
        if (not p or p["type"] != "need_phone") and not party_id and party:
            found, _ = await self._party(party)
            if not found:  # "naya grahak Mohan Lal, number …" routed here: create the party with the number
                return await self.add_party(party, phone)
            party_id = found["id"]
        if not p or p["type"] != "need_phone":
            if not party_id:
                return Reply("Kis party ka number? Party ka naam bhi boliye.")
            target = {"id": party_id}
        else:
            target = p["party"]
        try:
            saved = await parties.set_phone(self.ctx, party_id or target["id"], phone)
        except AppError as e:
            return Reply(e.say + " Dobara boliye.").add(type="phone_error", message=e.message)
        self.invalidate()
        if p and p["type"] == "need_phone":
            self.pending = None
        if p and p["type"] == "need_phone" and p.get("retry"):
            retry = p["retry"]
            r = await self._draft(**{**retry, "party": {**retry["party"], "phone": saved["phone"]}})
            r.say = f"Number save ho gaya. {r.say}"
            r.ui.insert(0, {"type": "phone_saved", "party": {"id": saved["id"], "name": saved["name"], "phone": saved["phone"]}})
            return r
        return Reply(f"{saved['name']} ka number save ho gaya.").add(type="phone_saved", party={"id": saved["id"], "name": saved["name"], "phone": saved["phone"]})

    def unclear(self, yes: bool) -> Reply | None:
        """A garbled one-word answer ("खान" for "हाँ") must not save or throw away a bill: ask again."""
        p = self.pending
        if not p or p["type"] not in ("confirm_bill", "confirm_payment"):
            return None
        words = YES_WORDS if yes else NO_WORDS + "|hata|hatao|हटा|हटाओ|galat|गलत|cancel"
        if re.search(rf"(?:^|[\s,.!?।])(?:{words})(?=$|[\s,.!?।])", self.quote or "", re.I):
            return None
        what = f"{p['no']} save karun?" if p["type"] == "confirm_bill" else "Jama karun?"
        return Reply(f"{what} Haan ya nahi boliye.")

    async def confirm(self) -> Reply:
        p = self.pending
        if not p:
            return Reply("Abhi save karne ke liye kuch nahi hai.")
        try:
            if p["type"] == "confirm_bill":
                bill = await bills_svc.confirm(self.ctx, p["no"])
                self.pending = None
                return Reply(f"{bill['no']} save ho gaya. WhatsApp par bhejun?").add(type="bill", bill=bill, awaiting=None).add(type="saved", entity="bill", ref=bill["no"])
            if p["type"] == "confirm_payment":
                pay = await payments.create(self.ctx, p["data"], idempotency_key=p["key"])
                self.pending = None
                return Reply(f"{pay['no']} save ho gaya — {inr(pay['amount'])} {pay['mode'].upper()}.").add(type="saved", entity="payment", ref=pay["no"])
            if p["type"] == "bill" and p.get("ask") == "new_party":
                name = p["party_said"].title()
                created = await parties.create(self.ctx, {"name": name, "type": "buyer" if p["kind"] == "sale" else "kisan"})
                self.invalidate()
                p["party"], p["ask"] = created, None
                r = await self._next()
                r.say = f"{created['name']} nayi party ban gayi. {r.say}"
                r.ui.insert(0, {"type": "saved", "entity": "party", "ref": created["id"]})
                return r
            if p["type"] == "bill":
                return await self._next()  # "haan" to a question that needs an answer: ask it again
            if p["type"] == "need_phone":
                return Reply("Pehle mobile number boliye ya likh dijiye.")
        except PartyPhoneRequired as e:
            return Reply(e.say)
        except AppError as e:
            return self._err(e)
        return Reply("Theek hai.")

    async def cancel(self) -> Reply:
        p = self.pending
        if p and p["type"] == "bill" and p.get("ask") == "new_party":
            p["ask"], p["party_said"] = None, None
            return Reply("Theek hai. Party ka sahi naam boliye.")
        self.pending = None
        if not p:
            return Reply("Theek hai.")
        r = Reply("Theek hai, bill chhod diya." if p["type"] == "bill" else "Theek hai, cancel kar diya.")
        if p["type"] == "confirm_bill":
            try:
                await bills_svc.cancel(self.ctx, p["no"], "Cancelled by voice")  # the draft never becomes a bill
            except AppError:
                pass
            r.add(type="bill_cancelled", ref=p["no"])
            self.bill_no = None
        if p["type"] == "need_phone":
            r.add(type="dismiss_phone")
        return r

    # ------------------------------------------------------------------ money
    async def record_money(self, party: str | None, amount: float, mode: str | None = None, direction: str = "in") -> Reply:
        p, ask = await self._party(party)
        if not p:
            return ask
        if not amount or amount <= 0:
            return Reply("Kitne rupaye?")
        if mode not in ("cash", "upi"):
            mode = "cash"
        data = {"partyId": p["id"], "amount": amount, "mode": mode, "direction": direction, "kind": "receipt" if direction == "in" else "payment"}
        self.pending = {"type": "confirm_payment", "data": data, "key": f"voice:{ids.new('k')}"}
        verb = "se aaye" if direction == "in" else "ko diye"
        return Reply(f"{p['name']} {verb} {inr(amount)} {mode.upper()} se. Jama karun?").add(type="ask", question="confirm_payment", party={"id": p["id"], "name": p["name"]}, amount=amount, mode=mode, direction=direction)

    async def balance(self, party: str | None = None) -> Reply:
        if not party:
            async with db.read() as conn:
                out = books.outstanding(await books.load(conn, self.base.firm_id))
            return Reply(f"Kul lena hai {inr(out['receivable'])}, dena hai {inr(out['payable'])}. Net {inr(out['net'])}.").add(type="panel", tab="outstanding")
        p, ask = await self._party(party)
        if not p:
            return ask
        async with db.read() as conn:
            st = await books.party_statement(conn, self.base.firm_id, p["id"], None)
        s = st["summary"]
        if s["side"] == "nil":
            return Reply(f"{p['name']} ka hisaab barabar hai.").add(type="outstanding", partyId=p["id"])
        side = "lena hai" if s["side"] == "dr" else "dena hai"
        say = f"{p['name']} se {inr(abs(s['balance']))} {side}." if s["side"] == "dr" else f"{p['name']} ko {inr(abs(s['balance']))} {side}."
        if s["overdue"] > 0:
            say += f" Isme {inr(s['overdue'])} {s['overdueDays']} din se overdue hai."
        elif s.get("nextDue"):
            say += f" Agla due {s['nextDue']['due'].strftime('%d %b')} ko."
        return Reply(say).add(type="outstanding", partyId=p["id"]).add(type="panel", tab="outstanding")

    async def summary(self, what: str = "sales", period_text: str | None = None) -> Reply:
        span = span_from_speech(period_text or "") or Span(today(), today(), "today")
        when = "Aaj" if span.preset == "today" else span.label()
        if what == "purchase":
            r = await reports.trade_report(self.base.firm_id, "purchase", span)
            return Reply(f"{when} ki kharid {inr(r['total'])} — {r['count']} entries, {num(r['qty'])} quintal.").add(type="panel", tab="today", period=span.as_dict())
        r = await reports.trade_report(self.base.firm_id, "sale", span)
        say = f"{when} ki sale {inr(r['total'])}, {r['count']} bills. Cash {inr(r['cash'])}, UPI {inr(r['upi'])}, udhaar {inr(r['udhaar'])}."
        if what == "both":
            say += f" Kharid {inr(r['otherTotal'])}."
        return Reply(say).add(type="panel", tab="today", period=span.as_dict())

    # ------------------------------------------------------------------ share (normal WhatsApp / email)
    async def share(self, what: str, party: str | None = None, bill_no: str | None = None, period_text: str | None = None, via: str = "whatsapp") -> Reply:
        span = span_from_speech(period_text or "") if period_text else None
        async with db.read() as conn:
            firm = await db.one(conn, "SELECT name FROM firms WHERE id = %s", self.base.firm_id)
        if what == "report":
            s = span or Span(today(), today(), "today")
            if via == "email":
                from ..worker.queue import enqueue

                await enqueue("email_report", firm_id=self.base.firm_id, kind="sale", start=str(s.start), end=str(s.end))
                return Reply("Sales report aapke email par bhej raha hoon.")
            r = await reports.trade_report(self.base.firm_id, "sale", s)
            text = share_svc.report_message(r, firm["name"])
            return Reply("Report taiyaar. Open WhatsApp dabaiye, chat chunke Send kijiye.").add(type="open_whatsapp", url=share_svc.wa_link(None, text), text=text, kind="report", period=s.as_dict())
        if what == "bill":
            no = (bill_no or "").upper()
            if not no and party:
                p, ask = await self._party(party)
                if not p:
                    return ask
                lst = await bills_svc.list_(self.base.firm_id, status="saved", q=None, limit=50)
                mine = [b for b in lst["items"] if b["partyId"] == p["id"]]
                no = mine[0]["no"] if mine else ""
            if not no:
                return Reply("Kaunsa bill bhejun? Bill number ya party ka naam boliye.")
            b = await bills_svc.get(self.base.firm_id, no, with_impact=True)
            text = share_svc.bill_message(b, b["party"], b["partySummary"]["balance"], firm["name"])
            return Reply(f"{no} WhatsApp par taiyaar — Send dabaiye.").add(type="open_whatsapp", url=share_svc.wa_link(b["party"]["phone"], text), text=text, ref=no, kind="bill", partyId=b["party"]["id"])
        p, ask = await self._party(party)
        if not p:
            return ask
        reminder = what == "reminder"
        async with db.read() as conn:
            st = await books.party_statement(conn, self.base.firm_id, p["id"], span)
        if via == "email":
            if not st["party"].get("email"):
                return Reply(f"{p['name']} ka email nahi hai. WhatsApp par bhej doon?")
            from ..worker.queue import enqueue

            await enqueue("email_statement", firm_id=self.base.firm_id, party_id=p["id"], to=st["party"]["email"], start=str(span.start) if span else None, end=str(span.end) if span else None)
            return Reply(f"{p['name']} ko statement email kar raha hoon.")
        text = share_svc.statement_message(st["party"], st["summary"], firm["name"], span, reminder)
        period = f" ({span.label()})" if span else ""
        return Reply(f"{p['name']} ka {'reminder' if reminder else 'statement'}{period} WhatsApp par taiyaar — Send dabaiye.").add(type="open_whatsapp", url=share_svc.wa_link(st["party"]["phone"], text), text=text, kind="statement", partyId=p["id"], period=span.as_dict() if span else None)

    # ------------------------------------------------------------------ misc
    async def trucks(self) -> Reply:
        rows = await ops.trips(self.base.firm_id)
        moving = [t for t in rows if t["status"] == "transit"]
        if not moving:
            return Reply("Abhi koi truck raste mein nahi hai.").add(type="panel", tab="trucks")
        parts = [f"{t['vehicleNo']} {t['to']} ja raha hai" + (f", ETA {t['eta'].astimezone(IST).strftime('%I:%M %p').lstrip('0')}" if t.get("eta") else "") for t in moving[:3]]
        return Reply(f"{len(moving)} truck raste mein: " + "; ".join(parts) + ".").add(type="panel", tab="trucks")

    async def stock(self, commodity: str | None = None) -> Reply:
        rows = await stock_svc.list_(self.base.firm_id)
        if commodity:
            await self._index()
            name = matching.commodity(commodity, self._stock)
            row = next((r for r in rows if r["commodity"] == name), None)
            if not row:
                return Reply(f"{commodity} stock mein nahi mila.")
            return Reply(f"{row['commodity']} godown mein {num(row['stockQty'])} quintal hai. Aaj ka rate {inr(row['rate'])}.")
        top = sorted(rows, key=lambda r: -r["stockQty"])[:3]
        return Reply("Godown mein " + ", ".join(f"{r['commodity']} {num(r['stockQty'])} quintal" for r in top) + ".").add(type="navigate", href="/stock", label="Stock")

    async def add_party(self, name: str, phone: str | None = None, type_: str = "buyer") -> Reply:
        # "नौ आठ साठ…": the words as heard beat the LLM's own digits (it turns a misheard saat into 60)
        phone = spoken_phone(self.quote or "") or phone
        unclear = False
        try:
            p = await parties.create(self.ctx, {"name": name, "phone": phone, "type": type_})
        except AppError as e:
            if e.code != "invalid_phone":
                return self._err(e)
            p, unclear = await parties.create(self.ctx, {"name": name, "type": type_}), True  # the party matters more than a garbled number
        self.invalidate()
        if unclear:
            self.pending = {"type": "need_phone", "party": p, "retry": None}
            return Reply(f"{p['name']} party ban gayi, lekin number saaf nahi suna. Number dobara boliye.").add(type="saved", entity="party", ref=p["id"])
        extra = "" if p["phone"] else " Mobile number baad mein add kar sakte hain — udhaar ke liye zaroori hai."
        return Reply(f"{p['name']} party ban gayi.{extra}").add(type="saved", entity="party", ref=p["id"])

    async def remind(self, note: str, when_text: str, party: str | None = None) -> Reply:
        when = parse_when(when_text)
        if not when:
            return Reply("Kab yaad dilaun? Jaise — kal subah, ya 2 ghante baad.")
        pid = None
        if party:
            p, ask = await self._party(party)
            if not p:
                return ask
            pid = p["id"]
        try:
            await ops.create_reminder(self.ctx, due_at=when, note=note, party_id=pid)
        except AppError as e:
            return self._err(e)
        return Reply(f"Theek hai, {when.strftime('%d %b')} ko {when.strftime('%I:%M %p').lstrip('0')} baje yaad dila dunga.")


# ------------------------------------------------------------------ "kal subah", "2 ghante baad", "shaam 5 baje"
_PARTS = {"subah": 9, "morning": 9, "dopahar": 13, "afternoon": 13, "shaam": 18, "evening": 18, "raat": 20, "night": 20}


def parse_when(text: str, ref: datetime | None = None) -> datetime | None:
    t = (text or "").lower()
    base = (ref or now()).astimezone(IST)
    if m := re.search(r"(\d+)\s*(ghante|ghanta|hours?|hrs?)", t):
        return base + timedelta(hours=int(m.group(1)))
    if m := re.search(r"(\d+)\s*(minute|min|mins|minutes)", t):
        return base + timedelta(minutes=int(m.group(1)))
    day = base.date()
    if re.search(r"\bparso\b|day after", t):
        day += timedelta(days=2)
    elif re.search(r"\bkal\b|tomorrow", t):
        day += timedelta(days=1)
    hour = next((h for k, h in _PARTS.items() if k in t), None)
    if m := re.search(r"(\d{1,2})(?::(\d{2}))?\s*(baje|am|pm|o'?clock)", t):
        hour = int(m.group(1)) % 24
        if m.group(3) == "pm" and hour < 12:
            hour += 12
        if m.group(3) == "baje" and hour < 8 and "subah" not in t:
            hour += 12  # "5 baje" in a shop means 5 PM
        minute = int(m.group(2) or 0)
    else:
        minute = 0
    if hour is None and day == base.date():
        return None
    out = datetime(day.year, day.month, day.day, hour if hour is not None else 9, minute, tzinfo=IST)
    if out <= base:
        out += timedelta(days=1)
    return out
