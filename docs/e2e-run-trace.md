# AuxDuel end-to-end run trace

> **Mode: Sandbox — simulated Fiber node (fnn v0.10.1 schema)**  
> No FIBER_RPC_URL set, so no fnn node is connected. Generated 2026-12-18T15:47:54.271Z against a local server by `scripts/e2e-round.ts` (`npm run e2e`).  
> Result: **all checks passed**. Room `4NAS`, 30 s rounds. Full machine-readable trace with every RPC call: `docs/e2e-run-trace.json`.

These numbers come from the **sandbox** (an in-process state machine with fnn v0.10.1's method names, params, results and error messages, and real SHA-256). They show the app's own overhead, not Fiber network latency. A run against real testnet nodes is written to `docs/e2e-run-trace-testnet.*`.

## Measured latencies (ms)

| What | n | min | median | max |
|---|---|---|---|---|
| Vote locked (new_invoice → send_payment → get_invoice = Received) | 10 | 0.07 | 0.14 | 0.36 |
| `new_invoice` (hold, sha256) | 10 | 0.02 | 0.06 | 0.14 |
| `send_payment` (payer) | 10 | 0.01 | 0.02 | 0.06 |
| `get_invoice` | 10 | 0.01 | 0.01 | 0.05 |
| `settle_invoice` (winner) | 2 | 0.45 | 0.96 | 1.47 |
| `cancel_invoice` (loser / tie / switch) | 8 | 0.01 | 0.16 | 0.23 |
| `get_payment` (payer read-back after t = 0) | 9 | 0.04 | 0.1 | 0.26 |

- Round 1 batch at t = 0: 2 settled + 2 cancelled in parallel, **2.1 ms** total
- Round 2 batch at t = 0: 0 settled + 3 cancelled in parallel, **0.52 ms** total
- Round 3 batch at t = 0: 0 settled + 2 cancelled in parallel, **0.37 ms** total
- Round 1 was resolved by the server timer 20 ms after t = 0 (batch finished)

## RPC calls made

| Method | Calls |
|---|---|
| `node_info` | 1 |
| `new_invoice` | 10 |
| `send_payment` | 10 |
| `get_invoice` | 10 |
| `settle_invoice` | 2 |
| `cancel_invoice` | 8 |
| `get_payment` | 9 |
| `list_channels` | 3 |

## Round 1

A: Last Last — Burna Boy · B: Water — Tyla · 30 s · totals A 30 CKB vs B 25 CKB · **Song A wins**
· batch: 2 settled, 2 cancelled in 2.1 ms

| Guest | Side | CKB | payment_hash | Invoice transitions | Payer `get_payment` | Outcome | Hold ms | Settle/cancel ms |
|---|---|---|---|---|---|---|---|---|
| NeonLynx | A | 10 | `0xab66511068…` | Open → Received → Paid | Success | settled | 0.36 | 1.72 |
| BassOwl | A | 20 | `0xbceaa0755e…` | Open → Received → Paid | Success | settled | 0.1 | 0.78 |
| EchoFox | B | 15 | `0x8912ab6043…` | Open → Received → Cancelled | Failed | returned (lost) | 0.07 | 0.62 |
| LunarKudu | B | 10 | `0x08e35c263b…` | Open → Received → Cancelled | Failed | returned (lost) | 0.1 | 0.49 |

## Round 2

A: Essence (ft. Tems) — Wizkid · B: Calm Down — Rema & Selena Gomez · 30 s · totals A 20 CKB vs B 20 CKB · **Tie → instant rematch**
· batch: 0 settled, 3 cancelled in 0.52 ms

| Guest | Side | CKB | payment_hash | Invoice transitions | Payer `get_payment` | Outcome | Hold ms | Settle/cancel ms |
|---|---|---|---|---|---|---|---|---|
| NeonLynx | A | 10 | `0x9e64d3c965…` | Open → Received → Cancelled | Failed | returned (tie) | 0.18 | 0.39 |
| EchoFox | B | 20 | `0xbd095fad8d…` | Open → Received → Cancelled | Failed | returned (tie) | 0.17 | 0.26 |
| LunarKudu | B | 10 | `0x1c55a2a05e…` | Open → Received → Cancelled | — | returned (changed) | 0.1 | 0.03 |
| LunarKudu | A | 10 | `0x82db8110de…` | Open → Received → Cancelled | Failed | returned (tie) | 0.09 | 0.24 |

## Round 3 (rematch of round 2)

A: Essence (ft. Tems) — Wizkid · B: Calm Down — Rema & Selena Gomez · 20 s · totals A 10 CKB vs B 10 CKB · **Song B wins (tie broken by host)**
· batch: 0 settled, 2 cancelled in 0.37 ms

| Guest | Side | CKB | payment_hash | Invoice transitions | Payer `get_payment` | Outcome | Hold ms | Settle/cancel ms |
|---|---|---|---|---|---|---|---|---|
| BassOwl | A | 10 | `0x0cac729e73…` | Open → Received → Cancelled | Failed | returned (tie) | 0.31 | 0.31 |
| EchoFox | B | 10 | `0xaa54a8bec5…` | Open → Received → Cancelled | Failed | returned (tie) | 0.23 | 0.17 |

## Steps

| t (ms) | Step | HTTP | Status | ms |
|---|---|---|---|---|
| 20 | mode | GET `/api/mode` | 200 | 19.61 |
| 25 | host creates room | POST `/api/rooms` | 201 | 4.44 |
| 28 | NeonLynx joins | POST `/api/rooms/4NAS/guests` | 201 | 3.66 |
| 31 | BassOwl joins | POST `/api/rooms/4NAS/guests` | 201 | 2.31 |
| 33 | EchoFox joins | POST `/api/rooms/4NAS/guests` | 201 | 2.25 |
| 35 | LunarKudu joins | POST `/api/rooms/4NAS/guests` | 201 | 2.03 |
| 46 | host starts round 1 | POST `/api/rooms/4NAS/rounds` | 201 | 10.9 |
| 53 | NeonLynx backs A with 10 CKB | POST `/api/rooms/4NAS/vote` | 200 | 7.19 |
| 55 | BassOwl backs A with 20 CKB | POST `/api/rooms/4NAS/vote` | 200 | 8.68 |
| 58 | EchoFox backs B with 15 CKB | POST `/api/rooms/4NAS/vote` | 200 | 11.54 |
| 58 | LunarKudu backs B with 10 CKB | POST `/api/rooms/4NAS/vote` | 200 | 11.47 |
| 30317 | server timer resolved round 1 at t = 0 | GET `/api/rooms/4NAS` | 200 | 0 |
| 30329 | verify NeonLynx's receipt | GET `/api/verify` | 200 | 7.14 |
| 30334 | verify BassOwl's receipt | GET `/api/verify` | 200 | 3.9 |
| 30336 | verify EchoFox's receipt | GET `/api/verify` | 200 | 2.07 |
| 30338 | verify LunarKudu's receipt | GET `/api/verify` | 200 | 1.54 |
| 30341 | host starts round 2 | POST `/api/rooms/4NAS/rounds` | 201 | 2.65 |
| 30342 | NeonLynx backs A with 10 CKB | POST `/api/rooms/4NAS/vote` | 200 | 1.99 |
| 30344 | EchoFox backs B with 20 CKB | POST `/api/rooms/4NAS/vote` | 200 | 1.83 |
| 30347 | LunarKudu backs B with 10 CKB | POST `/api/rooms/4NAS/vote` | 200 | 2.19 |
| 30348 | LunarKudu backs A with 10 CKB | POST `/api/rooms/4NAS/vote` | 200 | 1.47 |
| 60401 | BassOwl backs A with 10 CKB | POST `/api/rooms/4NAS/vote` | 200 | 4.47 |
| 60405 | EchoFox backs B with 10 CKB | POST `/api/rooms/4NAS/vote` | 200 | 3.62 |
| 80426 | host picks Song B | POST `/api/rooms/4NAS/resolve` | 200 | 5.96 |
| 80432 | fetch inspector log | GET `/api/rooms/4NAS/rpc-log` | 200 | 4.39 |
