# AuxDuel launch thread: DRAFT ONLY, NOT POSTED

> **Do not post this automatically.** The owner decides if and when to post, and from which account.
> Before posting: replace every `<placeholder>` and `[bracket]`, rewrite it in your own voice, attach a real clip, and only use real user-test numbers. Leave post 5 out if the test hasn't happened.

---

**1/7**
11 PM at a house party. Someone grabs the aux and plays a song nobody asked for. The fight starts.

We built AuxDuel: two songs. Pick one. Back it with a tap. The crowd's favourite plays next, and if your song loses, your money comes straight back.

Try it in your browser, no install: https://auxduel.onrender.com

**2/7**
How a round works:
• the DJ puts Song A vs Song B on the big screen
• everyone scans the QR and taps to back a song with a tiny amount
• a tug-of-war bar moves live for 30 seconds
• at 0, the winner plays

**3/7**
The Fiber part: every vote is a hold invoice on @<fiber-network-handle-if-confirmed>.

The money is locked but nobody has it yet. At t = 0, winning votes are settled to the DJ (`settle_invoice`) and losing votes are cancelled (`cancel_invoice`): 100% back, instantly, no fee.

**4/7**
[Attach a short clip or GIF: the timer hits zero, one phone flips to "Paid — your song is playing!" and the other to "Returned — 100% back to you, instantly"]

**5/7**
We tested it with real people: [N] players, [N] rounds, [N] votes, [N] settled, [N] returned, average return time [N] ms.
"[real quote, with permission]" — [first name or handle, with permission]

(Only post this with the real numbers from docs/user-testing-log.md.)

**6/7**
Why only payment channels? A room makes dozens of tiny locks and refunds every 30 seconds. On a base-layer chain each one is a transaction with fees and waits. Card holds take days to release. Hold invoices make "back a song for cents, get it back instantly if you lose" work.

**7/7**
Built for the Nervos "Show Me the Use Case: Fiber Network Product Hackathon" by team AuxDuel (@IQoseem16747).

Demo: https://auxduel.onrender.com · Video: https://youtu.be/_AsYeDwAeqQ · Code: https://github.com/IQoseem/auxduel

[Tag the organisers' public account only after confirming the exact handle.]
