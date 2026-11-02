"""Voice stack wiring (no network): keyterms and provider selection."""

from livekit.agents import stt, tts

from mandikhata.agent import voice


def test_keyterms_prefers_crops_then_parties_and_fits_limits():
    parties = [{"name": "Ramesh Kumar", "alias": "Ramesh"}, {"name": "Agarwal & Sons", "alias": None}]
    stock = [{"commodity": "Wheat", "hindi": "Gehun"}, {"commodity": "Chana", "hindi": "Chana"}]
    terms = voice.keyterms(parties, stock)
    assert terms[: len(voice.BASE_TERMS)] == voice.BASE_TERMS
    assert terms.index("Wheat") < terms.index("Ramesh Kumar")
    assert "गेहूं" in terms and "चना" in terms and "Agarwal & Sons" in terms  # Hindi crop names even when the board keeps them in Latin
    many = [{"name": f"Party Number {i}", "alias": None} for i in range(200)]
    assert len(voice.keyterms(many, stock)) == 40
    assert voice._fit_sarvam(["गेहूं" * 12] * 40)  # trimmed to what Sarvam accepts, not an error


def test_stack_selection(monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "test")
    monkeypatch.setenv("LIVEKIT_API_KEY", "test")
    monkeypatch.setenv("LIVEKIT_API_SECRET", "test")
    monkeypatch.setenv("VOICE_STACK", "auto")
    assert isinstance(voice.make_tts(), tts.FallbackAdapter)
    assert isinstance(voice.make_stt(["udhaar"]), stt.FallbackAdapter)
    monkeypatch.setenv("VOICE_STACK", "livekit")
    assert type(voice.make_tts()).__module__.startswith("livekit.agents.inference")
    monkeypatch.setenv("VOICE_STACK", "sarvam")
    assert type(voice.make_stt([])).__module__.startswith("livekit.plugins.sarvam")
