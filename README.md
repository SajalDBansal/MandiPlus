# MandiKhata

Voice-first accounting for mandi traders: bills, party khata, ledgers, stock, transport and
reports, with **Munim**, a voice agent that understands Hindi and Hinglish.

```
web/     Next.js app (the screens)                         → web/README.md
server/  FastAPI API · worker · scheduler · Munim voice agent · Postgres · Redis  → server/README.md
```

## Run it

```bash
cd server
cp .env.example .env                 # fill in LiveKit / Sarvam / Resend keys
docker compose --profile voice up -d --build
docker compose run --rm api python -m mandikhata.seed --reset   # demo firm

cd ../web
npm install
npm run dev                          # http://localhost:3000
```

Log in with `9812000045` (or `owner@example.com`); in development the login code is shown on screen.
