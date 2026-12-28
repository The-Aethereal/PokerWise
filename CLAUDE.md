# PokerWise

`BRIEF.md` is the full specification. Read it all before phase 1. In later sessions, read `PROGRESS.md` first, then the parts of the brief that the current phase needs.

## How to work
- Build one phase at a time, in order. At the end of a phase, stop and report. Do not start the next one.
- Before starting, say in a sentence or two what you plan to do. After that, update only when a major part begins, the plan changes or something slow is launched.
- Make routine decisions yourself: libraries, names, file layout, licence. Record the ones that matter in `DECISIONS.md`.
- Stop and ask only when something needs an account or secret, cannot be undone, or contradicts the brief.
- If you notice other work worth doing, list it at the end and leave it alone.
- Avoid fixed waits such as `sleep 60`. Wait for the actual condition.

## Testing
- While working, run the tests for what you changed. Run the full suite once at the end of the phase.
- Do not re-run passing tests or benchmark without a reason.
- Check chips, side pots, card secrecy, fair dealing and the ledger as thoroughly as needed. Mistakes there break the players' trust.
- For anything visual, open it in a real browser at 360 px and 1440 px, look at the screenshots and fix the weakest part before calling it done.
- At the end of phases 3, 5 and 8, have a fresh subagent that did not write the code review it against the brief. Verify its findings yourself before acting on them.

## Rules that must not be broken
- Amounts are whole chips. No currency symbols, payments or money wording anywhere.
- Never send a device a card its user may not see, and never log hidden cards.
- Ledger entries are added, never edited or deleted. No tool may change a balance directly.
- Everything runs on free plans.
- The repository is public: no secrets, admin emails or real players' data in code, tests, screenshots or commits.
- All interface text comes from the language files.

## Git
- Commit locally in small, working steps with clear messages, using the author already configured in Git.
- Do not add Claude or any other tool as author or co-author.
- Do not push. Suryansh pushes.

## PROGRESS.md
Keep it short: current phase, what works, what is unfinished, known problems, and the commands to run, test and deploy.
