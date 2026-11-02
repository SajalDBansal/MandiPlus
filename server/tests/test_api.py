"""The HTTP API end to end (ASGI, real Postgres + Redis)."""

from conftest import login


async def test_signup_needs_mobile_and_email(client, demo):
    r = await client.post("/auth/signup/start", json={"name": "Vikas", "email": "vikas@example.com", "phone": "12345", "firmName": "Vikas Traders", "acceptTerms": True})
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_phone"
    r = await client.post("/auth/signup/start", json={"name": "Vikas", "phone": "9876500001", "firmName": "Vikas Traders", "acceptTerms": True})
    assert r.status_code == 422  # email is required
    r = await client.post("/auth/signup/start", json={"name": "Vikas", "email": "vikas@example.com", "phone": "9876500001", "firmName": "Vikas Traders", "acceptTerms": False})
    assert r.json()["error"]["code"] == "terms_required"


async def test_signup_then_login_by_mobile(client, demo):
    s = await client.post("/auth/signup/start", json={"name": "Vikas Gupta", "email": "Vikas@Example.com", "phone": "+91 98765 00001", "firmName": "Vikas Traders", "mandi": "Panipat", "acceptTerms": True})
    assert s.status_code == 200, s.text
    bad = await client.post("/auth/signup/verify", json={"email": "vikas@example.com", "code": "000000" if s.json()["devCode"] != "000000" else "111111"})
    assert bad.status_code == 401 and bad.json()["error"]["data"]["triesLeft"] == 4
    ok = await client.post("/auth/signup/verify", json={"email": "vikas@example.com", "code": s.json()["devCode"]})
    assert ok.status_code == 200, ok.text
    assert ok.json()["user"]["phone"] == "9876500001" and ok.json()["user"]["role"] == "owner"
    assert "refreshToken" not in ok.json()  # browser: refresh token only in the httpOnly cookie
    # resend cooldown
    again = await client.post("/auth/login/start", json={"identifier": "9876500001"})
    assert again.status_code == 200
    again2 = await client.post("/auth/login/start", json={"identifier": "9876500001"})
    assert again2.status_code == 429
    # duplicate sign-up blocked
    dup = await client.post("/auth/signup/start", json={"name": "Xavier", "email": "other@example.com", "phone": "9876500001", "firmName": "Xavier Co", "acceptTerms": True})
    assert dup.status_code == 409


async def test_refresh_rotates(client, demo):
    s = (await client.post("/auth/login/start", json={"identifier": "owner@example.com"})).json()
    v = await client.post("/auth/login/verify", json={"identifier": "owner@example.com", "code": s["devCode"]}, headers={"X-Client": "mobile"})
    old = v.json()["refreshToken"]
    r1 = await client.post("/auth/refresh", json={"refreshToken": old}, headers={"X-Client": "mobile"})
    assert r1.status_code == 200
    r2 = await client.post("/auth/refresh", json={"refreshToken": old}, headers={"X-Client": "mobile"})
    assert r2.status_code == 401  # the old token stopped working


async def test_numbers_match_the_web_app(client, demo):
    h = await login(client)
    d = (await client.get("/dashboard", headers=h)).json()
    assert d["stats"]["salesTotal"] == 496537 and d["stats"]["salesCount"] == 14
    assert d["outstanding"]["receivable"] == 1141917 and d["outstanding"]["payable"] == 892112
    assert (await client.get("/ledgers/cash?range=today", headers=h)).json()["closing"] == 306698
    assert (await client.get("/ledgers/cash?range=30d", headers=h)).json()["opening"] == 245000
    assert (await client.get("/reports/sales?range=30d", headers=h)).json()["total"] == 842823
    st = (await client.get("/parties/p-rt?from=2026-11-01&to=2026-11-21", headers=h)).json()
    assert st["broughtForward"] == 100184 and st["closing"] == 240682


async def test_udhaar_needs_party_mobile(client, demo):
    h = await login(client)
    bill = {"kind": "sale", "partyId": "p-wk", "mode": "udhaar", "items": [{"commodity": "Wheat", "qty": 2, "rate": 2450}]}
    r = await client.post("/bills", json=bill, headers=h)
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "party_phone_required" and err["data"]["party"]["id"] == "p-wk"
    # cash is fine without a number
    assert (await client.post("/bills", json={**bill, "mode": "cash"}, headers=h)).status_code == 201
    await client.put("/parties/p-wk/phone", json={"phone": "98765 43210"}, headers=h)
    assert (await client.post("/bills", json=bill, headers=h)).status_code == 201


async def test_idempotent_create_and_edit_history(client, demo):
    h = await login(client)
    body = {"kind": "sale", "partyId": "p-rt", "mode": "cash", "items": [{"commodity": "Chana", "qty": 10, "rate": 5450}]}
    a = (await client.post("/bills", json=body, headers={**h, "Idempotency-Key": "k1"})).json()
    b = (await client.post("/bills", json=body, headers={**h, "Idempotency-Key": "k1"})).json()
    assert a["no"] == b["no"] == "MB-1043"
    u = (await client.patch(f"/bills/{a['no']}", json={"items": [{"commodity": "Chana", "qty": 10, "rate": 5500}]}, headers=h)).json()
    assert u["total"] > a["total"] and any(x["field"] == "Chana rate" for x in u["history"])
    stock = {s["commodity"]: s["stockQty"] for s in (await client.get("/stock", headers=h)).json()}
    assert stock["Chana"] == 290 - 10  # sale moved stock out once (not twice after the edit)
    c = (await client.post(f"/bills/{a['no']}/cancel", headers=h)).json()
    assert c["status"] == "cancelled"
    stock = {s["commodity"]: s["stockQty"] for s in (await client.get("/stock", headers=h)).json()}
    assert stock["Chana"] == 290


async def test_draft_confirm_is_idempotent(client, demo):
    h = await login(client)
    r1 = (await client.post("/bills/MB-1042/confirm", headers=h)).json()
    r2 = (await client.post("/bills/MB-1042/confirm", headers=h)).json()
    assert r1["status"] == r2["status"] == "saved"


async def test_cache_etag_and_invalidation(client, demo):
    h = await login(client)
    r1 = await client.get("/outstanding", headers=h)
    r2 = await client.get("/outstanding", headers={**h, "If-None-Match": r1.headers["etag"]})
    assert r2.status_code == 304
    await client.post("/payments", json={"partyId": "p-rt", "amount": 1000, "mode": "cash"}, headers=h)
    r3 = await client.get("/outstanding", headers={**h, "If-None-Match": r1.headers["etag"]})
    assert r3.status_code == 200 and r3.json()["receivable"] == 1141917 - 1000


async def test_staff_cannot_change_settings(client, demo):
    h = await login(client, "counter2@example.com")
    r = await client.patch("/settings", json={"aadhatPct": 3}, headers=h)
    assert r.status_code == 403


async def test_whatsapp_and_email(client, demo):
    h = await login(client)
    w = (await client.get("/share/whatsapp/statement/p-rt?reminder=true&range=month", headers=h)).json()
    assert w["url"].startswith("https://wa.me/919812045218") and "Statement period" in w["text"]
    e = await client.post("/share/email", json={"kind": "statement", "partyId": "p-rt"}, headers=h)
    assert e.status_code == 422 and e.json()["error"]["code"] == "party_email_required"
    e = await client.post("/share/email", json={"kind": "sales", "range": "7d"}, headers=h)
    assert e.status_code == 202


async def test_requires_login(client, demo):
    assert (await client.get("/bills")).status_code == 401


async def test_sync_snapshot_matches_web_shapes(client, demo):
    import json
    from pathlib import Path

    h = await login(client)
    r = await client.get("/sync", headers=h)
    assert r.status_code == 200
    s = r.json()
    mock = json.loads((Path(__file__).parents[1] / "seed" / "demo.json").read_text(encoding="utf-8"))
    assert s["meta"]["today"] == "2026-11-21"
    assert len(s["parties"]) == len(mock["parties"]) and len(s["bills"]) == len(mock["bills"])
    assert s["firm"]["cashOpening"] == mock["firm"]["cashOpening"]  # today's opening, as the web app expects
    b = next(x for x in s["bills"] if x["no"] == "MB-1042")
    assert b["date"].startswith("2026-11-21T") and b["date"].endswith("+05:30")
    assert b["items"][0]["qty"] == 40 and {c["label"] for c in b["charges"]} >= {"Aadhat", "Mandi fee"}
    assert s["series"]["d7"] == mock["series"]["d7"]  # demo keeps its chart history
    assert "demoSeries" not in s["settings"]
    again = await client.get("/sync", headers={**h, "If-None-Match": r.headers["etag"]})
    assert again.status_code == 304


async def test_client_ids_and_numbers(client, demo):
    h = await login(client)
    body = {"id": "b-web123", "no": "MB-1043", "kind": "sale", "partyId": "p-rt", "mode": "cash", "items": [{"commodity": "Wheat", "qty": 1, "rate": 2450}]}
    a = (await client.post("/bills", json=body, headers=h)).json()
    assert a["id"] == "b-web123" and a["no"] == "MB-1043"
    b = (await client.post("/bills", json={**body, "id": "b-web124"}, headers=h)).json()
    assert b["id"] == "b-web124" and b["no"] == "MB-1044"  # MB-1043 is taken: the next free number
    c = (await client.post("/bills", json={k: v for k, v in body.items() if k not in ("id", "no")}, headers=h)).json()
    assert c["no"] == "MB-1045"  # the counter moved past the client's numbers
    r = await client.post("/activity", json={"kind": "share", "title": "Opened WhatsApp for MB-1043"}, headers=h)
    assert r.status_code == 201
    r = await client.post("/activity", json={"kind": "bill", "title": "fake"}, headers=h)
    assert r.status_code == 422


async def test_agent_token_gets_a_fresh_room_each_call(client, demo):
    # A reused room would not re-dispatch the agent on a quick reconnect.
    h = await login(client)
    a, b = [(await client.post("/agent/token", headers=h)).json() for _ in range(2)]
    assert a["room"] != b["room"] and a["room"].startswith(f"munim-{demo}-") and b["room"].startswith(f"munim-{demo}-")
    assert a["rpcMethod"] == "munim.action" and a["uiTopic"] == "munim.ui"


async def test_two_users_saving_at_once_both_get_a_bill(client, demo):
    # Both phones propose the same next number; the second must get the one after, not a 500.
    import asyncio

    owner, staff = await login(client), await login(client, "counter2@example.com")
    body = {"no": "MB-1043", "kind": "sale", "partyId": "p-rt", "mode": "cash", "items": [{"commodity": "Chana", "qty": 1, "rate": 5000}]}
    a, b = await asyncio.gather(client.post("/bills", json=body, headers=owner), client.post("/bills", json=body, headers=staff))
    assert a.status_code == b.status_code == 201, (a.text, b.text)
    assert {a.json()["no"], b.json()["no"]} == {"MB-1043", "MB-1044"}


def test_client_ip_ignores_spoofed_forwarded_for():
    from starlette.requests import Request

    from mandikhata.api.deps import client_ip

    req = Request({"type": "http", "headers": [(b"x-forwarded-for", b"6.6.6.6")], "client": ("10.0.0.5", 1234)})
    assert client_ip(req) == "10.0.0.5"


async def test_voice_token_respects_voice_permissions(client, demo):
    from mandikhata.core import db

    staff = await login(client, "counter2@example.com")
    r = await client.post("/agent/token", headers=staff)  # seeded staff has voice off
    assert r.status_code == 403 and r.json()["error"]["code"] == "voice_not_allowed"
    async with db.tx() as conn:
        await db.run(conn, "UPDATE users SET voice = true WHERE email = 'counter2@example.com'")
    assert (await client.post("/agent/token", headers=staff)).status_code == 200
    await client.patch("/settings", json={"voiceOwnerOnly": True}, headers=await login(client))
    assert (await client.post("/agent/token", headers=staff)).status_code == 403
