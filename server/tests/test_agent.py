"""Munim's brain without LiveKit or an LLM: fast paths, the udhaar mobile-number flow, navigation."""

from mandikhata.agent.brain import Brain
from mandikhata.core import db


def types(reply):
    return [e["type"] for e in reply.ui]


async def test_navigation_fast_path(demo):
    b = Brain(demo, "u_demo0", "Sajal")
    r = await b.fast("show me the ledger page")
    assert r and r.ui[0] == {"type": "navigate", "href": "/ledgers", "label": "Account ledgers"}
    r = await b.fast("debtors dikhao")
    assert r.ui[0]["href"] == "/debtors"
    r = await b.fast("Ramesh ka khata kholo")
    assert r.ui[0]["href"] == "/parties/p-rt"
    assert await b.fast("Ramesh ko 40 quintal gehun") is None  # not navigation: goes to the LLM
    # Speech-to-text writes Hindi in Devanagari
    assert (await b.fast("लेजर पेज दिखाओ।")).ui[0]["href"] == "/ledgers"
    assert (await b.fast("स्टॉक खोलो")).ui[0]["href"] == "/stock"
    assert await b.fast("रमेश को दस क्विंटल गेहूं") is None


async def test_udhaar_without_mobile_asks_and_opens_form(demo):
    b = Brain(demo, "u_demo0", "Sajal")
    r = await b.make_bill("walk in", [{"commodity": "gehun", "qty": 2, "rate": 2450}], "sale", "udhaar")
    assert "mobile number" in r.say and "add kijiye" in r.say
    ev = r.ui[0]
    assert ev["type"] == "request_phone" and ev["party"]["id"] == "p-wk" and ev["reason"] == "udhaar"
    # The trader speaks the number: handled by the fast path, then the draft is read back.
    r = await b.fast("98765 43210")
    assert r.ui[0]["type"] == "phone_saved" and r.say.startswith("Number save ho gaya")
    assert "Save karun?" in r.say and "Udhaar" in r.say
    assert b.pending["type"] == "confirm_bill"
    no = b.pending["no"]
    r = await b.fast("haan")
    assert "save ho gaya" in r.say
    async with db.read() as conn:
        bill = await db.one(conn, "SELECT status, mode, source FROM bills WHERE firm_id = %s AND no = %s", demo, no)
        phone = await db.val(conn, "SELECT phone FROM parties WHERE id = 'p-wk'")
    assert bill == {"status": "saved", "mode": "udhaar", "source": "voice"} and phone == "9876543210"


async def test_phone_form_submission_path(demo):
    b = Brain(demo, "u_demo0", "Sajal")
    await b.make_bill("walk in buyer", [{"commodity": "chana", "qty": 1, "rate": 5400}], "sale", "udhaar")
    r = await b.give_phone("12345")  # bad number from the form
    assert r.ui[0]["type"] == "phone_error" and b.pending["type"] == "need_phone"
    r = await b.give_phone("9876500002")
    assert b.pending["type"] == "confirm_bill"
    r = await b.fast("nahi")
    assert r.ui[0]["type"] == "bill_cancelled"
    async with db.read() as conn:
        assert await db.val(conn, "SELECT status FROM bills WHERE no = %s AND firm_id = %s", r.ui[0]["ref"], demo) == "cancelled"


async def test_asks_payment_and_uses_board_rate(demo):
    b = Brain(demo, "u_demo0", "Sajal")
    r = await b.make_bill("Ramesh", [{"commodity": "gehun", "qty": 40}], "sale", None)
    assert "cash, UPI ya udhaar" in r.say and "2,450" in r.say  # today's rate from the stock board
    r = await b.answer_payment("udhaar")
    assert "Ramesh" in r.say and "overdue" in r.say  # warns: Ramesh already owes
    assert r.ui[0]["type"] == "bill" and r.ui[0]["bill"]["total"] == 101420


async def test_ambiguous_party_asks(demo):
    b = Brain(demo, "u_demo0", "Sajal")
    async with db.tx() as conn:
        await db.run(conn, "INSERT INTO parties (id, firm_id, code, name, alias, type) VALUES ('p-x1', %s, 'X1', 'Ramesh Kumar', 'Ramesh', 'buyer')", demo)
    r = await b.balance("Ramesh")
    assert r.say.startswith("Kaun se Ramesh?") and r.ui[0]["type"] == "choose_party"


async def test_summary_and_share(demo):
    b = Brain(demo, "u_demo0", "Sajal")
    r = await b.summary("sales", "aaj")
    assert "4,96,537" in r.say
    r = await b.share("reminder", "Ramesh", period_text="is mahine")
    assert r.ui[0]["type"] == "open_whatsapp" and r.ui[0]["url"].startswith("https://wa.me/919812045218")


async def test_bill_is_a_conversation_new_party_kg_add_and_change_after_save(demo):
    # "Sajal ke naam se 10 kg apples ka bill bana do, UPI full" — Sajal isn't a party yet, no rate said.
    b = Brain(demo, "u_demo0", "Sajal")
    r = await b.make_bill("Sajal", [{"commodity": "apples", "qty": 10, "unit": "kg"}], "sale", "upi")
    assert "Naya customer bana doon?" in r.say and r.ui[0]["question"] == "new_party"
    r = await b.fast("haan")
    assert "Sajal nayi party ban gayi" in r.say and "Apples ka rate kya hai?" in r.say
    r = await b.update_bill(rate=120, unit="kg")  # "120 rupaye kilo"
    assert "10 kilo Apples ₹120 kilo ke rate pe" in r.say and "Save karun?" in r.say and "UPI" in r.say
    r = await b.update_bill(add_items=[{"commodity": "kela", "qty": 5, "unit": "kg", "rate": 40, "rate_unit": "kg"}])
    assert r.say.startswith("Badal diya.") and "5 kilo Kela ₹40 kilo ke rate pe" in r.say
    r = await b.fast("हाँ")
    assert "save ho gaya" in r.say
    no = r.ui[-1]["ref"]
    r = await b.update_bill(commodity="apples", rate=130)  # after saving; small lot -> per kilo
    assert f"{no} update ho gaya" in r.say
    async with db.read() as conn:
        items = await db.all(conn, "SELECT i.commodity, i.qty, i.rate FROM bill_items i JOIN bills b ON b.id = i.bill_id WHERE b.firm_id = %s AND b.no = %s ORDER BY i.pos", demo, no)
        bill = await db.one(conn, "SELECT status, mode, source FROM bills WHERE firm_id = %s AND no = %s", demo, no)
    assert [(i["commodity"], float(i["qty"]), float(i["rate"])) for i in items] == [("Apples", 0.1, 13000.0), ("Kela", 0.05, 4000.0)]
    assert bill == {"status": "saved", "mode": "upi", "source": "voice"}


async def test_bare_payment_answer_and_remove_item(demo):
    b = Brain(demo, "u_demo0", "Sajal")
    r = await b.make_bill("Ramesh", [{"commodity": "gehun", "qty": 10}, {"commodity": "chana", "qty": 5, "rate": 5400}], "sale", None)
    assert "Payment cash, UPI ya udhaar?" in r.say
    r = await b.fast("UPI")  # no LLM
    assert "Save karun?" in r.say
    r = await b.update_bill(remove="chana")
    assert "chana" not in r.say.lower() and "gehun" in r.say
    r = await b.fast("nahi")
    assert r.ui[0]["type"] == "bill_cancelled"


async def test_rate_units_grain_per_quintal_fruit_per_kilo(demo):
    b = Brain(demo, "u_demo0", "Sajal")
    r = await b.make_bill("Ramesh", [{"commodity": "gehun", "qty": 2, "unit": "ton", "rate": 2450}], "sale", "cash")
    assert "20 quintal gehun ₹2,450 ke rate pe" in r.say  # not ₹245 a quintal
    await b.fast("nahi")
    r = await b.make_bill("Ramesh", [{"commodity": "gehun", "qty": 50, "unit": "kg", "rate": 2450}], "sale", "cash")
    assert "50 kilo gehun" in r.say and "kul ₹1," in r.say  # ~₹1,260, not ₹1,22,500
    r = await b.update_bill(rate=2500)  # bare rate on a small grain lot: still per quintal
    assert "₹25 kilo ke rate pe" in r.say
    r = await b.update_bill(rate=26)  # "26 rupaye kilo" without the word kilo
    assert "₹26 kilo ke rate pe" in r.say


async def test_half_kilos_survive_an_edit(demo):
    b = Brain(demo, "u_demo0", "Sajal")
    r = await b.make_bill("Ramesh", [{"commodity": "seb", "qty": 1.25, "unit": "kg", "rate": 100, "rate_unit": "kg"}], "sale", "cash")
    no = b.pending["no"]
    async with db.read() as conn:
        before = await db.one(conn, "SELECT total, qty FROM bills WHERE firm_id = %s AND no = %s", demo, no)
    await b.update_bill(payment="upi")  # any edit re-prices from the stored quantity
    async with db.read() as conn:
        after = await db.one(conn, "SELECT total, qty FROM bills WHERE firm_id = %s AND no = %s", demo, no)
    assert before == after and float(after["qty"]) == 0.0125


async def test_new_bill_drops_the_unanswered_draft_and_seb_is_apples(demo):
    b = Brain(demo, "u_demo0", "Sajal")
    await b.make_bill("Ramesh", [{"commodity": "seb", "qty": 10, "unit": "kg", "rate": 120, "rate_unit": "kg"}], "sale", "cash")
    old = b.pending["no"]
    r = await b.update_bill(commodity="apples", rate=130)  # made as "seb", changed as "apples"
    assert "10 kilo Seb ₹130 kilo ke rate pe" in r.say
    r = await b.make_bill("Ramesh", [{"commodity": "chana", "qty": 5, "rate": 5400}], "sale", "cash")
    assert r.say.startswith(f"Pichla draft {old} hata diya.")
    async with db.read() as conn:
        assert await db.val(conn, "SELECT status FROM bills WHERE firm_id = %s AND no = %s", demo, old) == "cancelled"


async def test_restated_item_completes_instead_of_duplicating(demo):
    # The LLM may answer "120 rupaye kilo" with add_items=[the whole item again].
    b = Brain(demo, "u_demo0", "Sajal")
    await b.make_bill("Ramesh", [{"commodity": "seb", "qty": 10, "unit": "kg"}], "sale", "upi")
    r = await b.update_bill(add_items=[{"commodity": "seb", "qty": 10, "unit": "kg", "rate": 120, "rate_unit": "kg"}])
    assert "Save karun?" in r.say and r.say.count("Seb") == 1


async def test_what_the_live_call_found(demo):
    b = Brain(demo, "u_demo0", "Sajal")
    # "हाँ बना दो" (two yes-words) answers "naya customer bana doon?" without the LLM
    await b.make_bill("Sajal", [{"commodity": "seb", "qty": 10, "unit": "kg", "rate": 120, "rate_unit": "kg"}], "sale", "upi")
    r = await b.fast("हाँ बना दो")
    assert "nayi party ban gayi" in r.say and "Save karun?" in r.say
    # "सेब का रेट 130" when the commodity didn't come through: the item the rate fits (seb ₹120/kg, not kela ₹40/kg)
    await b.update_bill(add_items=[{"commodity": "kela", "qty": 5, "unit": "kg", "rate": 40, "rate_unit": "kg"}])
    r = await b.update_bill(rate=130)
    assert "Seb ₹130 kilo" in r.say and "Kela ₹40 kilo" in r.say
    # a number said digit by digit in Hindi words
    b.heard("नया ग्राहक बनाओ मोहन लाल, नंबर नौ आठ सात छह पांच शून्य एक दो तीन चार")
    r = await b.add_party("Mohan Lal")
    async with db.read() as conn:
        assert await db.val(conn, "SELECT phone FROM parties WHERE firm_id = %s AND name = 'Mohan Lal'", demo) == "9876501234"
    # speech-to-text near miss: "chala" is chana
    r = await b.make_bill("Raju", [{"commodity": "chala", "qty": 15, "rate": 5200}], "purchase", "cash")
    assert "chana" in r.say.lower() and "chala" not in r.say.lower()


async def test_misheard_turns_recover(demo):
    from mandikhata.agent.brain import spoken_phone

    # "सात" heard as "साठ" while dictating a number
    assert spoken_phone("नंबर नौ आठ साठ छह पांच शून्य एक दो तीन चार") == "9876501234"
    # "चना लिया" heard as "चला दिया": the item came without a crop; Munim asks with what it knows, and the answer fills it
    b = Brain(demo, "u_demo0", "Sajal")
    r = await b.make_bill("Raju", [{"commodity": "", "qty": 15, "rate": 5200}], "purchase", "cash")
    assert r.say == "Raju Yadav se 15 quintal kaunsa maal?"
    r = await b.update_bill(commodity="chana")
    assert "15 quintal chana ₹5,200 ke rate pe" in r.say and "Save karun?" in r.say
    # started with no items at all, then just the crop
    await b.fast("nahi")
    await b.make_bill("Raju", [], "purchase", "cash")
    r = await b.update_bill(commodity="chana", qty=10)
    assert "chana" in r.say.lower()


async def test_second_live_call_findings(demo):
    from mandikhata.agent.munim import speakable

    b = Brain(demo, "u_demo0", "Sajal")
    # the LLM turned "नौ आठ साठ…" into 11 digits itself: the words as heard win
    b.heard("नया ग्राहक बनाओ मोहन लाल, नंबर नौ आठ साठ छह पांच शून्य एक दो तीन चार")
    r = await b.add_party("Mohan Lal", "98606501234")
    assert r.say == "Mohan Lal party ban gayi."
    # a number nobody can read still creates the party, and the next spoken number is saved for it
    b.heard("naya customer Gopal, number nau aath")
    r = await b.add_party("Gopal", "98")
    assert "Gopal party ban gayi, lekin number saaf nahi suna" in r.say
    r = await b.fast("नौ आठ सात छह पांच शून्य एक दो तीन पांच")
    assert "Gopal ka number save ho gaya" in r.say
    async with db.read() as conn:
        phones = {r["name"]: r["phone"] for r in await db.all(conn, "SELECT name, phone FROM parties WHERE firm_id = %s AND name IN ('Mohan Lal', 'Gopal')", demo)}
    assert phones == {"Mohan Lal": "9876501234", "Gopal": "9876501235"}
    # "राजू से … चला दिया": "se" + a kisan means a purchase even though the verb came through as "diya"
    b.heard("राजू से पंद्रह quintal चला दिया, बावन सौ के rate पर cash में")
    r = await b.make_bill("Raju", [{"commodity": "chala", "qty": 15, "rate": 5200}], "sale", "cash")
    assert r.say.startswith("PB-")
    # the voice gets crop names in Hindi script; the chat keeps Hinglish
    assert speakable("10 kilo Seb ₹120 kilo ke rate pe, 15 quintal chana") == "10 kilo सेब ₹120 kilo ke rate pe, 15 quintal चना"


async def test_third_live_call_findings(demo):
    b = Brain(demo, "u_demo0", "Sajal")
    # the LLM sent "naya grahak Mohan Lal, number …" to give_phone: an unknown name becomes a new party
    b.heard("नया ग्राहक बनाओ मोहन लाल. Number नौ आठ साठ. छह पांच शून्य एक दो तीन चार.")
    r = await b.give_phone("98606501234", None, "Mohan Lal")
    assert r.say == "Mohan Lal party ban gayi."
    # a garbled "हाँ" ("खान") never saves or cancels a draft: Munim asks again
    await b.make_bill("Ramesh", [{"commodity": "chana", "qty": 5, "rate": 5400}], "sale", "cash")
    no = b.pending["no"]
    b.heard("खान,")
    assert b.unclear(False).say == f"{no} save karun? Haan ya nahi boliye."
    assert b.unclear(True).say == f"{no} save karun? Haan ya nahi boliye."
    b.heard("haan bhai kar do")
    assert b.unclear(True) is None
    b.heard("नहीं, रहने दो")
    assert b.unclear(False) is None
