# AuxDuel end-to-end run trace

> **Mode: Sandbox — simulated Fiber node (fnn v0.10.1 schema)**  
> No FIBER_RPC_URL set, so no fnn node is connected. Generated 2026-12-18T21:17:01.507Z against a local server by `scripts/e2e-round.ts` (`npm run e2e`).  
> Result: **all checks passed**. Room `99JS`, 30 s rounds. Full machine-readable trace with every RPC call: `docs/e2e-run-trace.json`.

These numbers come from the **sandbox** (an in-process state machine with fnn v0.10.1's method names, params, results and error messages, and real SHA-256). They show the app's own overhead, not Fiber network latency. A run against real testnet nodes is written to `docs/e2e-run-trace-testnet.*`.

## Measured latencies (ms)

| What | n | min | median | max |
|---|---|---|---|---|
| Vote locked (new_invoice → send_payment → get_invoice = Received) | 10 | 0.05 | 0.09 | 0.34 |
| `new_invoice` (hold, sha256) | 10 | 0.01 | 0.03 | 0.11 |
| `send_payment` (payer) | 10 | 0.01 | 0.01 | 0.07 |
| `get_invoice` | 14 | 0 | 0.01 | 0.06 |
| `settle_invoice` (winner) | 2 | 0.14 | 0.24 | 0.33 |
| `cancel_invoice` (loser / tie / switch) | 8 | 0.03 | 0.09 | 0.19 |
| `get_payment` (payer read-back after t = 0) | 9 | 0.02 | 0.04 | 0.06 |

- Round 1 batch at t = 0: 2 settled + 2 cancelled in parallel, **0.56 ms** total
- Round 2 batch at t = 0: 0 settled + 3 cancelled in parallel, **0.49 ms** total
- Round 3 batch at t = 0: 0 settled + 2 cancelled in parallel, **0.23 ms** total
- Round 1 was resolved by the server timer 27 ms after t = 0 (batch finished)

## RPC calls made

| Method | Calls |
|---|---|
| `node_info` | 1 |
| `new_invoice` | 10 |
| `send_payment` | 10 |
| `get_invoice` | 14 |
| `settle_invoice` | 2 |
| `cancel_invoice` | 8 |
| `get_payment` | 9 |
| `list_channels` | 3 |

## Round 1

A: Last Last — Burna Boy · B: Water — Tyla · 30 s · totals A 30 CKB vs B 25 CKB · **Song A wins**
· batch: 2 settled, 2 cancelled in 0.56 ms

| Guest | Side | CKB | payment_hash | Invoice transitions | Payer `get_payment` | Outcome | Hold ms | Settle/cancel ms |
|---|---|---|---|---|---|---|---|---|
| NeonLynx | A | 10 | `0x3e42cabebf…` | Open → Received → Paid | Success | settled | 0.34 | 0.42 |
| EchoFox | B | 15 | `0x1f4ea06ccf…` | Open → Received → Cancelled | Failed | returned (lost) | 0.08 | 0.31 |
| BassOwl | A | 20 | `0xad252e99f2…` | Open → Received → Paid | Success | settled | 0.06 | 0.24 |
| LunarKudu | B | 10 | `0x25c2c2f18e…` | Open → Received → Cancelled | Failed | returned (lost) | 0.05 | 0.22 |

## Round 2

A: Essence (ft. Tems) — Wizkid · B: Calm Down — Rema & Selena Gomez · 30 s · totals A 20 CKB vs B 20 CKB · **Tie → instant rematch**
· batch: 0 settled, 3 cancelled in 0.49 ms

| Guest | Side | CKB | payment_hash | Invoice transitions | Payer `get_payment` | Outcome | Hold ms | Settle/cancel ms |
|---|---|---|---|---|---|---|---|---|
| NeonLynx | A | 10 | `0xdbfa73160c…` | Open → Received → Cancelled | Failed | returned (tie) | 0.12 | 0.28 |
| EchoFox | B | 20 | `0x4ed9c89107…` | Open → Received → Cancelled | Failed | returned (tie) | 0.08 | 0.14 |
| LunarKudu | B | 10 | `0xbabc2716be…` | Open → Received → Cancelled | — | returned (changed) | 0.1 | 0.05 |
| LunarKudu | A | 10 | `0xb948838142…` | Open → Received → Cancelled | Failed | returned (tie) | 0.08 | 0.13 |

## Round 3 (rematch of round 2)

A: Essence (ft. Tems) — Wizkid · B: Calm Down — Rema & Selena Gomez · 20 s · totals A 10 CKB vs B 10 CKB · **Song B wins (tie broken by host)**
· batch: 0 settled, 2 cancelled in 0.23 ms

| Guest | Side | CKB | payment_hash | Invoice transitions | Payer `get_payment` | Outcome | Hold ms | Settle/cancel ms |
|---|---|---|---|---|---|---|---|---|
| BassOwl | A | 10 | `0x49e600b4db…` | Open → Received → Cancelled | Failed | returned (tie) | 0.22 | 0.2 |
| EchoFox | B | 10 | `0xb26feacda1…` | Open → Received → Cancelled | Failed | returned (tie) | 0.14 | 0.1 |

## Steps

| t (ms) | Step | HTTP | Status | ms |
|---|---|---|---|---|
| 19 | mode | GET `/api/mode` | 200 | 18.81 |
| 23 | host creates room | POST `/api/rooms` | 201 | 3.55 |
| 26 | NeonLynx joins | POST `/api/rooms/99JS/guests` | 201 | 2.69 |
| 27 | BassOwl joins | POST `/api/rooms/99JS/guests` | 201 | 1.73 |
| 29 | EchoFox joins | POST `/api/rooms/99JS/guests` | 201 | 1.29 |
| 30 | LunarKudu joins | POST `/api/rooms/99JS/guests` | 201 | 1.07 |
| 40 | host starts round 1 | POST `/api/rooms/99JS/rounds` | 201 | 9.82 |
| 44 | NeonLynx backs A with 10 CKB | POST `/api/rooms/99JS/vote` | 200 | 4.06 |
| 45 | EchoFox backs B with 15 CKB | POST `/api/rooms/99JS/vote` | 200 | 5.25 |
| 46 | BassOwl backs A with 20 CKB | POST `/api/rooms/99JS/vote` | 200 | 5.54 |
| 46 | LunarKudu backs B with 10 CKB | POST `/api/rooms/99JS/vote` | 200 | 5.3 |
| 30289 | server timer resolved round 1 at t = 0 | GET `/api/rooms/99JS` | 200 | 0 |
| 30300 | verify NeonLynx's receipt | GET `/api/verify` | 200 | 6.28 |
| 30303 | verify EchoFox's receipt | GET `/api/verify` | 200 | 2.28 |
| 30305 | verify BassOwl's receipt | GET `/api/verify` | 200 | 1.67 |
| 30307 | verify LunarKudu's receipt | GET `/api/verify` | 200 | 2.06 |
| 30309 | host starts round 2 | POST `/api/rooms/99JS/rounds` | 201 | 1.89 |
| 30310 | NeonLynx backs A with 10 CKB | POST `/api/rooms/99JS/vote` | 200 | 1.74 |
| 30312 | EchoFox backs B with 20 CKB | POST `/api/rooms/99JS/vote` | 200 | 1.28 |
| 30314 | LunarKudu backs B with 10 CKB | POST `/api/rooms/99JS/vote` | 200 | 2.06 |
| 30316 | LunarKudu backs A with 10 CKB | POST `/api/rooms/99JS/vote` | 200 | 2.2 |
| 60568 | BassOwl backs A with 10 CKB | POST `/api/rooms/99JS/vote` | 200 | 6.35 |
| 60571 | EchoFox backs B with 10 CKB | POST `/api/rooms/99JS/vote` | 200 | 3.75 |
| 80557 | host picks Song B | POST `/api/rooms/99JS/resolve` | 200 | 5.56 |
| 80568 | fetch inspector log | GET `/api/rooms/99JS/rpc-log` | 200 | 6.73 |
