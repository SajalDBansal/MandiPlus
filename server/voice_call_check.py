"""Two-way voice call with Munim over LiveKit — a robot trader speaks Hindi, Munim answers by voice.

    docker compose run --rm api python -m mandikhata.seed --reset     # fresh demo firm
    uv run python voice_call_check.py --prepare                       # once, with the agent stopped: records the trader's lines
    uv run python voice_call_check.py                                 # agent must be running (compose --profile voice)

For every turn it checks what Munim said (its transcript), that Munim's AUDIO says the
same thing (Munim's voice transcribed back: clean audio), and the reply latency; at the
end it checks the database. Exit code 1 if anything failed. Costs a few LiveKit minutes.
The trader voice is LiveKit Inference (Cartesia) so the test runs without Sarvam credits. The lines are
recorded once (--prepare) because the LiveKit plan limits parallel TTS and the running agent holds some.
"""

from __future__ import annotations

import asyncio
import json
import re
import sys
import time
import wave
from pathlib import Path

import aiohttp
from dotenv import load_dotenv

ROOT = Path(__file__).parent
load_dotenv(ROOT / ".env")

from livekit import api, rtc  # noqa: E402
from livekit.agents import inference  # noqa: E402

from mandikhata.core import db, ids  # noqa: E402
from mandikhata.core.config import settings  # noqa: E402

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

FIRM, USER = "f_demo", "u_demo0"
TRADER_VOICE = ("cartesia/sonic-3", "a167e0f3-df7e-4d52-a9c3-f949145efdab")  # a different voice from Munim's
RATE = 48000

# (what the trader says, words Munim's reply must contain — any one of each group)
TURNS = [
    ("सजल के नाम से दस किलो सेब का बिल बना दो, यूपीआई पेमेंट फुल", [["bana doon"]]),
    ("हाँ बना दो", [["ban gayi"], ["rate"]]),
    ("एक सौ बीस रुपये किलो", [["10 kilo"], ["Save karun"]]),
    ("और पांच किलो केला भी जोड़ दो, चालीस रुपये किलो", [["Badal diya"], ["Kela"]]),
    ("हाँ, सेव कर दो", [["save ho gaya"]]),
    ("सेब का रेट एक सौ तीस कर दो", [["update ho gaya"]]),
    ("रमेश का कितना बाकी है?", [["lena hai", "baaki"], ["₹"]]),
    ("नया ग्राहक बनाओ मोहन लाल, नंबर नौ आठ सात छह पांच शून्य एक दो तीन चार", [["ban gayi"]]),
    ("आज की सेल कितनी हुई?", [["sale"], ["₹"]]),
    ("राजू से पंद्रह क्विंटल चना लिया, बावन सौ के रेट पे, कैश में", [["15 quintal"], ["Save karun"]]),
    ("हाँ, सेव कर दो", [["save ho gaya"]]),  # a bare "हाँ" is too short for speech-to-text
]

HI = "शून्य एक दो तीन चार पांच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे".split()
WORD = {w: i for i, w in enumerate(HI)} | {"पाँच": 5, "अट्ठारह": 18}
MULT = {"सौ": 100, "हज़ार": 1000, "हजार": 1000, "लाख": 100000, "करोड़": 10000000}


def numbers(text: str) -> set[str]:
    """Amounts in a transcript, whether written as digits or as Hindi words."""
    out = {n.replace(",", "") for n in re.findall(r"\d[\d,]*", text)}
    total = cur = 0
    active = False
    for tok in re.findall(r"[ऀ-ॿ]+|\S", text) + ["."]:
        if tok in WORD:
            cur += WORD[tok]
            active = True
        elif tok in MULT and active:
            if MULT[tok] == 100:
                cur *= 100
            else:
                total += max(cur, 1) * MULT[tok]
                cur = 0
        elif active:
            out.add(str(total + cur))
            total = cur = 0
            active = False
    return out


LINES = ROOT / "voice-samples" / "trader"


def load_line(n: int) -> list[rtc.AudioFrame]:
    with wave.open(str(LINES / f"{n:02}.wav"), "rb") as w:
        pcm = w.readframes(w.getnframes())
    step = 2 * RATE // 100  # 10 ms frames
    return [rtc.AudioFrame(pcm[i : i + step], RATE, 1, len(pcm[i : i + step]) // 2) for i in range(0, len(pcm) - step + 1, step)]


async def prepare() -> None:
    LINES.mkdir(parents=True, exist_ok=True)
    async with aiohttp.ClientSession() as http:
        for n, (text, _) in enumerate(TURNS, 1):
            if (LINES / f"{n:02}.wav").exists():
                continue
            for attempt in range(8):  # the plan's parallel-TTS limit frees up within a minute or so
                try:
                    frames = await synth(http, text)
                    break
                except Exception as e:
                    if attempt == 7:
                        raise
                    print(f"  TTS busy ({type(e).__name__}), retrying in 15 s")
                    await asyncio.sleep(15)
            with wave.open(str(LINES / f"{n:02}.wav"), "wb") as w:
                w.setnchannels(1)
                w.setsampwidth(2)
                w.setframerate(RATE)
                w.writeframes(b"".join(bytes(f.data) for f in frames))
            print(f"recorded {n:02}: {text}")


async def synth(session: aiohttp.ClientSession, text: str) -> list[rtc.AudioFrame]:
    tts = inference.TTS(TRADER_VOICE[0], voice=TRADER_VOICE[1], language="hi", sample_rate=RATE, http_session=session)
    s = tts.stream()
    s.push_text(text)
    s.end_input()
    frames = [ev.frame async for ev in s]
    await s.aclose()
    await tts.aclose()  # its connection pool keeps the websocket otherwise: the plan allows only a few
    return frames


async def transcribe(session: aiohttp.ClientSession, frames: list[rtc.AudioFrame]) -> str:
    if not frames:
        return ""
    stt = inference.STT("deepgram/nova-3", language="hi", http_session=session)
    s = stt.stream()
    sr = frames[0].sample_rate
    for f in frames + [rtc.AudioFrame(bytes(2 * (sr // 10)), sr, 1, sr // 10)] * 20:
        s.push_frame(f)
    s.end_input()
    out: list[str] = []

    async def read():
        async for ev in s:
            if ev.type.name == "FINAL_TRANSCRIPT" and ev.alternatives:
                out.append(ev.alternatives[0].text)

    try:
        await asyncio.wait_for(read(), 30)
    except asyncio.TimeoutError:
        pass
    await s.aclose()
    await stt.aclose()
    return " ".join(out)


class Call:
    def __init__(self) -> None:
        self.room = rtc.Room()
        self.source = rtc.AudioSource(RATE, 1)
        self.agent: rtc.RemoteParticipant | None = None
        self.said: list[tuple[float, str]] = []  # (time, Munim's finished sentence)
        self.heard: list[str] = []  # what Munim's speech-to-text made of the trader
        self.ui: list[dict] = []
        self.audio: list[rtc.AudioFrame] = []
        self.recording = False

    async def join(self) -> None:
        s = settings()
        meta = json.dumps({"firmId": FIRM, "userId": USER, "name": "Sajal", "role": "owner"})
        token = (
            api.AccessToken(s.livekit_api_key, s.livekit_api_secret)
            .with_identity(USER)
            .with_name("Robot trader")
            .with_metadata(meta)
            .with_grants(api.VideoGrants(room_join=True, room=f"munim-check-{ids.new('c', 8)}", can_publish=True, can_subscribe=True, can_publish_data=True))
            .with_room_config(api.RoomConfiguration(agents=[api.RoomAgentDispatch(agent_name=s.agent_name, metadata=meta)]))
            .to_jwt()
        )

        @self.room.on("track_subscribed")
        def _on_track(track, _pub, participant):
            if track.kind == rtc.TrackKind.KIND_AUDIO:
                asyncio.ensure_future(self._record(rtc.AudioStream(track, sample_rate=24000, num_channels=1)))

        async def on_transcript(reader: rtc.TextStreamReader, identity: str) -> None:
            text = await reader.read_all()
            if identity != USER and text.strip():
                self.said.append((time.monotonic(), text.strip()))
            elif identity == USER and reader.info.attributes.get("lk.transcription_final") == "true":
                self.heard.append(text.strip())

        async def on_ui(reader: rtc.TextStreamReader, _identity: str) -> None:
            self.ui.append(json.loads(await reader.read_all()))

        self.room.register_text_stream_handler("lk.transcription", lambda r, i: asyncio.ensure_future(on_transcript(r, i)))
        self.room.register_text_stream_handler("munim.ui", lambda r, i: asyncio.ensure_future(on_ui(r, i)))
        await self.room.connect(s.livekit_url, token)
        track = rtc.LocalAudioTrack.create_audio_track("mic", self.source)
        await self.room.local_participant.publish_track(track, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE))
        for _ in range(300):
            self.agent = next((p for p in self.room.remote_participants.values() if p.kind == rtc.ParticipantKind.PARTICIPANT_KIND_AGENT), None)
            if self.agent:
                return
            await asyncio.sleep(0.1)
        raise RuntimeError("Munim did not join — is the agent service running?")

    async def _record(self, stream: rtc.AudioStream) -> None:
        async for ev in stream:
            if self.recording:
                self.audio.append(ev.frame)

    def state(self) -> str:
        return (self.agent.attributes if self.agent else {}).get("lk.agent.state", "")

    async def wait_for(self, states: tuple[str, ...], timeout: float) -> float | None:
        """When Munim's state first becomes one of `states` (None on timeout)."""
        t0 = time.monotonic()
        while time.monotonic() - t0 < timeout:
            if self.state() in states:
                return time.monotonic()
            await asyncio.sleep(0.05)
        return None

    async def wait_listening(self, quiet: float = 1.2, timeout: float = 45) -> None:
        """Until Munim has finished speaking (and stays quiet for a moment)."""
        t0, calm = time.monotonic(), None
        while time.monotonic() - t0 < timeout:
            if self.state() == "listening":
                calm = calm or time.monotonic()
                if time.monotonic() - calm >= quiet:
                    return
            else:
                calm = None
            await asyncio.sleep(0.1)

    async def speak(self, frames: list[rtc.AudioFrame]) -> None:
        silence = rtc.AudioFrame(bytes(2 * RATE // 100), RATE, 1, RATE // 100)
        for f in frames:
            await self.source.capture_frame(f)
        for _ in range(150):  # 1.5 s of silence so Munim knows the trader stopped
            await self.source.capture_frame(silence)


async def main() -> int:
    failures: list[str] = []
    await db.open_pool(max_size=2)
    async with aiohttp.ClientSession() as http:
        if not (LINES / f"{len(TURNS):02}.wav").exists():
            print("Record the trader's lines first: uv run python voice_call_check.py --prepare (agent stopped)")
            return 1
        lines = [(text, want, load_line(n)) for n, (text, want) in enumerate(TURNS, 1)]
        call = Call()
        await call.join()
        print("Connected; Munim joined.\n")
        await call.wait_listening()  # greeting
        for n, (text, want, frames) in enumerate(lines, 1):
            before, heard_before = len(call.said), len(call.heard)
            call.audio, call.recording = [], True
            await call.speak(frames)  # ends with 1.5 s of silence
            t_end = time.monotonic() - 1.5
            started = await call.wait_for(("thinking", "speaking"), 15)  # Munim picked up the turn...
            spoke = await call.wait_for(("speaking",), 30) if started else None  # ...and starts talking
            await call.wait_listening()
            call.recording = False
            reply = " ".join(s for _, s in call.said[before:])
            latency = (spoke - t_end) if spoke else float("nan")
            heard_back = await transcribe(http, call.audio)
            ok_words = all(any(w.lower() in reply.lower() for w in group) for group in want)
            amounts = {a for a in numbers(reply) if len(a) >= 2}
            back = numbers(heard_back)
            clean = len(amounts & back) / len(amounts) if amounts else 1.0
            mark = "OK " if ok_words and clean >= 0.75 else "BAD"
            if mark == "BAD":
                failures.append(f"turn {n}: {text}")
            print(f"{mark} {n:2}. TRADER: {text}\n       HEARD : {' '.join(call.heard[heard_before:]) or '(nothing)'}\n       MUNIM : {reply or '(silence)'}\n       AUDIO : {heard_back or '(nothing)'}\n       first word {latency:.1f}s after the trader stopped · amounts heard in audio {clean:.0%}\n")
        await call.room.disconnect()

    async with db.read() as conn:
        sajal = await db.one(conn, "SELECT id FROM parties WHERE firm_id = %s AND name ILIKE 'sajal%%'", FIRM)
        fruit = await db.all(
            conn,
            """SELECT i.commodity, i.qty::float, i.rate::float, b.status, b.mode FROM bill_items i JOIN bills b ON b.id = i.bill_id
               WHERE b.firm_id = %s AND b.party_id = %s ORDER BY i.pos""",
            FIRM, sajal["id"] if sajal else "",
        )
        mohan = await db.one(conn, "SELECT phone FROM parties WHERE firm_id = %s AND name ILIKE 'mohan%%'", FIRM)
        purchase = await db.one(
            conn,
            """SELECT b.status, i.qty::float, i.rate::float FROM bills b JOIN bill_items i ON i.bill_id = b.id
               WHERE b.firm_id = %s AND b.kind = 'purchase' AND b.source = 'voice' ORDER BY b.created_at DESC LIMIT 1""",
            FIRM,
        )
    checks = {
        "new party Sajal created": bool(sajal),
        "Sajal's bill: 10 kg apples @130/kg + 5 kg kela @40/kg, saved, UPI": [(r["commodity"], r["qty"], r["rate"], r["status"], r["mode"]) for r in fruit]
        == [("Apples", 0.1, 13000.0, "saved", "upi"), ("Kela", 0.05, 4000.0, "saved", "upi")]
        or [(r["commodity"], r["qty"], r["rate"], r["status"], r["mode"]) for r in fruit] == [("Seb", 0.1, 13000.0, "saved", "upi"), ("Kela", 0.05, 4000.0, "saved", "upi")],
        "new customer Mohan Lal with his number": bool(mohan) and mohan["phone"] == "9876501234",
        "purchase 15 qtl chana @5200 saved": bool(purchase) and (purchase["status"], purchase["qty"], purchase["rate"]) == ("saved", 15.0, 5200.0),
    }
    for name, ok in checks.items():
        print(("OK  " if ok else "BAD ") + name)
        if not ok:
            failures.append(name)
    if not checks["Sajal's bill: 10 kg apples @130/kg + 5 kg kela @40/kg, saved, UPI"]:
        print("     found:", fruit)
    await db.close_pool()
    print(f"\n{len(TURNS) - sum(f.startswith('turn') for f in failures)}/{len(TURNS)} turns OK, {sum(not v for v in checks.values())} database check(s) failed")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(prepare()) if "--prepare" in sys.argv else asyncio.run(main()))
