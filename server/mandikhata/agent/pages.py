"""App pages Munim can open. Keys are what the LLM tool accepts; patterns drive the no-LLM fast path."""

from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class Page:
    key: str
    href: str
    label: str
    say: str
    pattern: str


PAGES: list[Page] = [
    Page("new_bill", "/bills/new", "New bill", "Naya bill form khol raha hoon.", r"naya bill|new bill|bill (form|banane)"),
    Page("purchase_entry", "/bills/new?kind=purchase", "Purchase entry", "Purchase entry form khol raha hoon.", r"purchase entry|kharid (entry|form)|nayi kharid"),
    Page("debtors", "/debtors", "Debtors", "Debtors khol raha hoon — jinse paisa lena hai.", r"debtor|lena hai|lenadaar|lene wale"),
    Page("creditors", "/creditors", "Creditors", "Creditors khol raha hoon — jinko paisa dena hai.", r"creditor|dena hai|denadaar|dene wale"),
    Page("ledgers", "/ledgers", "Account ledgers", "Account ledgers khol raha hoon.", r"ledger|cash book|upi book|udhaar book|khata ?book|bahi"),
    Page("parties", "/parties", "Parties", "Parties ki list khol raha hoon.", r"\bpart(y|ies)\b|parti(yan|on)"),
    Page("bills", "/bills", "Bills register", "Bills register khol raha hoon.", r"bills?( register| list| ki list)?\b|saare bill"),
    Page("reports", "/reports", "Reports", "Reports khol raha hoon.", r"\breports?\b"),
    Page("transport", "/transport", "Transportation", "Transport khol raha hoon.", r"transport|truck|gaadi|gaadiyan|trip"),
    Page("stock", "/stock", "Stock", "Stock khol raha hoon.", r"stock|godown|maal kitna|rates? board"),
    Page("activity", "/activity", "Activity log", "Activity log khol raha hoon.", r"activity|\blog\b|history"),
    Page("notifications", "/notifications", "Notifications", "Notifications khol raha hoon.", r"notification|alert"),
    Page("settings", "/settings", "Settings", "Settings khol raha hoon.", r"setting"),
    Page("dashboard", "/dashboard", "Dashboard", "Dashboard par le chal raha hoon.", r"dashboard|home|ghar|main page"),
]
BY_KEY = {p.key: p for p in PAGES}
KEYS = [p.key for p in PAGES]

# "show / open / take me to …" in Hinglish and English.
NAV_VERB = re.compile(r"\b(dikhao|dikha do|dikhaiye|dikhana|kholo|khol do|kholiye|kholna|open|show|go to|take me|le chalo|le chal|chalo|jao|par jao|pe jao)\b")


# Speech-to-text writes Hindi words in Devanagari ("लेजर पेज दिखाओ"); the patterns above are Latin.
DEVANAGARI = {
    "दिखाओ": "dikhao", "दिखा": "dikha", "दो": "do", "दिखाइए": "dikhaiye", "दिखाना": "dikhana", "खोलो": "kholo", "खोल": "khol",
    "खोलिए": "kholiye", "खोलना": "kholna", "चलो": "chalo", "ले": "le", "जाओ": "jao", "पर": "par", "पे": "pe",
    "लेजर": "ledger", "लेज़र": "ledger", "पेज": "page", "बिल": "bill", "बिलों": "bills", "नया": "naya", "खरीद": "kharid",
    "पार्टी": "party", "पार्टियां": "partiyan", "पार्टियाँ": "partiyan", "रिपोर्ट": "report", "रिपोर्ट्स": "reports",
    "ट्रांसपोर्ट": "transport", "ट्रक": "truck", "गाड़ी": "gaadi", "स्टॉक": "stock", "स्टाक": "stock", "गोदाम": "godown",
    "देनदार": "denadaar", "लेनदार": "lenadaar", "खाता": "khata", "बही": "bahi", "डैशबोर्ड": "dashboard", "होम": "home",
    "सेटिंग": "setting", "सेटिंग्स": "settings", "एक्टिविटी": "activity", "नोटिफिकेशन": "notification",
}


def _latin(text: str) -> str:
    return " ".join(DEVANAGARI.get(w, w) for w in re.sub(r"[।?!.,]", " ", text.lower()).split())


def find_page(text: str) -> Page | None:
    t = _latin(text)
    for p in PAGES:
        if re.search(p.pattern, t):
            return p
    return None


def wants_navigation(text: str) -> bool:
    return bool(NAV_VERB.search(_latin(text)))
