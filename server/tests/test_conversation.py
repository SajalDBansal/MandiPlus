"""Munim with the REAL LLM in text mode (no microphone / LiveKit room), checked against Postgres.

Needs LLM credentials in server/.env: LiveKit keys (LLM_PROVIDER=livekit), OPENAI_API_KEY or ANTHROPIC_API_KEY.
Run:  uv run pytest tests/test_conversation.py -s     (-s prints every transcript)
"""

from __future__ import annotations

import json
import os
import statistics
import sys
import time

import pytest
from dotenv import dotenv_values

from mandikhata.core import db

# conftest overrides the data settings; pick the LLM keys from server/.env.
_env = dotenv_values(os.path.join(os.path.dirname(__file__), "..", ".env"))
for k in ("OPENAI_API_KEY", "ANTHROPIC_API_KEY", "LLM_MODEL", "LLM_REASONING", "LLM_PROVIDER", "LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"):
    if _env.get(k) and not os.environ.get(k):
        os.environ[k] = _env[k]

pytestmark = pytest.mark.skipif(not (os.getenv("OPENAI_API_KEY") or os.getenv("ANTHROPIC_API_KEY") or os.getenv("LIVEKIT_API_KEY")), reason="no LLM credentials in server/.env")

TURN_TIMES: list[float] = []
if hasattr(sys.stdout, "reconfigure"):  # Windows consoles default to cp1252, which has no ₹
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


class Chat:
    def __init__(self, session, agent, ui):
        self.session, self.agent, self.ui = session, agent, ui
        self.log: list[str] = []

    async def say(self, text: str) -> dict:
        spoken_before, ui_before = len(self.agent.spoken), len(self.ui)
        t0 = time.perf_counter()
        result = await self.session.run(user_input=text)
        TURN_TIMES.append(time.perf_counter() - t0)
        calls = [(ev.item.name, {k: v for k, v in json.loads(ev.item.arguments or "{}").items() if v not in (None, [], "")}) for ev in result.events if ev.type == "function_call"]
        turn = {"calls": calls, "reply": " ".join(self.agent.spoken[spoken_before:]), "ui": self.ui[ui_before:]}
        self.log.append(f"TRADER: {text}\n  tools: {calls}\n  MUNIM: {turn['reply']}\n  ui: {[e['type'] for e in turn['ui']]}")
        return turn


@pytest.fixture
async def chat(demo):
    from livekit.agents import AgentSession

    from mandikhata.agent.brain import Brain
    from mandikhata.agent.munim import Munim, make_llm

    ui: list[dict] = []

    async def sink(e):
        ui.append(e)

    agent = Munim(Brain(demo, "u_demo0", "Sajal"), ui=sink, greet=False)
    async with make_llm() as llm, AgentSession(llm=llm) as session:
        await session.start(agent)
        c = Chat(session, agent, ui)
        yield c
        print("\n" + "\n".join(c.log))


async def _bill_count(status: str) -> int:
    async with db.read() as conn:
        return await db.val(conn, "SELECT count(*) FROM bills WHERE firm_id = 'f_demo' AND status = %s AND source = 'voice'", status)


async def test_udhaar_bill_then_haan(chat):
    before = await _bill_count("saved")
    t = await chat.say("Ramesh ko 40 quintal gehun 2450 ke rate pe udhaar de do")
    assert t["calls"] and t["calls"][0][0] == "make_bill"
    assert "Save karun?" in t["reply"] and "1,01,420" in t["reply"]
    t = await chat.say("haan")  # fast path: no LLM call
    assert t["calls"] == [] and "save ho gaya" in t["reply"]
    assert await _bill_count("saved") == before + 1


async def test_party_without_mobile_asks_for_number(chat):
    async with db.tx() as conn:
        await db.run(conn, "UPDATE parties SET phone = NULL, whatsapp = NULL WHERE id = 'p-sg'")
    t = await chat.say("Shree Ganesh Foods ko 5 quintal chana udhaar")
    assert any(e["type"] == "request_phone" for e in t["ui"]), t
    assert "mobile number" in t["reply"]
    t = await chat.say("unka number 98765 43210 hai")
    assert any(e["type"] == "phone_saved" for e in t["ui"]) and "Save karun?" in t["reply"]


async def test_navigation_without_llm(chat):
    t = await chat.say("show me the ledger page")
    assert t["calls"] == [] and t["ui"][0]["href"] == "/ledgers"


async def test_questions_route_to_the_right_tools(chat):
    t = await chat.say("Ramesh ka kitna baaki hai?")
    assert t["calls"][0][0] == "balance" and "2,40,682" in t["reply"]
    t = await chat.say("aaj ki sale kitni hui")
    assert t["calls"][0][0] == "summary" and "4,96,537" in t["reply"]
    t = await chat.say("Agarwal and Sons ne 50 hazaar UPI se diye")
    assert t["calls"][0][0] == "record_money" and t["calls"][0][1].get("amount") == 50000


async def test_kg_bill_for_a_new_customer_then_add_and_change(chat):
    # The trader's own words. Sajal isn't a party; apples aren't on the stock board.
    t = await chat.say("sajal ke naam se 10 kg apples ka bill bana do upi payment full")
    assert t["calls"][0][0] == "make_bill" and "bana doon?" in t["reply"], t
    t = await chat.say("haan bana do")
    assert "nayi party ban gayi" in t["reply"] and "rate" in t["reply"], t
    t = await chat.say("120 rupaye kilo")
    assert t["calls"][0][0] == "update_bill" and "10 kilo" in t["reply"] and "Save karun?" in t["reply"], t
    t = await chat.say("aur 5 kilo kela bhi add karo 40 rupaye kilo")
    assert t["calls"][0][0] == "update_bill" and "Kela" in t["reply"] and "Badal diya" in t["reply"], t
    t = await chat.say("haan")
    assert t["calls"] == [] and "save ho gaya" in t["reply"], t
    t = await chat.say("apples ka rate 130 kar do")
    assert t["calls"][0][0] == "update_bill" and "update ho gaya" in t["reply"], t


async def test_midway_change_purchase_and_new_party(chat):
    t = await chat.say("Ramesh ko 20 quintal gehun do")
    assert t["calls"][0][0] == "make_bill" and "cash, UPI ya udhaar" in t["reply"], t
    t = await chat.say("nahi nahi 25 quintal, aur rate 2500")
    assert t["calls"][0][0] == "update_bill" and "25 quintal" in t["reply"] and "2,500" in t["reply"], t
    t = await chat.say("cash")
    assert t["calls"] == [] and "Save karun?" in t["reply"], t
    t = await chat.say("payment udhaar kar do")
    assert t["calls"][0][0] == "update_bill" and "Udhaar" in t["reply"], t
    t = await chat.say("theek hai save karo")
    assert "save ho gaya" in t["reply"], t
    t = await chat.say("Raju se 15 quintal chana liya 5200 ke rate pe cash mein")
    assert t["calls"][0][0] == "make_bill" and t["calls"][0][1].get("kind") == "purchase" and "Save karun?" in t["reply"], t
    t = await chat.say("haan")
    assert "save ho gaya" in t["reply"], t
    t = await chat.say("naya customer banao Mohan Lal, number 9876501234")
    assert t["calls"][0][0] == "add_party" and "ban gayi" in t["reply"], t
    t = await chat.say("Mohan Lal ka balance batao")
    assert t["calls"][0][0] == "balance", t


def teardown_module():
    if TURN_TIMES:
        print(f"\nLLM turns: n={len(TURN_TIMES)} median={statistics.median(TURN_TIMES):.2f}s max={max(TURN_TIMES):.2f}s")
