# Home Chore Dashboard

A touch-first wall dashboard that shows today's chores as big cards. Tap a card, press Done, and it turns green and fades away. When the last one is gone, the screen is a photo frame. Phones use the same address with their own layout.

**This file is the status page.** Update it at the end of every work session. The full plan is in [ROADMAP.md](ROADMAP.md).

## Where things stand

**December 20, 2026: Sprint 1 dashboard is in local testing. Setup, add-task and settings screens are still later sprints.**

| Piece | State |
| --- | --- |
| Planner: daily limit, postponing, trash day, 7-day plan, undo | Done, tested |
| Starter chores for each room type | Done |
| Server: saved data, PIN, live updates, photo storage | Done, tested |
| Dashboard, PIN screen and live updates | In local Sprint 1 testing. Add task and Settings are header placeholders |
| Setup, tasks and settings screens | Not started |
| Chore pictures | Drawn in `design/pictures/` and copied to `public/pictures/`. The current cards are text-forward and do not show them |
| GitHub repository | Local repository only. No remote is configured. The intended GitHub repo is private `home-chore-dashboard` |
| Railway | Not set up. `railway.json` is ready but hasn't been tried |

## Run it

Needs Node 20 or newer. There is nothing to install.

```bash
npm run dev     # http://localhost:3000, restarts when you save a file
npm test        # 14 tests
```

With no PIN set, only this computer can open the app. To try it on a phone at home, run `APP_PIN=<your PIN> npm run dev` and open the computer's address on port 3000.

## What's in the folder

| File | What it does |
| --- | --- |
| `server.js` | Web server, sign-in, saving, photos and live updates |
| `shared/planner.js` | Chooses each day's chores, and makes every change to the data |
| `shared/templates.js` | Starter chores for each room. Edit this to change the defaults |
| `public/` | Dashboard, PIN screen and styles. Cards show the chore name and room, not the drawings |
| `design/pictures/` | Chore pictures, named to match each chore's `pic` value |
| `test/app.test.js` | Tests for the planner and server |
| `railway.json` | Railway start command and health check |
| `data/` | Created when the app runs. Never goes to GitHub |

## How the screens talk to the server

The server also serves `shared/`, so the setup screen can import `/shared/templates.js` and preview a room's chores without asking the server.

| Request | What it does |
| --- | --- |
| `POST /api/login` `{code}` | Signs a device in for a year |
| `GET /api/state` | Everything a screen needs |
| `POST /api/action` `{type, ...}` | Makes one change and returns the new state, plus `result` |
| `GET /api/events` | Live updates. Reload the state when a new number arrives |
| `POST /api/photos` | Adds one photo. Send JPEG only, up to 10 MB |
| `GET /photos/<id>`, `DELETE /api/photos/<id>` | Shows or removes a photo |
| `GET /health` | For Railway |

Errors come back as `{error}` with wording that can be shown as is. A 401 means the device needs to sign in.

**State**

- `ready` is false until setup is finished.
- `day.slots` is today's cards, in order: `{id, status}`. Status is `open`, `done` or `later`. Finished cards stay in the list so the remaining cards don't move.
- `tasks` holds every chore: `{id, name, every, pic, min, room, who, fix}`. Room 0 is the whole home. `fix` is a weekday for trash. `who` is a position in `settings.people`. When it's empty and sharing is on, show person `id % people.length`, which splits chores evenly.
- `plan` is seven lists of task ids, starting today.
- `load` is chores per week. Compare it with `settings.max * 7` to say whether the limit is high enough.
- `canUndo`, `photos`, `rooms` and `settings` do what they say.
- `volatile` is true on Railway with no volume attached. Show a warning, because data will be lost.

**Actions**

| Type | Fields |
| --- | --- |
| `setup` | `rooms: [{name, type, floor, basket}]`, `max`, `trash`, `tz` |
| `done`, `later` | `id` |
| `undo` | `version`, the state version returned by the change being undone. A stale version is refused so another device’s newer change stays put |
| `addTask` | `name`, `every`, and optionally `room`, `who`, `min`. `result.firstUp` is days from today |
| `editTask` | `id`, `name`, `room`, `who`, `min`, `every`. Leave out `every` to keep the schedule, trash included |
| `removeTask`, `removeRoom` | `id` |
| `saveRoom` | `room: {id, name, type, floor, basket}`. Leave out `id` for a new room |
| `settings` | Any of `max`, `trash`, `multi`, `time`, `oneTap`, `tz`, `people`. When removing a person, also send `removed`, their position in the list |

`every` must be one of 7, 14, 21, 30, 60, 91, 122, 182 or 365. Send the browser's time zone with `setup`, because Railway runs on UTC.

## Look and feel

- **Look:** warm off-white background, large rounded solid-color cards, bold sans-serif type, a small room label and a prominent chore name. Use green only for a finished card.
- **Card layout:** 1 fills the screen, 2 split it, 3 sit side by side, 4 make a 2 by 2 grid, 5 or more add a column. On a phone they stack.
- **The two choices open on the card itself,** as two halves: Done and Due tomorrow. Ignore touches for the first quarter second, so a double tap can't finish a chore by accident.
- **Timing:** choices appear within 0.1 seconds. After Done, green shows for about 0.25 seconds and the fade takes about 0.45. Change the screen first and save in the background. If the save fails, bring the card back and say so.
- Nothing red, no overdue counts, no streaks.

## Put it online

1. **GitHub,** from this folder: `gh repo create home-chore-dashboard --private --source=. --push`
2. **Railway:** New Project, then GitHub repo, then pick `home-chore-dashboard`.
3. **Volume:** attach one to the service with the mount path `/data`. The app finds it by itself. Without a volume, every deploy erases the chores and photos.
4. **PIN:** add a variable named `APP_PIN`. Use 6 digits or more. The app stays closed online until this is set.
5. **Address:** under the service's networking settings, generate a domain.

After that, every push to the main branch deploys.

## Notes and decisions

- The daily limit counts postponed chores and trash, so no day goes over it.
- A chore's next date counts from the day it was finished.
- Changing a room's type or floor swaps only its starter chores. Added and renamed chores stay.
- Undo goes back one step and clears when a new day starts. The dashboard sends the version of the change it wants to undo, so a later change on another device is not reversed by accident.
- The wall-screen default was a Windows touchscreen. Local Sprint 1 work now treats a full-screen iPad as the main shared screen, with a stacked iPhone layout. Home-screen install is still a later sprint.
- Cards now use a warm off-white background and solid-color panels, closer to the Baby Tracker look, while keeping the chore layout and Done / Due tomorrow split.
- Missing trash day skips to the next week.
- Data is one JSON file, saved to a temporary copy first so a crash can't damage it. One server only: don't run two copies on the same volume.
- Changing the PIN signs every device out.
- Ten wrong PINs from one address means a 15-minute wait.
- Time estimates in the starter chores are rough guesses, not researched.
- The first clickable mockup, made before the full-screen card idea, is out of date. ROADMAP.md is the design to follow.

## Work log

| Date | What happened |
| --- | --- |
| December 20, 2026 | Researched and wrote the roadmap. Built and tested the planner and server (Sprint 0) |
| December 20, 2026 | Built the Sprint 1 dashboard for local iPad and iPhone testing. Undo now refuses a stale version so another device’s newer change stays put |
| December 20, 2026 | Restyled the cards as text-forward solid panels and closed the iPhone gap after a card is finished |
