# MandiKhata backend (`server/`)

The backend for the MandiKhata web app (`web/`): bills, khata, ledgers, reports,
email OTP login, background emails/reminders, and **Munim**, the Hinglish voice agent.

## Services

One Python codebase, four processes, Postgres + Redis:

| Service | Command | What it does |
|---|---|---|
| `api` | `python -m mandikhata.api` | FastAPI HTTP API (port 8000, 8010 on the host) |
| `worker` | `python -m mandikhata.worker` | Runs queued jobs: emails, reports, due reminders, stock alerts, reminders |
| `scheduler` | `python -m mandikhata.scheduler` | Every 15 s enqueues due recurring jobs and reminders (no work itself) |
| `agent` | `python -m mandikhata.agent start` | LiveKit voice agent "Munim" (Sarvam STT/TTS with LiveKit Inference fallback + LLM tools) |
| `migrate` | `python -m mandikhata.migrate` | One-shot: applies `migrations/*.sql` |

```
mandikhata/
  core/       config, db pool + migrations, redis, cache, events, dates, money, errors
  domain/     pure maths (port of web/src/lib/calc.ts, reports.ts) + name matching
  services/   business rules — shared by api, worker and agent
  api/        FastAPI app + routes
  worker/     arq job queue + jobs
  scheduler/  recurring-job loop
  agent/      brain.py (decisions, testable) · munim.py (LiveKit tools) · pages.py
```

## Run it

```powershell
cd server
copy .env.example .env          # then fill in keys (see below)
docker compose up -d --build    # postgres, redis, migrate, api, worker, scheduler
docker compose run --rm api python -m mandikhata.seed   # demo firm from seed/demo.json (--reset reloads it)
docker compose --profile voice up -d --build            # + the voice agent
```

API docs: http://127.0.0.1:8010/docs · health: `/health` · readiness (db, redis, scheduler): `/ready`

Running Python on the host instead (Postgres/Redis still in Docker):

```powershell
docker compose up -d postgres redis
uv sync --extra agent --extra livekit --group dev
uv run python -m mandikhata.seed          # migrates + loads the demo firm
uv run python -m mandikhata.api           # http://127.0.0.1:8000  (PORT=8010 to match Docker)
uv run python -m mandikhata.worker
uv run python -m mandikhata.scheduler
uv run python -m mandikhata.agent dev     # voice
uv run pytest -q                          # 35 tests; tests/test_conversation.py uses the real LLM
```

Demo login: `owner@example.com` or mobile `9812000045`. With `DEV_EXPOSE_OTP=true` the code is
returned in the API response (`devCode`) and logged. Set `DEMO_TODAY=2026-11-21` so the demo data is "today".

### Keys (`server/.env`)

| Key | For | Notes |
|---|---|---|
| `JWT_SECRET` | auth | 48+ random chars; production refuses a weak one |
| `RESEND_API_KEY`, `EMAIL_FROM` | OTP + report emails | Empty = emails only logged. Free tier: 100/day, 3,000/month. **Verify a domain in Resend** to email anyone; `onboarding@resend.dev` only delivers to your own Resend account |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | voice rooms + LLM | Also used for **LiveKit Inference** (the LLM) when `LLM_PROVIDER=livekit` |
| `SARVAM_API_KEY` | speech-to-text (Saaras) and text-to-speech (Bulbul) | Hindi / Hinglish |
| `LLM_PROVIDER`, `LLM_MODEL` | the routing LLM | `livekit` (default when no OpenAI key), `openai`, `anthropic` |

## Decisions

**Business**
- **Udhaar needs the party's mobile number.** Credit without a reachable number can't be
  reminded or sent a statement. The API answers `422 party_phone_required` (with the party in
  `error.data`); the voice agent says so, opens a number form in the AI work panel, and continues
  the bill once the number is typed or spoken. Cash and UPI bills don't need it.
- **Sign-up needs both mobile number and email.** Login is passwordless: a 6-digit code goes to
  the email (Resend — free). You can identify yourself by email *or* mobile; the code always goes
  to the account's email. Terms acceptance is stored (DPDP consent).
- **WhatsApp = normal WhatsApp.** The server builds the message and a `wa.me` link; the person
  taps Send. Anything automatic (daily/weekly/monthly reports, due digests, low stock, reminders)
  goes by **email** plus an in-app notification with a one-tap "Send WhatsApp reminder" link.
- **Ledgers are computed, not stored twice.** Party khata, cash/UPI/udhaar books and reports
  are derived from bills + payments (one source of truth). Bills store their totals, so a firm's
  books are two indexed queries, cached per firm.
- **Bill numbers** (MB-1043, PB-315) come from a per-firm counter, are never reused; cancelled
  bills keep their number. Saving moves stock, cancelling moves it back, edits keep a history.
- **Cash/UPI opening** is stored once (at sign-up) and any day's opening is derived from it, so
  date-range books always have a correct opening balance.

**Technical**
- **Python 3.12 + FastAPI + psycopg 3 (async pool), plain SQL**, SQL-file migrations with an
  advisory lock (safe with several replicas). No ORM: fewer layers, predictable queries.
- **Money is `NUMERIC(14,2)` rupees**, rounded exactly like JavaScript's `Math.round`, so the
  server and the web app agree to the rupee (tests pin the demo numbers: ₹4,96,537 sales today,
  ₹11,41,917 receivable, ₹3,06,698 cash closing…).
- **Multi-tenant by `firm_id`** on every table; every query filters on it.
- **Caching:** firm-scoped Redis cache with a version key — any write bumps the version, so all
  of that firm's cached reads go stale at once (O(1), never stale after a write). Responses carry
  an `ETag`; clients get `304 Not Modified` when nothing changed.
- **Live updates:** writes publish to Redis `ev:{firm}`; `GET /events` streams them to browsers
  (Server-Sent Events) and the voice agent uses them to refresh its party index.
- **Idempotency:** `Idempotency-Key` on `POST /bills` and `POST /payments`; voice uses one per turn.
- **Jobs:** arq on Redis. The scheduler claims due rows with `FOR UPDATE SKIP LOCKED` and enqueues
  with deterministic job ids, so jobs never double-fire. Email to Resend: network/5xx errors retry,
  4xx (bad key, unverified domain) does not — the owner gets an in-app alert instead. A daily cap
  keeps non-OTP mail under the free tier.
- **Auth tokens:** 15-minute access JWT + rotating refresh token in an httpOnly cookie (mobile
  apps send `X-Client: mobile` and get it in the body). Only hashes of OTPs and refresh tokens are stored.

## Munim (voice agent)

- **The LLM only routes; the server speaks.** One tool per turn (`tool_choice=required`), and the
  tool speaks a sentence built from real numbers (`reply_required=False`) — no second LLM call,
  and the LLM never says an amount.
- **Fast path, no LLM:** "haan"/"nahi" to a pending question, a spoken mobile number when one is
  being asked for, and navigation ("show me the ledger page", "Ramesh ka khata kholo").
- **Tools call services in-process** (no HTTP hop). Party/commodity names come from a cached index.
- Measured with LiveKit Inference `gpt-5.4-mini`: median **~1.0 s** per LLM turn (tests/test_conversation.py).
- **A bill is a conversation.** `make_bill` starts it with whatever was said; Munim asks only
  for what is missing (party → quantity → rate → payment). An unknown party gets "naya customer
  bana doon?" and "haan" creates it. `update_bill` adds / removes items and changes rate, qty,
  party or payment while the bill is being made, on the draft, and after it is saved (edit history).
  Quantities can be said in kg, quintal or ton (stored in quintal; small lots are read back in kilo).
- **Two-way voice test:** `uv run python voice_call_check.py` joins a LiveKit room as a robot trader,
  speaks 11 Hindi turns (new customer, kg bill, add item, approve, change after approval, balance,
  new party, sales, purchase), checks each reply, transcribes Munim's audio back (clean audio) and
  checks the database. Reset the demo first; the agent service must be running.

### Voice choice (`mandikhata/agent/voice.py`)

22 Sarvam voices were scored on Munim's own sentences (bills, payments, day summary, stock),
by synthesising each line and transcribing it back with saaras:v4. Every amount had to come
back exactly (₹1,01,420 → "ek lakh ek hazaar chaar sau bees"), along with party names, Hinglish
words and dates.

| | Choice | Why |
|---|---|---|
| TTS | `bulbul:v4-flash` · `shubh_enhi_banking` · pace 1.0 | male (Munim speaks "raha hoon"), Hindi-English code-mix, 100% amounts, 16/16 Hinglish keywords, ~0.48 s to first audio |
| STT | `saaras:v4` · `codemix` | Hindi in Devanagari, English words in Latin, amounts as digits; biased toward the firm's party and crop names (keyterms) |
| Fallback | Deepgram `nova-3` (hi) + Cartesia `sonic-3.5` Hinglish voice `228fca29…` (male), via LiveKit Inference | used automatically when Sarvam errors (outage or no credits); 9/9 amounts, native Hindi words |

Runners-up: `simran_enhi_customer` (female, Hinglish), `bulbul:v3` `shubh`. Set `VOICE_STACK=livekit` to skip Sarvam entirely.
While Sarvam has no credits use `VOICE_STACK=livekit`: with `auto` every call first waits ~10 s for Sarvam to fail.
`LOG_TRANSCRIPTS=1` logs what Munim heard (debugging only — transcripts contain party names and amounts).

### Browser ↔ agent protocol

`POST /agent/token` → `{token, url, room, uiTopic: "munim.ui", rpcMethod: "munim.action"}`.
The token's room dispatches the `munim` agent with the firm and user in signed metadata.

Agent → browser, text stream on topic `munim.ui` (JSON). The web app's
`useAgentStore.getState().applyAgentEvent(event)` already handles these:

| `type` | Fields | Web app does |
|---|---|---|
| `navigate` | `href`, `label` | router.push(href) |
| `request_phone` | `party{id,name}`, `reason`, `title`, `message`, `pendingBill` | shows the mobile-number form in the AI work panel |
| `phone_error` | `message` | shows the error under the form |
| `phone_saved` / `dismiss_phone` | `party` | closes the form |
| `bill` | `bill`, `awaiting` | shows the draft / saved bill |
| `open_whatsapp` | `url`, `text` | opens WhatsApp |
| `panel` | `tab` | switches the AI panel tab |
| `ask`, `choose_party`, `saved`, `bill_cancelled`, `outstanding`, `toast` | … | prompts / refresh |

Browser → agent, RPC `munim.action` with JSON `{action, …}`:
`submit_phone {phone, partyId}` · `confirm` · `cancel` · `dismiss_phone` · `say {text}` (typed command).

## API overview

All routes need `Authorization: Bearer <accessToken>` except `/auth/*`. Date ranges everywhere:
`?range=today|yesterday|7d|30d|month|lastMonth|fy|all` or `?from=YYYY-MM-DD&to=YYYY-MM-DD`.

| Area | Routes |
|---|---|
| Auth | `POST /auth/signup/start` `/signup/verify` `/login/start` `/login/verify` `/refresh` `/logout` |
| Account | `GET /me` · `PATCH /firm` · `GET/PATCH /settings` · `GET/POST /users` · `GET /dashboard` |
| Parties | `GET/POST /parties` · `GET/PATCH/DELETE /parties/{id}` · `PUT /parties/{id}/phone` · `GET /outstanding` |
| Bills | `GET/POST /bills` · `GET/PATCH /bills/{no}` · `POST /bills/{no}/confirm` `/cancel` · `GET /bills/next-no` |
| Money | `GET/POST /payments` |
| Books & reports | `GET /ledgers/{cash\|upi\|udhaar}` · `GET /reports/{sales\|purchase}` |
| Operations | `GET /stock` · `PUT /stock/rates` · `GET/POST/PATCH /trips` · `GET /activity` · `GET /notifications` · `POST /notifications/read` · `GET/POST/DELETE /reminders` |
| Share | `GET /share/whatsapp/bill/{no}` `/statement/{partyId}` `/report/{kind}` · `POST /share/email` |
| Live | `GET /events` (SSE) · `POST /agent/token` |

## Production checklist

- `ENV=prod`, strong `JWT_SECRET`, `DEV_EXPOSE_OTP=false`, `COOKIE_SECURE=true`, `AUTO_MIGRATE=false`.
- Verified sending domain in Resend; `EMAIL_FROM` on that domain.
- Managed Postgres in an India region with point-in-time recovery; Redis with persistence (AOF).
- Run `api` with several replicas behind HTTPS; one `scheduler` is enough (two are safe);
  scale `worker` by queue length; run the `agent` near LiveKit's India region.
- Not built yet: connecting the web app to this API (it still runs on mock data — `NEXT_PUBLIC_USE_MOCK`),
  the web app joining the LiveKit room (`livekit-client`), server-side PDF files for email attachments
  (emails link to the PDF preview instead), and the WhatsApp Business API (later, for automatic sends).
