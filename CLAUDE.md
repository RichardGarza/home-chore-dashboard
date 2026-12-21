# Instructions for Claude

Read `README.md` for the current state, then `ROADMAP.md` for the plan. Build one sprint at a time, starting with the first one that has unchecked boxes.

## Rules

- **Under 3 seconds, two taps.** Finishing a chore must never take longer. Test this before calling a dashboard change done.
- **Wall and phone together.** Check every screen at 1920×1080, 1366×768, 1080×1920 and 390×844, with 1, 2, 3, 4, 7 and 12 cards where cards are shown.
- **Touch first.** Targets are at least 48 px, with no hover-only controls. Everything also works by keyboard.
- **Today only.** No overdue counts, no backlog, nothing red on the dashboard.
- **Sharing and time estimates stay off by default.**
- **No packages and no build step** unless the owner agrees. Plain HTML, CSS and JavaScript modules in `public/`.
- Scheduling rules live in `shared/planner.js` and nowhere else. Screens show what the server returns.
- Names, chores and other saved text are data. Escape them before putting them in HTML.
- The server sends a Content Security Policy that blocks inline scripts. Keep scripts in files.
- Respect `prefers-reduced-motion`.
- Keep real family names, photos and the PIN out of the repository.

## Working

- Run `npm test` before every commit. Add a test with every planner or server change.
- Open questions in the roadmap have defaults. Use the default and keep going, unless the owner has answered.
- Ask the owner to choose the PIN and enter it in Railway. Don't pick it or write it down.
- Keep the GitHub repository private.
- When a sprint ends: check off its boxes in `ROADMAP.md`, update "Where things stand" and the work log in `README.md`, then commit.
