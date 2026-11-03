# MandiKhata — web frontend

Voice-first accounting app for mandi traders, built with Next.js (App Router), shadcn/ui, Tailwind v4, motion and zustand. All data, login and the Munim voice agent come from the Python backend in `../server`.

## Run it

```bash
cd web
npm install
npm run dev        # http://localhost:3000
npm run build && npm start   # production
```

Node 20.9+ is required. Start the backend first (`../server`, see its README), then log in with your email or mobile number: the 6-digit code goes to your email (the development server also shows it on screen).

`.env.local`: `NEXT_PUBLIC_API_BASE=http://localhost:8010` (use `localhost`, not `127.0.0.1`, so the login cookie works).

## Pages

| Route | What it is |
|---|---|
| `/` | Home / landing page |
| `/login`, `/signup`, `/forgot-password` | Email OTP login and signup (mobile + email required). Log out from the account menu. |
| `/dashboard` | Voice agent, AI work panel, KPIs, sales chart (4 chart types), parties, today's purchase, transport delivery line |
| `/bills/new` (`?kind=purchase`) | Bill form with live party balance, dues and credit limit |
| `/bills`, `/bills/[no]` | Bills register; open or edit any bill by number (with change history) |
| `/debtors`, `/creditors`, `/parties`, `/parties/new`, `/parties/[id]` | Outstanding, party list, add party, party khata with aging |
| `/ledgers` | Cash, UPI and Udhaar books |
| `/transport`, `/stock`, `/reports` | Trips, stock & mandi rates, reports |
| `/documents/[bill\|statement\|report]/[ref]` | PDF preview, download, print |
| `/share` | WhatsApp send screen (bill, reminder, statement, report) |
| `/activity`, `/notifications`, `/settings` | Activity log, alerts, settings |

There's a floating **Ask Munim** button on every app page. Search with `Ctrl K` or `/`.

## Project layout

```
src/
  app/                 routes ((app) group = signed-in shell, (auth) = login/signup)
  components/
    ui/                shadcn components
    shell/ voice/ dashboard/ bills/ parties/ screens/ documents/ auth/ home/
  stores/              zustand: app-store (server snapshot + write-through), agent-store (Munim), auth-store
  lib/
    calc.ts            ledger, balances, FIFO dues, aging, day stats
    munim.ts           LiveKit connection to the Munim voice agent
    clock.ts           business date (from the server) and ids
    pdf/               @react-pdf documents (loaded only on download)
    share.ts           WhatsApp links / Web Share
    api.ts             backend client (access token in memory, refresh token in an httpOnly cookie)
```

## Data

Nothing is stored in the browser. On load the app fetches `GET /sync` (the firm's parties, bills, payments, trips, stock, activity…), every change is sent to the API in order, and the server's live event stream (`/events`) triggers a re-sync when anyone else in the firm changes something.

## Voice

Tap the mic: the app gets a token from `POST /agent/token`, joins a LiveKit room and the Munim agent (`server/mandikhata/agent`) is dispatched into it. Munim listens and speaks Hindi/Hinglish; its words appear in the chat as it speaks, and its screen updates (bill drafts, the mobile-number form, page navigation, WhatsApp share) arrive on the `munim.ui` topic. Typed commands, Confirm/Cancel and the number form are sent to the agent by RPC. The call hangs up after 3 quiet minutes. Example commands:

- `Ramesh Traders ko 40 quintal gehun 2450 ke rate pe udhaar`
- `haan save karo` / `nahi cancel`
- `MB-1037 ka rate 5650 kar do`
- `Ramesh ka outstanding kitna hai`
- `Ramesh ko bill WhatsApp kar do`
- `aaj ki sale batao`
- `aaj ki sales report ka PDF banao`
- `Gupta ne 50 hazaar UPI se diye`
- `kaunsi truck raste mein hai`
- `debtors kholo`

## WhatsApp

On phones, the browser's share sheet attaches the PDF directly to WhatsApp. On desktop, a wa.me link opens the chat with the message filled in and the PDF is downloaded so you can attach it. Nothing is sent until the user taps Send.
