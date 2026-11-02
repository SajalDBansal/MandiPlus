"""The LiveKit Agent: prompt + tools. Tools only extract what the trader said and call the brain.

Latency design
  * Fast path first: "haan" / "nahi" / a spoken mobile number / "ledger page dikhao"
    are answered without calling the LLM at all.
  * One tool per turn (tool_choice=required, no parallel calls), and the tool speaks
    the server-built sentence itself (ToolResult(reply_required=False)) — so there
    is never a second LLM round trip.
  * Tools call the services in-process (no HTTP hop); party names come from a
    cached index that refreshes when the firm's data changes.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Awaitable, Callable, Literal

from livekit.agents import Agent, RunContext, function_tool
from livekit.agents.llm import ToolResult
from pydantic import BaseModel, Field

from .brain import Brain, Reply

log = logging.getLogger("munim")
UiSink = Callable[[dict], Awaitable[None]]

Page = Literal["dashboard", "new_bill", "purchase_entry", "bills", "debtors", "creditors", "parties", "ledgers", "reports", "transport", "stock", "activity", "notifications", "settings"]

INSTRUCTIONS = """
You are "Munim", the voice accountant of a mandi commission agent (aadhti) in India.
The trader speaks Hindi, Hinglish or English at a busy counter. You operate the
MandiKhata app ONLY through tools.

RULES
1. For EVERY trader message call exactly ONE tool. The tool speaks the reply itself:
   never write a reply and never say or calculate a number yourself.
2. Write names and commodities in Roman letters: रमेश -> Ramesh, गेहूं -> gehun.
3. Fill only what was said in THIS message. Never invent a party, quantity, rate or
   payment mode — leave it empty and the system will ask.
4. "X se …" = bought FROM X (kind purchase); "X ko …" = sold TO X (kind sale). Trust se/ko
   over the verb: speech-to-text often turns "liya" into "diya".
4b. The trader's latest correction wins ("2400... nahi 2450" -> 2450).
5. Money: "50 hazaar" = 50000, "1 lakh" = 100000, "dedh lakh" = 150000.
   Units: give the unit that was said — kg (kilo), quintal, ton. Quintal if none was said.
   A rate is per the unit said with it: "120 rupaye kilo" -> rate 120, rate_unit kg.
6. Payment words: cash/nakad -> cash; UPI/PhonePe/GPay/online -> upi;
   udhaar/khata mein/baad mein -> udhaar. "5000 abhi, baaki udhaar" -> udhaar + paid_now 5000.
7. A BILL IS A CONVERSATION. Start it with make_bill (even with only some details).
   Everything after that about the same bill -> update_bill: answers to Munim's questions
   (party name, quantity, rate, payment), additions ("aur 5 kilo kela"), removals
   ("seb hata do"), changes ("rate 130 kar do", "party Ramesh kar do", "payment udhaar
   kar do") — also after the bill was saved. A party Munim doesn't know: just pass the
   name; Munim offers to create it.
8. Navigation ("ledger dikhao", "show me reports", "Ramesh ka khata kholo") -> open_page.
9. A spoken mobile number for a party -> give_phone. "Naya customer/grahak X, number …"
   -> add_party with the name and number.
10. If the message is unclear or not for you (customers talking), call ignore.

TOOLS (one per message)
make_bill · update_bill · give_phone · confirm · cancel · record_money ·
balance · summary · share · open_page · trucks · stock · add_party · remind · ignore
"""


Unit = Literal["quintal", "kg", "ton"]


# The chat shows Hinglish; the voice gets crop names in Hindi script (it reads "Seb" like English).
SPEAK_HINDI = {
    "gehun": "गेहूं", "sarson": "सरसों", "chana": "चना", "dhaan": "धान", "pyaaz": "प्याज", "moong": "मूंग",
    "seb": "सेब", "kela": "केला", "aam": "आम", "aloo": "आलू", "tamatar": "टमाटर", "santra": "संतरा",
}
_SPEAK = re.compile(r"\b(" + "|".join(SPEAK_HINDI) + r")\b", re.I)


def speakable(text: str) -> str:
    return _SPEAK.sub(lambda m: SPEAK_HINDI[m.group(1).lower()], text)


class Item(BaseModel):
    commodity: str = Field(description="as said, Roman letters: gehun, sarson, chana, seb, kela, pyaz…")
    qty: float | None = Field(default=None, description="quantity as said; empty if not said")
    unit: Unit = Field(default="quintal", description="unit of qty as said (kilo -> kg)")
    rate: float | None = Field(default=None, description="rupees per rate_unit; empty if not said")
    rate_unit: Unit | None = Field(default=None, description="unit the rate is per ('120 kilo' -> kg); empty = same as unit")


class Munim(Agent):
    def __init__(self, brain: Brain, ui: UiSink | None = None, greet: bool = True) -> None:
        super().__init__(instructions=INSTRUCTIONS)
        self.brain = brain
        self._ui = ui
        self._greet = greet
        self._last_user_id: str | None = None
        self.spoken: list[str] = []

    # ------------------------------------------------------------------ output
    async def emit(self, reply: Reply) -> None:
        for event in reply.ui:
            if self._ui:
                try:
                    await self._ui(event)
                except Exception:  # the screen may have gone; speaking must still work
                    log.exception("ui event failed: %s", event.get("type"))
        if reply.say:
            self.spoken.append(reply.say)
            self.session.say(reply.say, allow_interruptions=True)

    async def _done(self, reply: Reply) -> ToolResult:
        await self.emit(reply)
        return ToolResult(json.dumps({"spoken": reply.say}, ensure_ascii=False), reply_required=False)

    async def on_enter(self) -> None:
        if self._greet:
            await self.emit(Reply("Namaste ji, Munim hazir hai. Bill banana hai ya hisaab dekhna hai?"))

    async def tts_node(self, text, model_settings):
        async def hindi(chunks):
            async for chunk in chunks:
                yield speakable(chunk)

        async for frame in Agent.default.tts_node(self, hindi(text), model_settings):
            yield frame

    async def llm_node(self, chat_ctx, tools, model_settings):
        last = next((it for it in reversed(chat_ctx.items) if getattr(it, "role", None) == "user"), None)
        if last is not None and getattr(last, "id", None) != self._last_user_id:
            self._last_user_id = getattr(last, "id", None)
            text = last.text_content or ""
            self.brain.heard(text)
            try:
                reply = await self.brain.fast(text)
            except Exception:
                log.exception("fast path failed")
                reply = None
            if reply is not None:
                log.info("fast path: %r", text)
                await self.emit(reply)
                return
        async for chunk in Agent.default.llm_node(self, chat_ctx, tools, model_settings):
            yield chunk

    # ------------------------------------------------------------------ tools
    @function_tool()
    async def make_bill(
        self,
        context: RunContext,
        party: str | None = None,
        items: list[Item] | None = None,
        kind: Literal["sale", "purchase"] = "sale",
        payment: Literal["cash", "upi", "udhaar"] | None = None,
        paid_now: float | None = None,
        paid_now_mode: Literal["cash", "upi"] | None = None,
    ) -> ToolResult:
        """Start a sale bill (or a purchase entry from a kisan). Reads it back and asks to save."""
        return await self._done(await self.brain.make_bill(party, [i.model_dump() for i in items or []], kind, payment, paid_now, paid_now_mode))

    @function_tool()
    async def give_phone(self, context: RunContext, phone: str, party: str | None = None) -> ToolResult:
        """A 10-digit mobile number for the party Munim asked about, or for the party named (digits only)."""
        return await self._done(await self.brain.give_phone(phone, None, party))

    @function_tool()
    async def confirm(self, context: RunContext) -> ToolResult:
        """Yes / save / kaat do — for the question Munim just asked."""
        return await self._done(self.brain.unclear(True) or await self.brain.confirm())

    @function_tool()
    async def cancel(self, context: RunContext) -> ToolResult:
        """No / cancel / rehne do."""
        return await self._done(self.brain.unclear(False) or await self.brain.cancel())

    @function_tool()
    async def update_bill(
        self,
        context: RunContext,
        party: str | None = None,
        add_items: list[Item] | None = None,
        remove: str | None = None,
        commodity: str | None = None,
        qty: float | None = None,
        rate: float | None = None,
        unit: Unit | None = None,
        payment: Literal["cash", "upi", "udhaar"] | None = None,
        paid_now: float | None = None,
        paid_now_mode: Literal["cash", "upi"] | None = None,
        bill_no: str | None = None,
    ) -> ToolResult:
        """Fill in or change the bill being made, its draft, or a saved bill: answers to Munim's
        questions, new items (add_items), removing an item (remove = commodity), a new qty/rate
        for one commodity, party, payment. bill_no only when the trader names another bill."""
        return await self._done(
            await self.brain.update_bill(bill_no, party, [i.model_dump() for i in add_items or []], remove, commodity, qty, rate, unit, payment, paid_now, paid_now_mode)
        )

    @function_tool()
    async def record_money(self, context: RunContext, party: str, amount: float, mode: Literal["cash", "upi"] | None = None, direction: Literal["in", "out"] = "in") -> ToolResult:
        """Money received from a party (in) or paid to a party (out). Asks before saving."""
        return await self._done(await self.brain.record_money(party, amount, mode, direction))

    @function_tool()
    async def balance(self, context: RunContext, party: str | None = None) -> ToolResult:
        """Outstanding of one party, or of everyone if no party is said."""
        return await self._done(await self.brain.balance(party))

    @function_tool()
    async def summary(self, context: RunContext, what: Literal["sales", "purchase", "both"] = "sales", period: str | None = None) -> ToolResult:
        """Sales / purchase totals. period = the words said, e.g. 'aaj', 'is hafte', 'pichle mahine'."""
        return await self._done(await self.brain.summary(what, period))

    @function_tool()
    async def share(
        self,
        context: RunContext,
        what: Literal["bill", "statement", "reminder", "report"],
        party: str | None = None,
        bill_no: str | None = None,
        period: str | None = None,
        via: Literal["whatsapp", "email"] = "whatsapp",
    ) -> ToolResult:
        """Send a bill, khata statement, payment reminder or sales report (WhatsApp or email)."""
        return await self._done(await self.brain.share(what, party, bill_no, period, via))

    @function_tool()
    async def open_page(self, context: RunContext, page: Page = "dashboard", party: str | None = None, bill_no: str | None = None, period: str | None = None) -> ToolResult:
        """Open a page of the app. With party -> that party's khata; with bill_no -> that bill."""
        return await self._done(await self.brain.open(page, party, bill_no, period))

    @function_tool()
    async def trucks(self, context: RunContext) -> ToolResult:
        """Which trucks are on the road."""
        return await self._done(await self.brain.trucks())

    @function_tool()
    async def stock(self, context: RunContext, commodity: str | None = None) -> ToolResult:
        """Godown stock (and today's rate) of a commodity or overall."""
        return await self._done(await self.brain.stock(commodity))

    @function_tool()
    async def add_party(self, context: RunContext, name: str, phone: str | None = None, type: Literal["buyer", "kisan", "supplier", "transporter", "labour"] = "buyer") -> ToolResult:
        """Create a new party."""
        return await self._done(await self.brain.add_party(name, phone, type))

    @function_tool()
    async def remind(self, context: RunContext, note: str, when: str, party: str | None = None) -> ToolResult:
        """Set a reminder. when = the words said ('kal subah', '2 ghante baad', 'shaam 5 baje')."""
        return await self._done(await self.brain.remind(note, when, party))

    @function_tool()
    async def ignore(self, context: RunContext) -> ToolResult:
        """Background talk or nothing for Munim to do. Stay silent."""
        return ToolResult(json.dumps({"spoken": ""}), reply_required=False)


def make_llm():
    """The routing LLM. LLM_PROVIDER picks where it runs:
      livekit   — LiveKit Inference: billed to the LiveKit project, uses LIVEKIT_API_KEY/SECRET (no OpenAI key)
      openai    — direct OpenAI (OPENAI_API_KEY)
      anthropic — direct Anthropic (claude-* models, ANTHROPIC_API_KEY)
    Default: openai if OPENAI_API_KEY is set, otherwise livekit."""
    import os

    model = os.getenv("LLM_MODEL", "gpt-5.4-mini")
    provider = os.getenv("LLM_PROVIDER") or ("anthropic" if model.startswith("claude") else "openai" if os.getenv("OPENAI_API_KEY") else "livekit")
    reasoning = os.getenv("LLM_REASONING", "low") if "gpt-5" in model else None
    if provider == "livekit":
        from livekit.agents import inference

        kwargs: dict = {"model": model if "/" in model else f"openai/{model}", "extra_kwargs": {"tool_choice": "required", "parallel_tool_calls": False}}
        if reasoning:
            kwargs["reasoning"] = reasoning
        return inference.LLM(**kwargs)
    if provider == "anthropic":
        from livekit.plugins import anthropic

        return anthropic.LLM(model=model, max_tokens=1024, caching="ephemeral", tool_choice="auto")  # same as the Bolo prototype
    from livekit.plugins import openai

    kwargs = {"model": model, "tool_choice": "required", "parallel_tool_calls": False}
    if reasoning:
        kwargs["reasoning_effort"] = reasoning
    return openai.LLM(**kwargs)
