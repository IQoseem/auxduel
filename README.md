# AuxDuel

- **Name:** AuxDuel
- **Tagline:** The crowd picks the next song — only the winning side pays
- **Track:** Show Me the Use Case: Fiber Network Product Hackathon
- **Pitch:** Two songs. Pick one. Back it with a tap. The crowd's favourite plays next, and if your song loses, your money comes straight back.

**Try it:** https://auxduel.onrender.com · **Video:** https://youtu.be/_AsYeDwAeqQ · **Repo:** https://github.com/IQoseem/auxduel · **For judges:** [JUDGES.md](JUDGES.md)

At most parties one person holds the aux and everyone else complains about it. AuxDuel lets the room decide instead. The DJ puts up two songs, people back the one they want from their phones, and after 30 seconds the side with more behind it wins and that song plays. If you backed the losing song, you get your money back straight away. Only the winning side pays, and that money goes to the DJ.

Every vote is a Fiber hold invoice. The money is locked while the round runs, then settled or cancelled when the timer hits zero, and a cancelled vote is refunded in full with no fee.

> **Sandbox or live:** the hosted demo runs a simulated Fiber node, labelled **Sandbox — simulated Fiber node (fnn v0.10.1 schema)** on every screen. The hashes and invoice states are real, but there's no real node behind it and no real CKB moves. Set `FIBER_RPC_URL` to point the same app at a real fnn v0.10.1 node on the CKB Pudge testnet ([Live mode](#live-mode-ckb-pudge-testnet)). Full breakdown: [What is live and what is simulated](#what-is-live-and-what-is-simulated).

## The problem

It's 11 PM at a house party in Lagos. Someone takes the aux, plays a song nobody asked for, and the arguing starts. Bars, lounges, campus events and owambe parties all have the same fight: whoever holds the phone or the DJ booth picks for everyone. Paid song-request and jukebox apps don't solve it, because you still pay when the room hates your pick or the DJ skips it.

AuxDuel gives the room a quick, fair way to choose, and nobody pays for a song that didn't win.

## How it works

Screenshots from the production build in Sandbox mode, using the two built-in original tracks.

| Host / DJ screen (laptop or TV) | Guest screens (phone) |
|---|---|
| ![Host screen during a round: QR, countdown, tug-of-war bar, live hold invoices](docs/screenshots/host-round.jpg) | <img src="docs/screenshots/guest-locked.jpg" alt="Guest backed Song A: 20 CKB locked" width="260"> |
| ![Host screen at t = 0: winners paid, losers returned, winner playing](docs/screenshots/host-result.jpg) | <img src="docs/screenshots/guest-settled.jpg" alt="Winner: Paid — your song is playing!" width="260"> <img src="docs/screenshots/guest-returned.jpg" alt="Loser: Returned — 100% back to you, instantly" width="260"> |
| ![Fiber Protocol Inspector: batch at t = 0, settle and cancel calls, get_payment read-back](docs/screenshots/inspector.jpg) | <img src="docs/screenshots/verify.jpg" alt="Receipt verifier: sha256(preimage) = payment_hash" width="260"> |

1. **Host creates a room.** The big screen is a battle stage: Song A and Song B side by side, a big countdown, and a **JOIN THE DUEL** footer with the room code, a join QR and a copyable link.
2. **Host queues two songs** (built-in suggestions, any embeddable YouTube link, or the two built-in original tracks) and starts a round of 10–120 s (30 s by default). A sound check before the first round confirms the built-in tracks load and play.
3. **Guests join** by QR or link. No app and no wallet: each guest gets a **500 CKB venue voucher**. They tap **Back · 10 CKB** (1–50 CKB, set by the host).
4. **Each tap is a Fiber hold invoice.** The host node creates an invoice with only a `payment_hash` (the server keeps the preimage secret), the guest's payer node pays it, and it stops at `Received`: locked, but nobody has the money yet.
5. **A live tug-of-war bar** shows each side's share under the round's rule, with CKB backed and backer counts, plus a live vote feed (name, side, shortened `payment_hash`, Locked / Paid / Returned).
6. **At t = 0 the larger side wins** (by CKB backed, or by number of backers if the host chose that; the rule is fixed when the round starts). The server settles every winning hold (`settle_invoice`, which reveals the preimage) and cancels every losing hold (`cancel_invoice`, 100% back, no fee), all in parallel, and shows "N paid · M returned in X ms".
7. **The winning song plays** (YouTube, or the built-in fallback track if the embed is blocked). "Now playing" appears only once the browser is really playing, with a Retry button if it can't. Each guest sees **"Paid — your song is playing!"** or **"Returned — 100% back to you, instantly"**, with the amount up front and the hashes under a **Payment proof** toggle, plus a receipt they can download and verify.

**Tie rule (shown in the UI):** if both sides have the same total, including 0–0, every hold from that round is cancelled, so nobody pays for a tie. The default is an instant 20 s rematch with the same two songs. If the rematch ties too, the host picks the song, shown on screen as "Tie broken by the DJ". In room settings the host can switch to "host picks on the first tie". The host's pick only chooses the song: no money moves on a tie.

**Money rules:** one vote per guest per round. Switching sides before t = 0 cancels the old hold and creates a new one, but only after checking the new stake is affordable, and only if the cancel really succeeded (otherwise the old vote stays and the guest sees an error), so a guest never loses a vote or holds two. Losing or tying refunds the voucher, winning spends it. Host earnings = the sum of settled winning holds, shown on the host screen. Resolution is idempotent and locked: the server timer, the host's "End round now" and late client calls can't settle or cancel anything twice. Closing a room waits for a resolution in progress, then returns every held vote; a tie in a closing room never opens a rematch.

**Privacy and limits:** a preimage is only ever shown after `settle_invoice` succeeds; a failed settle is logged with the preimage hidden. The public log on `/` and `/verify` never names a room. At most 300 rooms are active at once; idle rooms are swept every 10 minutes, together with their RPC log, payment-hash index and live listeners.

## Why only Fiber can do this

- **Micro-holds.** Every vote is a hold invoice. The host calls `new_invoice` with a `payment_hash` but never gives the node the preimage, so the node can't settle on its own. The guest's payment arrives and stops at `Received`.
- **Losing votes are cancelled for free.** `cancel_invoice` fails the held payment back to the guest. Nothing moves and no fee is charged.
- **Winning votes settle.** `settle_invoice` with the preimage moves the held payment to the host and reveals the preimage. That preimage is the winner's verifiable receipt: anyone can check `sha256(preimage) = payment_hash`.
- **A room is many tiny holds every 30 seconds.** On a base-layer chain, every lock and every refund would be its own transaction, with fees and confirmation waits. That costs more than the vote and takes longer than the round. Card pre-authorisations take days to release and charge merchant fees. Mobile money and bank transfers have minimum fees and no "hold, then release for free" step. A payment-channel network with hold invoices is what makes "back a song for a few cents, and get it back instantly if you lose" practical.

Claims kept honest: "near-zero fees" and "under a second on the node". Our measured numbers so far come from the **sandbox only** ([trace](docs/e2e-run-trace.md)). They show the app's own overhead, not Fiber network latency. Live testnet numbers are **not measured yet**.

## How AuxDuel uses Fiber (fnn v0.10.1 JSON-RPC)

| Method | When AuxDuel calls it | What it sends / reads | Code |
|---|---|---|---|
| `node_info` | Mode detection; room creation | Checks the host and payer nodes answer | `src/lib/fiber/index.ts`, `src/lib/rounds/engine.ts` |
| `new_invoice` | Every vote (hold invoice) | `amount`, `currency: "Fibt"`, `description`, `expiry: "0x258"` (600 s), `payment_hash = sha256(preimage)`, **`hash_algorithm: "sha256"`**, no preimage | `FiberClient.newHoldInvoice` |
| `send_payment` | Every vote: the guest's payer node pays the hold invoice | `{ invoice: invoice_address }` → payment `Inflight` while held | `engine.holdVote` |
| `get_invoice` | Wait for `Received` after paying; live mode: confirm `Paid` after settle; `/verify` reads the status back | `{ payment_hash }` | `engine.ts`, `src/app/api/verify/route.ts` |
| `settle_invoice` | t = 0, every winning hold, in parallel | `{ payment_hash, payment_preimage }` | `engine.settleVote` |
| `cancel_invoice` | t = 0 losers; ties; side switches; failed payments; closed rooms | `{ payment_hash }` → `Cancelled` | `engine.cancelVote` |
| `get_payment` | After t = 0, on each guest's payer node | `Success` for settled votes, `Failed` for cancelled holds (nothing left the guest's channel) | `engine.confirmFromNodes` |
| `list_channels` | After each batch, on the host | Shows no HTLC from the round is still held | `engine.confirmFromNodes` |

Example hold invoice request, exactly as the client sends it (from the contract test):

```json
{ "jsonrpc": "2.0", "id": 3, "method": "new_invoice", "params": [{
  "amount": "0x3b9aca00", "currency": "Fibt", "description": "AuxDuel room AB12 round 1: back Song A (Last Last)",
  "expiry": "0x258", "payment_hash": "0x<sha256(preimage)>", "hash_algorithm": "sha256" }] }
```

Every call (params, result or error, latency, mode) appears in the **Fiber Protocol Inspector**, a drawer on every screen. Preimages are hidden until `settle_invoice` reveals them, and each settle is followed by a line reading `verified: sha256(preimage) = payment_hash ✓`.

### Checked against the fnn v0.10.1 source: differences from the build guide

The request shapes were checked against `nervosnetwork/fiber` at tag `v0.10.1` (`crates/fiber-lib/src/rpc/` and the RPC README). What we found, and what the code does about it:

- `node_info` returns the node identity as **`pubkey`** (there is no `node_id` field).
- `list_channels` takes `{ pubkey?, include_closed?, only_pending? }`.
- `settle_invoice` returns **`{}`**. It stores the preimage, and the node moves the invoice to `Paid` asynchronously. In live mode the app polls `get_invoice` until `Paid` and only then marks the receipt `Paid`.
- `cancel_invoice`: the RPC README says only `Open` invoices can be cancelled, but the v0.10.1 code also cancels `Expired` invoices and `Received` holds whose preimage the node doesn't have. It refuses `Paid`/`Cancelled` ("invoice can not be canceled, current status: …") and holds with a stored preimage. AuxDuel never gives the node a preimage before t = 0, so losing holds can always be cancelled.
- Without `hash_algorithm`, fnn derives the payment hash with `ckb_hash` (blake2b-256, personalisation `ckb-default-hash`), not SHA-256. AuxDuel always sends `"sha256"`. The sandbox models the default too, and a test shows that settling a `ckb_hash` invoice with a SHA-256 preimage fails with "Hash mismatch".
- Errors come back as JSON-RPC code `-32000` with fnn's own messages ("Invoice not found", "Hash mismatch", "Invoice is still open", …). The sandbox returns the same codes and messages.
- `send_payment` for a hold invoice stays `Inflight` while held. It becomes `Success` after settle and `Failed` after cancel. `Inflight` is a **payment** status: the invoice states are `Open → Received → Paid | Cancelled` (or `Expired`).

## What is live and what is simulated

| Part | Hosted demo (Sandbox mode) | Live mode (`FIBER_RPC_URL` set and nodes answering) |
|---|---|---|
| Fiber node | **Simulated**: an in-process state machine with fnn v0.10.1's method names, params, result shapes and error messages | **Real** fnn v0.10.1 host node on CKB Pudge testnet |
| Preimages, `payment_hash = sha256(preimage)`, settle check | **Real** cryptography (Node `crypto`, 32 random bytes) | Real, checked by the node |
| Invoice states `Open → Received → Paid/Cancelled` | Real state machine, invalid transitions rejected like fnn | Read from the node |
| Guest payments | **Simulated** payer channel per guest, funded with the 500 CKB voucher | **Demo payer fnn node(s) acting for the guests** (`FIBER_PAYER_RPC_URLS`), paying with `send_payment`. Vouchers are app-level credits mapped to those payer nodes |
| Guest wallets | None (voucher, zero install) | None. A guest's own browser node (`@nervosnetwork/fiber-js`) is on the roadmap, not built |
| Channel balances | Simulated, updated on hold, settle and cancel | The nodes' real channels |
| `invoice_address` | Sandbox-format string, **not** a valid signed Fiber invoice | Real encoded invoice |
| Money | **No real CKB moves** | Testnet CKB (no real-world value) |
| "Add demo crowd" | **Simulated guests**, labelled "demo crowd · simulated" everywhere | Same, labelled |
| Music | Real YouTube embeds (checked with oEmbed) + two original fallback loops bundled in `public/audio/` | Same |
| Rooms | In memory, one server process | Same |
| Measured latencies | Measured, see [trace](docs/e2e-run-trace.md) | **Not measured yet** |
| Real-node run | — | **Not done yet.** The live HTTP client is covered by a contract test against a fake fnn endpoint. The real-node test in `tests/live-contract.test.ts` is skipped unless `FIBER_RPC_URL` and `FIBER_PAYER_RPC_URLS` are set |

`FIBER_MODE=auto` (the default) uses live mode only if the host node **and** at least one payer node answer `node_info`. Otherwise it runs the sandbox and says why on `/api/mode`. `FIBER_MODE=live` never falls back: if the node is down, the app shows an error instead of quietly simulating.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    H["Host / DJ screen<br/>/host/[roomId]"]
    G["Guest screen (phone)<br/>/r/[roomId]"]
    V["Receipt verifier<br/>/verify"]
  end
  subgraph "Next.js server (Node runtime)"
    API["API routes<br/>/api/rooms/... /api/verify /api/mode"]
    SSE["SSE stream<br/>/api/rooms/[id]/events"]
    E["Round engine<br/>locks · timer · tie rule · batch at t = 0"]
    C["FiberClient<br/>(one typed client, two transports)"]
    LOG["RPC log<br/>(Fiber Protocol Inspector)"]
  end
  subgraph "Fiber"
    S["Sandbox state machine<br/>fnn v0.10.1 schema + real SHA-256"]
    HN["fnn host node<br/>(CKB Pudge testnet)"]
    PN["fnn demo payer node(s)"]
  end
  H & G -->|HTTP| API
  SSE -->|room state + RPC log| H & G
  V --> API
  API --> E --> C
  C --> LOG
  C -->|sandbox mode| S
  C -->|"live mode: JSON-RPC 2.0"| HN
  C -->|"live mode: send_payment / get_payment"| PN
  PN <-->|channel| HN
```

- `src/lib/fiber/`: `types.ts` (fnn types and the two mode labels), `client.ts` (`FiberClient`), `sandbox.ts`, `live.ts` (HTTP transport, Bearer token, error mapping, URL redaction), `rpcLog.ts`, `index.ts` (mode detection).
- `src/lib/rounds/`: `engine.ts` (rooms, votes, resolution), `tally.ts`, `tiebreak.ts`, `publicState.ts` (what clients may see: preimages only after settle).
- `src/lib/receipts.ts`, `src/lib/verify.ts` (isomorphic: the server and the browser run the same checks).
- `src/components/`: host, guest, verifier, Inspector, tug-of-war, player (YouTube IFrame API + built-in fallback), QR.

## Run locally

```bash
npm install
npm run dev          # http://localhost:3000, sandbox mode
npm test             # Vitest: 50 tests, 2 real-node tests skipped without FIBER_RPC_URL
npm run build && npm start
npm run e2e          # against a running server; writes docs/e2e-run-trace.{json,md}
```

On the landing page, click **Start judge demo**, then **Open Guest Tab 1** and **Open Guest Tab 2**. Each tab joins as its own guest. To join from phones on the same network, open the host page using your computer's network address, or set `NEXT_PUBLIC_APP_URL`, so the QR code points somewhere a phone can reach.

`npm run e2e` options: `BASE_URL` (default `http://localhost:3000`), `E2E_ROUND_SECONDS` (default 30).

### Live mode (CKB Pudge testnet)

You need a host fnn v0.10.1 node, plus at least one "demo payer" fnn node with a funded channel to the host (a channel needs at least 500 CKB of funding; testnet CKB from https://faucet.nervos.org). Both RPC endpoints must be reachable from the server. Copy `.env.example` to `.env.local`:

| Variable | Meaning |
|---|---|
| `FIBER_MODE` | `auto` (default), `live` or `sandbox` |
| `FIBER_RPC_URL` | Host node JSON-RPC, e.g. `http://127.0.0.1:8227` |
| `FIBER_RPC_TOKEN` | Optional Biscuit token for the host node (`Authorization: Bearer …`) |
| `FIBER_PAYER_RPC_URLS` | Comma-separated payer node RPC URLs (they pay on behalf of guests) |
| `FIBER_PAYER_RPC_TOKENS` | Optional, comma-separated, same order |
| `FIBER_CURRENCY` | `Fibt` (testnet, default) or `Fibb` (mainnet) |
| `NEXT_PUBLIC_APP_URL` | Public URL used for the join QR |

Never put node keys or private keys in this repo or in client code: the app only needs RPC URLs and optional tokens, on the server. Then run `npm test` (the real-node tests run when these are set) and `npm run e2e`. A live run writes `docs/e2e-run-trace-testnet.{json,md}`.

### Deployment note

Rooms live in memory in one server process. On serverless hosting (e.g. Vercel), separate instances don't share rooms, so a guest could land on an instance that doesn't know the room. Prefer one long-lived Node server (Render, Fly.io, Railway, a VPS) with `npm run build && npm start`, or add a small shared store before using serverless. Test a full round on the deployed URL.

## Tests

`npm test` covers every item in the build guide's test list:

| File | What it proves |
|---|---|
| `tests/identity.test.ts` | Name, tagline (em dash U+2014), track and pitch match byte-for-byte between `auxduel.config.json`, this README and the UI, and the UI imports them instead of retyping them |
| `tests/hold-invoice.test.ts` | `new_invoice` with `payment_hash` + `hash_algorithm: "sha256"`, `Open` then `Received`, `payment_hash = sha256(preimage)`, `ckb_hash` default mismatch |
| `tests/settle-cancel.test.ts` | Correct preimage → `Paid`, wrong preimage rejected; `Received` → `Cancelled` with balance restored; cancelling `Paid` fails |
| `tests/tiebreak.test.ts` | Tie → rematch with every hold cancelled; second tie → host pick; "host picks on first tie" setting; 0–0 |
| `tests/multi-guest.test.ts` | 6 guests, mixed amounts: exactly the winners settle, losers cancel, host earns the winning total; `Open → Received → Paid/Cancelled` history; payer-side `get_payment` read-back; idempotent concurrent resolution; switching sides; late votes; insufficient balance |
| `tests/verify.test.ts` | Accepts valid winner and loser receipts, rejects a tampered preimage and contradicting payer status |
| `tests/hardening.test.ts` | An unaffordable side switch never touches the old hold; a failed cancel creates no second hold; a failed `settle_invoice` never logs the preimage; the 300-room cap; idle sweep clears the log, hash index and listeners; closing waits for an in-flight resolution and never opens a rematch; the win rule is locked per round; 10–120 s bounds; the verifier rejects settled-but-not-Paid and returned-but-Paid receipts and labels offline cancellations "Structurally consistent — node verification required" |
| `tests/live-contract.test.ts` | The live HTTP client against a fake fnn endpoint: JSON-RPC envelope, positional params, Bearer token, error mapping, URL redaction, mode selection. Real-node hold → settle / cancel, skipped without `FIBER_RPC_URL` |

## End-to-end run trace

[`docs/e2e-run-trace.md`](docs/e2e-run-trace.md) (readable) and [`docs/e2e-run-trace.json`](docs/e2e-run-trace.json) (every step and every RPC call) come from a real run of `npm run e2e` against the production build: 4 guests, votes on both sides, the server timer resolving at t = 0, receipts verified, then a tie with a side switch, a rematch that ties again, and a host pick. **Mode: Sandbox.**

## Target market and go-to-market

- **Problem:** at parties, bars and events, control of the music causes friction, and paid song-request or jukebox systems charge even when the song is skipped or nobody wanted it.
- **Audience:** bars and lounges, clubs, house parties, campus and student events, weddings and owambe parties, mobile and livestream DJs. First city: Lagos.
- **Market size:** we haven't measured this with data we trust yet, so we don't quote numbers. The scope is clear, though. A customer is any venue or DJ that already has a screen, speakers and a crowd with phones: bars, lounges, clubs, campus events, house parties and owambe parties, starting in Lagos. Each one runs a room as a single host, and everyone at their events can vote. The first goal is small and testable: a few DJs and venues in one city using AuxDuel at real events and choosing to come back to it.
- **Product-market fit evidence:** the real-user test in [`docs/user-testing-log.md`](docs/user-testing-log.md). **Not run yet.**
- **Monetisation:** the host keeps the winning side's micro-payments as a music-control fee; venue subscriptions for branded rooms and analytics; sponsored duels where an artist or label puts a track in the duel.
- **Acquisition:** DJs and venue owners first (they host the screen and the QR), guests join by scanning with no install, campus event ambassadors, and short clips on X, TikTok and Instagram of the refund moment.
- **How it differs:** other hackathon ideas use hold invoices for auctions, ballots or RSVP bonds. AuxDuel is a live crowd music duel: many small holds from a whole room, settled or cancelled together by the crowd's vote every 30 seconds.

## Real-user testing log

See [`docs/user-testing-log.md`](docs/user-testing-log.md). **Not run yet.** It will only ever contain real quotes and real numbers.

## Roadmap

1. Real testnet run with our own host and payer nodes, and a committed `docs/e2e-run-trace-testnet.*`.
2. Guests' own browser wallets with `@nervosnetwork/fiber-js`, paying the hold invoice themselves.
3. Stablecoin (UDT) votes, so a "10 CKB" vote doesn't swing with the CKB price.
4. Shared room store, so it scales across server instances.
5. DJ software integrations, playlists and multi-round tournaments.
6. Venue dashboards (rounds, earnings, top songs), then mainnet.

## Team

- **Team:** AuxDuel
- **Members:** IQoseem (@IQoseem16747)
- **Repo:** https://github.com/IQoseem/auxduel

Music: suggested songs are embedded through YouTube's own player and are not bundled here. The two fallback loops in `public/audio/` are original, generated by `scripts/make-fallback-audio.ts`.
