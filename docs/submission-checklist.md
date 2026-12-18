# CKBoost submission checklist

**Deadline: Saturday 19 December 2026, 12:59 AM WAT = Friday 18 December 2026, 23:59 UTC. No extensions.** Aim to submit several hours early.

Nothing has been submitted, posted or published by the build. Every item below is for the owner to do from their own accounts.

## Before submitting
- [ ] Push the repo to **IQoseem/auxduel** (https://github.com/IQoseem/auxduel).
- [ ] Deploy (one long-lived Node server is safest: rooms are in memory; see README "Deployment note"). Set `FIBER_MODE`, `NEXT_PUBLIC_APP_URL`, and the `FIBER_*` variables if you run live nodes.
- [ ] Open the deployed URL on a phone and a laptop, run the 60-second script in `JUDGES.md`, and check the mode badge.
- [x] Hosted URL filled in: https://auxduel.onrender.com (README.md, JUDGES.md, LAUNCH_THREAD.md).
- [ ] After recording, fill in the last placeholder, `<video-url>` (README.md, JUDGES.md, LAUNCH_THREAD.md).
- [ ] Read the README intro and market section once more and change anything that doesn't sound like you (the organisers said unedited AI text scores low). Market size is stated as scope, without figures; add numbers only from sources you checked.
- [ ] Run the real-user test and fill in `docs/user-testing-log.md` with real data only. If there's no time, leave it marked "not run yet". Don't fake it.
- [ ] Record the video (`docs/video-script.md`).
- [ ] Optional: run against real testnet nodes, commit `docs/e2e-run-trace-testnet.*`, and update the "not measured yet" cells in README and JUDGES.md.

## CKBoost form
- [ ] Registered on CKBoost with **your own** account (campaign `0x279c0e333974713deec12ddb210bb787ae07ae54b884cbc141d26fe9f03ca450`).
- [ ] Project name: `AuxDuel`
- [ ] Tagline: `The crowd picks the next song — only the winning side pays` (em dash, U+2014)
- [ ] Track: `Show Me the Use Case: Fiber Network Product Hackathon`
- [ ] Summary starts with: `Two songs. Pick one. Back it with a tap. The crowd's favourite plays next, and if your song loses, your money comes straight back.`
- [ ] Target audience, market research, product-market fit, user acquisition (README).
- [ ] Team name and members: `AuxDuel`, `IQoseem (@IQoseem16747)`.
- [ ] Hosted product URL works on phone and laptop; judge demo buttons work.
- [ ] Video demonstration link.
- [ ] Technical breakdown, including how Fiber is used: hold invoices, settle, cancel (README "How AuxDuel uses Fiber").
- [ ] Roadmap and go-to-market.
- [ ] Clear statement of what works and what is simulated (README table; the hosted demo is Sandbox).
- [ ] Repo link: https://github.com/IQoseem/auxduel
- [ ] AI allowance claim, if applicable: the code and draft docs were built with an AI coding assistant. Declare it the way the form asks.
- [ ] `npm test` passes, identity test passes, e2e trace committed (`docs/e2e-run-trace.*`).
- [ ] Real-user testing log filled with real data (or honestly marked as not run).
- [ ] Submitted before **23:59 UTC on Friday 18 December 2026**.
