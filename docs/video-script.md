# AuxDuel: 90-second video script

Target length: 90 s (stay at or under what CKBoost asks for; 2 minutes or less is safe). Record the host screen on a laptop and two phones (or two browser tabs side by side). Use the **built-in original tracks** (pick "Built-in originals (no YouTube)") if you don't want copyrighted music audible in the recording.

| Time | Picture | Voice-over (rewrite in your own words) |
|---|---|---|
| 0:00–0:08 | Party clip or staged shot: someone grabs the phone on the aux cord, groans | "Who controls the aux? At every party, someone plays a song nobody asked for." |
| 0:08–0:15 | Landing page: **AuxDuel**, tagline, pitch, mode badge | "AuxDuel: the crowd picks the next song, and only the winning side pays." |
| 0:15–0:45 | Host clicks **Host a duel** → QR on screen → phones scan → both guests see the 500 CKB voucher → host clicks **Start round 01** → one phone backs Song A, the other Song B → tug-of-war bar moves → timer hits 0 → winner plays → one phone shows **Paid — your song is playing!**, the other **Returned — 100% back to you, instantly** | "Two songs, thirty seconds. Every tap backs a song with a few CKB. When the timer ends, the crowd's song plays, and if you backed the loser, every bit comes back instantly." |
| 0:45–1:05 | Open **Fiber Inspector**: `new_invoice` with `hash_algorithm: "sha256"`, invoices at `Received`, then the t = 0 batch: `settle_invoice` + `cancel_invoice` with latencies, the `sha256(preimage) = payment_hash ✓` line, payer `get_payment` Success/Failed. Then **Verify this receipt** on both phones. | "Every vote is a Fiber hold invoice. The money is locked but nobody has it. At zero, the server settles the winners to the DJ and cancels the losers: no fee, nothing moves. The winner's receipt is the preimage: anyone can check its hash." |
| 1:05–1:20 | **If you ran a real testnet node:** the mode badge says **Live — CKB Pudge testnet fnn v0.10.1**, plus the same hold, settle and cancel calls against your fnn v0.10.1 node (terminal or Inspector). **If not:** keep the Sandbox badge in shot. | Live: "This is the same flow on real fnn v0.10.1 testnet nodes." Not live: "The hosted demo runs a clearly labelled sandbox with fnn's exact schema and real SHA-256. Point it at a Fiber node and the same code goes live." |
| 1:20–1:30 | Clip or real quotes from the friend test (only if it happened, with permission); then the market line | "We tried it with [N] friends: [real result]. It's built for bars, lounges, house parties, campus events and DJs." |

Checklist before recording:
- [ ] The mode badge is visible at least once and matches what is actually running.
- [ ] Never say "live" or "real payments" over sandbox footage.
- [ ] Every number on screen or in the voice-over comes from a real run (the e2e trace or your own session).
- [ ] People in the clip agreed to appear.
