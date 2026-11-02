"""Speech in and out for Munim.

Chosen by listening tests on Munim's own sentences (amounts, party names, Hinglish):
  * TTS  Sarvam bulbul:v4-flash, speaker "shubh_enhi_banking" (male, Hindi-English
         code-mix, banking style: reads ₹1,01,420 as "ek lakh ek hazaar chaar sau bees").
         Every amount survived a TTS -> STT round trip; first audio in ~0.5 s.
  * STT  Sarvam saaras:v4 in "codemix" mode (Hindi words in Devanagari, English words
         in Latin, amounts as digits), biased toward the firm's party and crop names.

If Sarvam fails (outage, no credits) the session switches to LiveKit Inference on the
same LiveKit key: Deepgram nova-3 (hi) to listen, Cartesia sonic-3.5 Hinglish voice to speak.

VOICE_STACK = auto (Sarvam, then LiveKit fallback) | sarvam | livekit
"""

from __future__ import annotations

import os
import re

from livekit.agents import inference, stt, tts
from livekit.plugins import sarvam

from ..domain.match import COMMODITY_WORDS

STT_MODEL = os.getenv("STT_MODEL", "saaras:v4")
TTS_MODEL = os.getenv("TTS_MODEL", "bulbul:v4-flash")
TTS_SPEAKER = os.getenv("TTS_SPEAKER", "shubh_enhi_banking")
TTS_PACE = float(os.getenv("TTS_PACE", "1.0"))
FALLBACK_STT = os.getenv("FALLBACK_STT", "deepgram/nova-3")
FALLBACK_TTS = os.getenv("FALLBACK_TTS", "cartesia/sonic-3.5")
# Cartesia's Hinglish voice (male, ~105 Hz): says udhaar / "Save karun?" natively, 9/9 amounts in round trips.
FALLBACK_VOICE = os.getenv("FALLBACK_VOICE", "228fca29-3a0a-435c-8728-5cb483251068")

# Words every mandi conversation uses; party names and crops are added per firm.
BASE_TERMS = ["udhaar", "quintal", "khata", "bill", "UPI", "cash", "mandi", "arhat", "bhada", "truck"]
_MAX_TERMS = 40  # Sarvam allows 50 (and ~8 KB in the URL); keep headroom
_LATIN = re.compile(r"^[A-Za-z0-9 .&'-]{2,64}$")


def stack() -> str:
    return os.getenv("VOICE_STACK", "auto").lower()


def keyterms(parties: list[dict], stock: list[dict]) -> list[str]:
    """Names the recogniser should expect: crops first (few, used constantly), then parties."""
    terms: list[str] = list(BASE_TERMS)
    for it in stock:
        devanagari = [w for w in COMMODITY_WORDS.get(it.get("commodity") or "", []) if not w.isascii()]  # "चना" as it is heard
        terms += [it.get("commodity") or "", it.get("hindi") or "", *devanagari]
    for p in parties:
        terms += [p.get("name") or "", p.get("alias") or ""]
    out: list[str] = []
    for t in terms:
        t = t.strip()
        if t and len(t) <= 64 and t not in out and (_LATIN.match(t) or len(t) <= 16):
            out.append(t)
        if len(out) >= _MAX_TERMS:
            break
    return out


def _fit_sarvam(terms: list[str]) -> list[str] | None:
    """Drop terms from the end until Sarvam accepts the list (Devanagari is ~8 bytes/char in the URL)."""
    from livekit.plugins.sarvam._utils import validate_keyterms

    terms = list(terms)
    while terms:
        try:
            return validate_keyterms(terms, STT_MODEL)
        except ValueError:
            terms.pop()
    return None


def make_stt(terms: list[str]) -> stt.STT:
    def primary() -> stt.STT:
        return sarvam.STT(
            model=STT_MODEL,
            language="hi-IN",
            mode=os.getenv("STT_MODE", "codemix"),
            flush_signal=True,
            keyterms=_fit_sarvam(terms) if STT_MODEL == "saaras:v4" else None,
        )

    def fallback() -> stt.STT:
        kept, size = [], 0
        for t in terms:  # Deepgram takes Hindi script too; at most 1200 characters in all
            if size + len(t) > 1200:
                break
            kept.append(t)
            size += len(t)
        return inference.STT(FALLBACK_STT, language="hi", extra_kwargs={"keyterm": kept[:50]} if kept else {})

    mode = stack()
    if mode == "sarvam":
        return primary()
    if mode == "livekit":
        return fallback()
    return stt.FallbackAdapter([primary(), fallback()])


def make_tts() -> tts.TTS:
    def primary() -> tts.TTS:
        return sarvam.TTS(model=TTS_MODEL, target_language_code="hi-IN", speaker=TTS_SPEAKER, pace=TTS_PACE, speech_sample_rate=24000)

    def fallback() -> tts.TTS:
        return inference.TTS(FALLBACK_TTS, voice=FALLBACK_VOICE, language="hi", sample_rate=24000)

    mode = stack()
    if mode == "sarvam":
        return primary()
    if mode == "livekit":
        return fallback()
    return tts.FallbackAdapter([primary(), fallback()], sample_rate=24000)
