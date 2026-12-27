# Home Chore Dashboard

A touch-first wall dashboard that shows today's chores as big cards. Tap a card, press Done, and it turns green and fades away. When the last one is gone, the screen is a photo frame. Phones use the same address with their own layout.

**This file is the status page.** Update it at the end of every work session. The full plan is in [ROADMAP.md](ROADMAP.md).

## Where things stand

**December 22, 2026: Every sprint on the roadmap is built. Sprint 5 added people, names on cards, time estimates and one-tap mode. Sprint 6 added Home Screen icons, an offline mode that sends finished chores when the connection returns, keep-awake, night dimming, and backup and restore. Railway deploys from GitHub `main`, so every push goes live. Still open: checks on the real iPad and iPhone, and the live Railway steps in Sprint 2.**

| Piece | State |
| --- | --- |
| Planner: daily limit, postponing, trash day, 7-day plan, undo | Done, tested. The weekly planner spreads chores across the week, keeps the nearest due date, and preserves trash weekday and explicit postpones |
| Starter chores for each room type | Done |
| Server: saved data, PIN, live updates, photo storage | Done, tested. JSON saves are flushed and swapped in, 30 daily snapshots are kept, a damaged `home.json` is recovered from the newest good snapshot, and Railway with no volume returns 503 |
| Dashboard, PIN screen and live updates | Text-forward cards colored by room on a drawn scene (or today's photo) that finished cards reveal, version-checked undo, live updates, and shape-sensitive Done / Do tomorrow choices. Add task is a real sheet with a name, optional room, nine schedules, and voice when the browser supports it |
| Checklist | Done, tested. A 📝 button at bottom right opens a list of one-off reminders, added by typing or speech. Checked items go away after about a second. Items last across days and show on every device. Chores, the daily limit and chore Undo ignore them |
| Setup | First-time setup asks about bedrooms, a kitchen and bathrooms, then living, dining and other common spaces. Review each room and its chores before choosing trash day and the daily limit. |
| Settings | 7-day plan with a 1–12 daily limit, tasks by room with rename/reschedule/remove/assign/minutes, rooms add/edit/remove, photos, people, trash day, postpone priority, one-tap mode and time estimates. Settings save automatically. Sharing, time estimates and one-tap start off |
| People | Done, tested. Up to 5 names. Each card shows its person as a chip. Unassigned chores split evenly. Removing a person hands their chores back to the split |
| Photo frame | Add photos in Settings from an iPhone or iPad. Each is shrunk on the device to 2560 px on its long side (about 0.3 to 1.5 MB), saved on this app's volume, and shown one a day with no repeats until all have had a turn. When the last card goes, the photo fills the screen and the header fades after 8 seconds. Folder picking was not built, because the iPad can't open folders |
| Chore pictures | Drawn in `design/pictures/` and copied to `public/pictures/`. The current cards are text-forward and do not show them |
| GitHub repository | Local `main` tracks `origin/main` at `RichardGarza/home-chore-dashboard` |
| Railway | Deploys automatically from GitHub `main` (confirmed by the owner, December 22). Every push is a production deploy |
| Home Screen, offline, wall screen | Done, checked in headless Chrome. PNG icons and manifest, a service worker that opens the app offline, chores finished offline sent when the connection returns, keep-awake, night dimming and a 2 px drift. Keep-awake and dimming are set per device |
| Backup and restore | Done, tested. Settings › Backup downloads the home, with or without photos. Restore keeps a copy of the current home first and never deletes photo files |
| Real-device and home-screen checks | Still open. Spoken-task and full iPad/iPhone acceptance are not marked |

### Latest local checks

The Node tests use temporary homes. A separate one-off Chromium pass used an isolated copy, system fonts, simulated touch and synthetic images. It exercised setup, adding and editing, settings persistence, failed saves, Undo, upload and the frame. Layout checks covered 1–12 cards at eight phone and tablet sizes, repeated with long names and priority notes. These checks do not establish real-user usability, Safari camera conversion, physical iPad sharpness or home-screen behavior.

Keep original photos. Restoring a JSON snapshot can bring back references to deleted files. A missing frame image falls back to the drawn scene. If file cleanup fails after removal, the app warns that the file remains on the volume. There is no photo backup or automatic cleanup of orphaned JPEGs.

## Run it

Needs Node 20 or newer. There is nothing to install.

```bash
npm run dev     # http://localhost:3000, restarts when you save a file
npm test        # 80 tests
```

With no PIN set, only this computer can open the app. To try it on a phone at home, run `APP_PIN=<your PIN> npm run dev` and open the computer's address on port 3000.

## What's in the folder

| File | What it does |
| --- | --- |
| `server.js` | Web server, sign-in, saving, photos and live updates |
| `store.js` | Saves the home as JSON on the Railway volume, with daily snapshots and recovery |
| `shared/planner.js` | Chooses each day's chores, and makes every change to the data |
| `shared/templates.js` | Starter chores for each room. Edit this to change the defaults |
| `public/` | Dashboard, PIN screen, local setup wizard, Add task, settings and styles. Cards show the chore name and room, not the drawings |
| `public/options.js` | People and Options in Settings: sharing, names, and the switches |
| `public/device.js` | This screen only: keep awake, night dimming, the 2 px drift, and the Home Screen tip |
| `public/backup.js` | Backup download and restore in Settings |
| `public/sw.js`, `public/offline.js` | Offline: the service worker keeps the screens; `offline.js` keeps the last chores and the chores waiting to send |
| `public/icon-*.png` | Home Screen icons, rendered from `icon.svg` (180 for iOS, 192 and 512 for Android, plus a maskable one) |
| `public/checklist.js`, `public/checklist.css` | The checklist button and list. It sits outside the dashboard's redraws, so typing and speech aren't interrupted |
| `public/photos.js` | Shrinks photos on the device, uploads them, the Photos list in Settings, and the photo behind the cards |
| `design/pictures/` | Chore pictures, named to match each chore's `pic` value |
| `test/app.test.js` | Tests for the planner and server |
| `test/setup.test.js` | First-time room selection, edits and setup limits |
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
| `POST /api/photos` | Adds one photo. Send JPEG only, up to 10 MB. The screens shrink photos first. `result` has the photo's `id`, `width`, `height` and `bytes`. The server checks JPEG headers and the end marker. It rejects raw HEIC, PNG, video and common truncation errors. It does not decode every pixel. Up to 31 photos per home and 300 MiB in all |
| `PUT /api/photos/<id>` | Swap one JPEG, including at or above the cap. Save the new file and state before removing the old file. Check the response for a cleanup warning. |
| `GET /photos/<id>`, `DELETE /api/photos/<id>` | Shows or removes a photo |
| `GET /api/backup` | Downloads the home as one JSON file. Add `?photos=1` to include every photo |
| `POST /api/restore` | Replaces the home with a backup file, up to 460 MB. Refused with nothing changed if the file isn't a good backup. Keeps the current home as `home.before-restore-<time>.json` first. Photos already on the volume stay. A backup without photos keeps the frame's current photos |
| `GET /health` | For Railway |

Errors come back as `{error}` with wording that can be shown as is. A 401 means the device needs to sign in.

**State**

- `ready` is false until setup is finished.
- `day.slots` is today's cards, in order: `{id, status}`. Status is `open`, `done` or `later`. Finished cards stay in the list so the remaining cards don't move.
- `tasks` holds every chore: `{id, name, every, pic, min, room, who, fix, pushed}`. Room 0 is the whole home. `fix` is a weekday for trash. `who` is a position in `settings.people`. When it's empty and sharing is on, show person `id % people.length`, which splits chores evenly. `pushed` is how many times the chore was postponed; it survives the next day and resets on Done or undo.
- `plan` is seven lists of task ids, starting today.
- `load` is chores per week. Compare it with `settings.max * 7` to say whether the limit is high enough.
- `photos` lists photo ids in the order added. `photo` is today's, `{date, id}`, or null. `photoSeen` lists the photos already shown this round.
- `notes` is the checklist, oldest first: `{id, text}`. It is separate from chores and has no dates.
- `choreVersion` is the version of the last change that wasn't a checklist change. Undo checks this, so adding or checking off a reminder doesn't cancel chore Undo.
- `canUndo`, `rooms` and `settings` do what they say. `settings.priority` defaults on and controls postpone priority colors.
- `volatile` stays false. On Railway with no volume attached, the API returns 503 instead of saving.

**Actions**

| Type | Fields |
| --- | --- |
| `setup` | `rooms: [{name, type, floor, basket}]`, `max`, `trash`, `tz` |
| `done`, `later` | `id`. To finish a postponed chore today, send `done` with `fromLater: true` and `day` equal to the home’s current day number. |
| `undo` | `version`, the `choreVersion` returned by the change being undone. A stale version is refused so another device’s newer change stays put. Checklist changes don't make it stale |
| `addNote` | `text`, up to 100 characters. Up to 50 items. `result.id` is the new item |
| `checkNote` | `id`. Removes the item. An item already gone is fine |
| `addTask` | `name`, `every`, and optionally `room`, `who`, `min`. `result.firstUp` is days from today |
| `editTask` | `id`, `name`, `room`, `who`, `min`, `every`. Leave out `every` to keep the schedule, trash included |
| `removeTask`, `removeRoom` | `id` |
| `saveRoom` | `room: {id, name, type, floor, basket}`. Leave out `id` for a new room |
| `settings` | Any of `max`, `trash`, `multi`, `time`, `oneTap`, `priority`, `tz`, `people`. When removing a person, also send `removed`, their position in the list. `priority` defaults on |

`every` must be one of 7, 14, 21, 30, 60, 91, 122, 182 or 365. Send the browser's time zone with `setup`, because Railway runs on UTC.

## Look and feel

- **Look:** the house colors: teal ink `#10312f`, aqua `#86d9dc`, sun yellow `#ffd21f` and white on a cool rinse `#e6f2f1`. Cards are solid panels colored by room (ink, white, aqua or harbor teal), with the room small at the top and the chore large at the bottom. Yellow means later or look here. Use green only for a finished card.
- **Type:** the Apple system font stack (`-apple-system`, Segoe UI, Roboto). Numbers, dates and times use tabular figures so they don’t jitter. Chore names scale with the card, so one card reads across a room and twelve still fit.
- **Behind the cards:** a drawn sky, sun and hills, or today's photo. Finished cards reveal it. With no photos, "No more chores today. You're free." rises in when the last card goes. With photos, the frame opens out to fill the screen. When postpone priority colors are on, 1, 2 and 3+ postpones lean orange; 3+ may blink unless reduced motion is on.
- **Card layout:** 1 fills the screen, 2 split it, 3 sit side by side, 4 make a 2 by 2 grid, 5 or more add a column. On a phone they stack. Cards fill the screen for 1 to 12 chores. The 16-tile layout was not adopted.
- **The two choices open on the card itself,** as two halves: Done and Do tomorrow. Square or wider cards split left and right. Clearly taller cards split top and bottom. A second tap in the same spot is ignored for a quarter second, so a double tap can't finish a chore by accident. A deliberate tap on Done or Do tomorrow still counts.
- **Timing:** choices appear within 0.1 seconds. Done shows “Good job!” and fades the tile over 2.5 seconds. Postponing takes 0.45 seconds. Reduced motion skips both animations. Change the screen first and save in the background. If the save fails, bring the card back and say so.
- Nothing red, no overdue counts, no streaks.

## Put it online

1. **GitHub** already has a configured remote. Use the existing private `RichardGarza/home-chore-dashboard` repository and its `main` branch.
2. **Railway:** New Project, then GitHub repo, then pick `home-chore-dashboard`.
3. **Volume:** attach a new volume to this chore service, with the mount path `/data`. Don't reuse the Baby Tracker volume: each Railway volume belongs to one service, and this app keeps `home.json`, its snapshots and the photos together on its own. The app finds it by itself. Without a volume, the API returns 503 and nothing is saved to ephemeral storage. Photos use about 0.5 to 1 MB each, so 20 photos is roughly 15 MB.
4. **PIN:** add a variable named `APP_PIN`. Use 6 digits or more. The app stays closed online until this is set.
5. **Address:** under the service's networking settings, generate a domain.

Run one instance with Node 20 or newer. The server listens on the supplied `PORT`. Check both `/health` and its `storage.ok` field. HTTP 200 alone does not confirm storage or sign-in readiness. Check the service’s automatic deployment settings before pushing.

## Notes and decisions

- Today opens by default. My Week shows the remaining chores in the seven-day plan starting today. The bottom-left Pushed to tomorrow menu lets you finish a postponed chore today or leave it for tomorrow. It fades with the header in frame mode.
- Every room can have optional laundry and a floor choice. Hard floor, Rug and Carpet retain their old schedules. Hardwood and Hardwood + rug are separate saved choices. No floor chores omits floor starters. Cards, Pushed to tomorrow and My Week name the room in each chore's title, such as “Clean the floor in the kitchen.” Whole-home chores, and names that already mention the room, stay as they are. Stored chore names don't change. Cards no longer show a separate room label above the title; the only small text left on a card is the person's name when sharing is on.
- New homes omit smoke-alarm tests, gutter cleaning, dryer vent cleaning and range hood degreasing. Saved chores remain. Plan safety maintenance separately.
- Existing collections over 31 photos stay intact. Users can swap one at a time or remove photos. New additions require fewer than 31. The picker accepts any orientation. Each day the frame picks from unseen photos until the round is complete. Swapping today’s photo updates the frame immediately.

- The daily limit counts postponed chores and trash, so no day goes over it. The current maximum is 12 chores a day. Whether that cap should be 16 is under review; the default stays 12. The 16-tile layout was not adopted.
- The weekly planner spreads chores across the week, keeps each chore close to its nearest due date, and preserves trash weekday and explicit postpones.
- New chores go on a lighter day in the current week. If all seven days are full, the first due date is seven days out. A chore already due stays close to that date, moving only as far as needed to keep the week even.
- A chore's next date counts from the day it was finished.
- Postpone counts persist. With priority colors on, 1, 2 and 3+ postpones lean orange, and 3+ may blink unless reduced motion is on. The Options toggle defaults on.
- Settings save automatically. Changing the daily limit, trash day or postpone-priority toggle saves right away. Task and room edits save on change; a typed name saves when you leave the box. Add task stays an explicit add action. There is no Save button for settings.
- Changing a room's type or floor swaps only its starter chores. Added and renamed chores stay.
- Undo goes back one step and clears when a new day starts. The dashboard sends the version of the change it wants to undo, so a later change on another device is not reversed by accident.
- The wall-screen default was a Windows touchscreen. Local Sprint 1 work now treats a full-screen iPad as the main shared screen, with a stacked iPhone layout. Home-screen install is still a later sprint.
- Cards now use a warm off-white background and solid-color panels, closer to the Baby Tracker look, while keeping the chore layout and Done / Do tomorrow split.
- Missing trash day skips to the next week.
- Data is JSON on the volume: `home.json` plus 30 daily snapshots. Each save is written to a temporary copy, flushed, then swapped in. If `home.json` is damaged, it is kept and the newest good snapshot is restored. On Railway only the attached volume path is used. Without it the API returns 503 even if DATA_DIR is set. If damaged files exist and no readable snapshot remains, restore a good home.json and restart. Setup will stay closed to prevent overwriting the home. Locally, `data/` is used and no volume is needed. One server only: don't run two copies on the same volume.
- Photos live in `photos/` on the same volume, one JPEG per photo, written to a temporary copy, flushed and swapped in. They are not part of the 30 daily snapshots, which only cover `home.json`. Download with photos in Settings › Backup saves them too.
- Photos are shrunk on the device that adds them: 2560 px on the long side, JPEG at 86% quality. Smaller originals are never enlarged during upload and may look soft full screen. Re-drawing the photo also drops where it was taken and other camera details.
- iPhones usually hand Safari a JPEG copy of HEIC photos when you pick from Photos. Safari can also open HEIC itself. Chrome and Edge on a computer can't, and say so.
- A photo the same shape as the screen fills it. A tall photo on a wide screen, or the other way round, shows whole over a soft, dimmed copy of itself.
- Changing the PIN signs every device out.
- Ten wrong PINs from one address means a 15-minute wait. Behind Railway's proxy the visitor's own address is used, so one device can't lock out the house.
- Time estimates in the starter chores are rough guesses, not researched.
- The first clickable mockup, made before the full-screen card idea, is out of date. ROADMAP.md is the design to follow.

## Work log

| Date | What happened |
| --- | --- |
| December 20, 2026 | Researched and wrote the roadmap. Built and tested the planner and server (Sprint 0) |
| December 20, 2026 | Built the Sprint 1 dashboard for local iPad and iPhone testing. Undo now refuses a stale version so another device’s newer change stays put |
| December 20, 2026 | Restyled the cards as text-forward solid panels and closed the iPhone gap after a card is finished |
| December 20, 2026 | Added the local Sprint 2 setup wizard with room questions, live preview, trash day and daily limit. GitHub, Railway, the volume and the PIN are still owner steps |
| December 20, 2026 | Settings is a sectioned screen. The weekly planner spreads chores while keeping due dates, trash weekday and postpones. Postpone counts persist, with optional orange priority colors. Tests: 31 |
| December 20, 2026 | Integrated local Sprint 3 into the main project: Add task with voice fallback and nine schedules, task edit/reschedule/remove, rooms, trash day and a 1–12 daily limit. Settings save automatically. Photos and People stay later-sprint placeholders. The 16-tile layout was not adopted. Nothing new was pushed. Real-device checks still open. Tests: 37 |
| December 20, 2026 | Merged Railway JSON storage safeguards into the main project: flushed atomic saves of `home.json`, 30 daily snapshots, snapshot recovery, and 503 if the volume is missing. Local `data/` still works without a volume. Sprint 3 screens, automatic setting saves and the 12-chore daily cap stayed in place. Nothing new was pushed. Tests: 44 |
| December 20, 2026 | Redid the look in the house colors with Gabarito and Figtree: room-colored cards on a drawn scene that finished cards reveal, a one-row iPhone header, compact phone cards, and pinned buttons in phone sheets. Checked at 12 sizes with 1 to 12 cards. Behaviour unchanged |
| December 20, 2026 | Added photos: upload from iPhone or iPad, shrunk on the device, saved on this app's volume, one a day with no repeats, revealed behind finished cards and full screen once chores are done. Clear messages for HEIC, video, damaged and oversized files. Tested with synthetic images only. Real-device checks still open. Tests: 49 |
| December 20, 2026 | Local review added settings shortcuts, recovery from failed edits and photo loads, long-title fitting, more reliable taps and Undo, and safeguards for setup, scheduling and storage. All 57 Node tests passed. Physical-device and backup checks remain open. |
| December 20, 2026 | Replaced the combined room count with separate questions. Tested with synthetic homes in 60 Node tests and six Chromium viewport sizes. |
| December 20, 2026 | Added the checklist: a 📝 button at bottom right for one-off reminders, added by typing or speech, kept until checked off and stored apart from chores. Chore Undo survives checklist changes. Checked in Chromium with 1–12 cards at 1920×1080, 1366×768, 1080×1920 and 390×844, with the list open, hidden and beside Pushed to tomorrow: no overlap with cards, every target 48 px or more. Tests: 71 |
| December 20, 2026 | Added floor choices, room-aware laundry titles, a 2.5-second finish fade, postponed mini cards, My Week and photo swaps. Updated new-home defaults and removed weekly estimate text. Synthetic Node tests passed (68). |
| December 22, 2026 | Sprint 5: sharing switch, up to 5 names, assignment and minutes per chore in Tasks and Add task, name chips on cards, one-tap mode and time estimates. Older homes missing settings load with defaults. Removing a person never leaves a chore with nobody. Checked in headless Chrome at 4 sizes with 1–12 cards: no overflow, all targets 48 px or more, one-tap finish in about 130 ms. Tests: 74 |
| December 22, 2026 | Sprint 6: PNG Home Screen icons and manifest, a service worker and offline queue (finish chores offline, sent when the connection returns, Undo still works), keep-awake, night dimming with touch-to-brighten, a 2 px drift on wall screens, and backup download and restore. Restoring keeps the current home first. Checked in headless Chrome: offline finish, Undo, reload with no server, then sync. Tests: 78 |
| December 22, 2026 | Sprints 5 and 6 deployed. PIN lockout now uses the visitor's address passed on by Railway's proxy, so one device can't lock out the house. My Week shows whose chore each one is. Tests: 79 |
| December 22, 2026 | Chore titles name their room (“Clean the floor in the kitchen”), reading naturally for common room names and keeping names like “Room B” as typed. Checked 1–12 cards at 4 sizes. Tests: 80 |
| December 22, 2026 | Removed the small room label from cards and Pushed to tomorrow, since the title now says the room. Checked 1–12 cards at 4 sizes, with and without sharing. Tests: 80 |
| December 27, 2026 | Applied the unified UI design system: 4px/8px spacing tokens, WCAG AA contrast, 48 px targets, system fonts, and a 24-column desktop grid on Settings, My Week, Setup and Photos. Today’s two-tap card flow is unchanged. |
