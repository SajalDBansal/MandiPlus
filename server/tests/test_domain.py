"""Pure maths and parsing — must match the web app (web/src/lib/calc.ts, range.ts)."""

from datetime import date, datetime
from decimal import Decimal

from mandikhata.agent.brain import parse_when
from mandikhata.core.dates import IST, preset, span_from_speech
from mandikhata.core.money import inr, js_round
from mandikhata.domain import calc
from mandikhata.domain import match as m

SALE_CHARGES = [
    {"label": "Aadhat", "kind": "percent", "value": 2, "sign": 1},
    {"label": "Mandi fee", "kind": "percent", "value": 1, "sign": 1},
    {"label": "Palledari", "kind": "perQtl", "value": 12, "sign": 1},
]


def test_js_round_matches_math_round():
    assert js_round(Decimal("2.5")) == 3
    assert js_round(Decimal("-2.5")) == -2  # Math.round(-2.5) === -2
    assert js_round(Decimal("1.49")) == 1


def test_bill_total_matches_web_mb_1042():
    # The demo draft MB-1042: 40 qtl wheat @ 2,450 with sale charges = ₹1,01,420 on screen.
    out = calc.compute_bill([{"commodity": "Wheat", "qty": 40, "rate": 2450}], SALE_CHARGES)
    assert out["subtotal"] == 98000
    assert [c["amount"] for c in out["charges"]] == [1960, 980, 480]
    assert out["total"] == 101420
    assert out["aadhat"] == 1960
    assert out["itemsSummary"] == "Wheat 40 qtl"


def test_purchase_deduction_sign():
    out = calc.compute_bill([{"commodity": "Wheat", "qty": 42, "rate": 2425}], [{"label": "Hamali", "kind": "perQtl", "value": 10, "sign": -1}])
    assert out["total"] == 101850 - 420


def test_inr_indian_grouping():
    assert inr(101420) == "₹1,01,420"
    assert inr(1141917) == "₹11,41,917"
    assert inr(500) == "₹500"


def test_presets():
    t = date(2026, 11, 21)
    assert preset("7d", t).start == date(2026, 11, 15)
    assert preset("lastMonth", t).start == date(2026, 10, 1) and preset("lastMonth", t).end == date(2026, 10, 31)
    assert preset("fy", t).start == date(2026, 4, 1)


def test_speech_periods():
    assert span_from_speech("pichle mahine ka statement").preset == "lastMonth"
    assert span_from_speech("is hafte ki sales report").preset == "7d"
    assert span_from_speech("Ramesh ka khata") is None


def test_parse_when():
    ref = datetime(2026, 11, 21, 10, 0, tzinfo=IST)
    assert parse_when("kal subah", ref) == datetime(2026, 11, 22, 9, 0, tzinfo=IST)
    assert parse_when("2 ghante baad", ref) == datetime(2026, 11, 21, 12, 0, tzinfo=IST)
    assert parse_when("shaam 5 baje", ref).hour == 17
    assert parse_when("kuch bhi", ref) is None


PARTIES = [
    {"id": "1", "name": "Ramesh Traders", "alias": "Ramesh"},
    {"id": "2", "name": "Afzal Khan", "alias": "Afzal"},
    {"id": "3", "name": "Afzal Ahmed", "alias": "Afzal"},
    {"id": "4", "name": "Agarwal & Sons", "alias": "Agarwal"},
]


def test_party_match_exact_and_fuzzy():
    assert m.match("Ramesh", PARTIES)["match"]["id"] == "1"
    assert m.match("ramesh ji", PARTIES)["match"]["id"] == "1"
    assert m.match("agarwal", PARTIES)["match"]["id"] == "4"
    assert m.match("Agarwal and Sons", PARTIES)["match"]["id"] == "4"  # STT writes "and" for "&"


def test_party_match_ambiguous_asks():
    out = m.match("Afzal", PARTIES)
    assert out["match"] is None and out["ambiguous"] and len(out["options"]) == 2


def test_party_match_rejects_weak():
    assert m.match("Suresh", PARTIES)["match"] is None


def test_commodity_words():
    assert m.commodity("gehun") == "Wheat"
    assert m.commodity("40 quintal sarson") == "Mustard"
    assert m.commodity("pyaz") == "Onion"
