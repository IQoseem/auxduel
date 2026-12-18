# AuxDuel: for judges

- **Name:** AuxDuel
- **Tagline:** The crowd picks the next song — only the winning side pays
- **Track:** Show Me the Use Case: Fiber Network Product Hackathon
- **Pitch:** Two songs. Pick one. Back it with a tap. The crowd's favourite plays next, and if your song loses, your money comes straight back.

**Hosted app:** `<hosted-url>` · **Video:** `<video-url>` · **Repo:** `https://github.com/<your-github-username>/auxduel` (or: code shared privately with judges)

> The hosted app runs the labelled **Sandbox — simulated Fiber node (fnn v0.10.1 schema)**: real SHA-256 preimages and hashes, the real invoice states and fnn's error messages, but no real node and no real CKB. The mode badge is on every screen. See [What is live and what is simulated](#what-is-live-and-what-is-simulated).

## 60-second demo (two browser tabs, no install)

| Time | Do this | What you should see |
|---|---|---|
| 0:00 | Open the hosted link. Read the pitch. | The mode badge (top right) says **Sandbox — simulated**. |
| 0:05 | Click **Start judge demo**, then **Open Guest Tab 1** and **Open Guest Tab 2** (top left of the host screen). | Each new tab joins as its own guest with a **500 CKB venue voucher**. The host shows "2 guests connected". |
| 0:15 | On the host tab: two songs are already picked and the round is set to 30 s. Click **Start round**. | Countdown, two song cards, tug-of-war bar. |
| 0:20 | Guest Tab 1: pick **20 CKB**, tap **Back this song** on Song A. Guest Tab 2: tap **Back this song · 10 CKB** on Song B. | Each guest sees "Locked … waiting for the result" with its `payment_hash`. The host's live vote feed shows both at `Received`. |
| 0:25 | Open **Fiber Inspector** (bottom right). | `new_invoice` (with `hash_algorithm: "sha256"`), `send_payment`, `get_invoice` per vote, with latencies; preimages hidden. |
| 0:35 | Optional: **+ Add demo crowd** on the host. | 5 more votes, labelled "demo crowd · simulated". |
| 0:50 | Timer hits 0 (or click **End round now**). | Winner banner, "N settled · M returned in X ms", the winning song plays. One guest sees **Settled — Your song is playing!**, the other **Returned — 100% refunded instantly!** The Inspector shows `settle_invoice`, `cancel_invoice`, `verified: sha256(preimage) = payment_hash ✓`, the batch line, then `get_payment` (Success / Failed) and `list_channels`. |
| 0:55 | On each guest card, click **Verify this receipt**. | Loser: `Cancelled`, no preimage ever revealed, `cancel_invoice` recorded, payer `get_payment` = Failed. Winner: `Paid`, preimage, `sha256(preimage) = payment_hash ✓`, checked again in your browser. |

**Tie rule in 20 seconds:** start another round and click **End round now** with no votes (0–0 is a tie). Every hold is cancelled and a 20 s rematch starts. End that too: "Tied again!" and the host picks the song, shown as **Tie broken by host**.

## Judging map

| Criterion | Where to see it |
|---|---|
| Functional completeness | The full round loop in the 60-second demo; `npm test` (38 passing); the committed run trace [`docs/e2e-run-trace.md`](docs/e2e-run-trace.md) |
| User flow and experience | Host and guest screens, QR join, judge demo buttons, tie banners, result flip, receipts |
| Relevance to Fiber and CKB | One hold invoice per vote (`new_invoice` + `hash_algorithm: "sha256"`), batch `settle_invoice`/`cancel_invoice` at t = 0, payer-side `get_payment`, the Inspector. All 8 fnn methods are in the [README table](README.md#how-auxduel-uses-fiber-fnn-v0101-json-rpc) |
| Technical soundness | Dual-mode engine with one typed client; real SHA-256; idempotent, locked resolution; request shapes checked against the fnn v0.10.1 source ([differences](README.md#checked-against-the-fnn-v0101-source-differences-from-the-build-guide)); tests |
| User friendliness | Zero install, voucher balance, one tap to vote, portrait phone layout, built-in fallback when YouTube is blocked, "tap to enable sound" |
| Market viability | [README: target market and go-to-market](README.md#target-market-and-go-to-market), [user testing log](docs/user-testing-log.md) |
| Documentation quality | README, this file, trace docs, comments in `src/lib/fiber` and `src/lib/rounds` |
| Practical usefulness | The aux cord fight at every party; real-user quotes in the [testing log](docs/user-testing-log.md) (to be filled with real sessions only) |
| Potential for further development | [Roadmap](README.md#roadmap): own browser wallets (fiber-js), stablecoin votes, venue dashboards, mainnet |

## Measured numbers

From `npm run e2e` against the production build on 18 Dec 2026, **Sandbox mode**, 4 guests, 3 rounds ([full trace](docs/e2e-run-trace.md)). These are the app's own overhead with an in-process node, **not** Fiber network latency.

| Measurement | Sandbox (median, ms) | Live testnet |
|---|---|---|
| Vote locked (`new_invoice` → `send_payment` → `get_invoice` = `Received`) | 0.14 (n = 10, max 0.36) | not measured yet |
| `settle_invoice` | 0.96 (n = 2, max 1.47) | not measured yet |
| `cancel_invoice` | 0.16 (n = 8, max 0.23) | not measured yet |
| Batch at t = 0 (2 settled + 2 cancelled, in parallel) | 2.1 total | not measured yet |
| Round resolved after t = 0 by the server timer (batch finished) | 20 | not measured yet |

## What is live and what is simulated

| | Hosted demo | With `FIBER_RPC_URL` |
|---|---|---|
| Fiber node | Simulated state machine, fnn v0.10.1 schema | Real fnn v0.10.1, CKB Pudge testnet |
| SHA-256 preimage / payment_hash / settle check | Real | Real |
| Guest payments | Simulated payer channel per guest | Server-run demo payer node(s) acting for guests |
| Money | None moves | Testnet CKB |
| Demo crowd | Simulated, labelled | Simulated, labelled |
| Live testnet run | — | **Not done yet**; the real-node tests skip without a node |

Full table: [README](README.md#what-is-live-and-what-is-simulated).

## Links

- Hosted app: `<hosted-url>`
- Video: `<video-url>`
- Repo: `https://github.com/<your-github-username>/auxduel` (or private share with judges)
- Team: `<team-name>`: `<team-members>`
- Launch thread draft (not posted): [LAUNCH_THREAD.md](LAUNCH_THREAD.md)
