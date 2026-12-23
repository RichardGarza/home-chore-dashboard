# Home Chore Dashboard roadmap

Last updated December 22, 2026. For where the build stands right now, see [README.md](README.md).

## The app in short

Home Chore Dashboard is a wall touchscreen that shows only today’s chores, one big card each. Tap a card, press Done, and it turns green and fades away. When the last card is gone, the screen is a digital picture frame.

**The rules every sprint keeps**

- **Under 3 seconds.** Finishing a chore takes two taps and less than 3 seconds, start to finish.
- **Only today.** The dashboard never shows a backlog, an overdue count or anything red.
- **A daily limit.** You choose the most chores in one day. The app spreads the rest over the week.
- **One person by default.** Sharing with up to 5 people is a switch in settings, off to start.
- **No time estimates by default.** Rough minutes are another switch, also off.
- **Everything can be changed.** Any room or chore can be added, renamed, rescheduled or removed.
- **One app, two layouts.** The wall and the phone use the same address and stay in step.

## How each screen works

### Dashboard

- **Header:** Today opens by default. My Week on the left shows remaining chores for today and the next six days. Add task and Settings sit at the top right, clear of the cards.
- **Cards fill the screen.** One chore takes the whole screen, two split it in half, four make a 2 by 2 grid. More than four shrink to fit. Cards fill the screen for 1 to 12 chores. The 16-tile layout was not adopted.
- **Each card shows** the chore and its room. Current local cards are text-forward and do not show the drawings. It also shows the person’s name when sharing is on.
- **Tap a card** and two large buttons appear on it: **Done** and **Do tomorrow**. Square or wider cards split left and right. Clearly taller cards split top and bottom. Tapping elsewhere, or waiting 6 seconds, closes them.
- **Done:** the card shows “Good job!” in green, fades over 2.5 seconds and reveals the background behind it. The other cards stay where they are.
- **Do tomorrow:** the card fades out and goes to the front of tomorrow’s list. Open Pushed to tomorrow at bottom left to finish one later today. Postpone counts persist. When priority colors are on, 1, 2 and 3+ postpones lean orange; 3+ may blink unless reduced motion is on.
- **Undo** shows in the header for 6 seconds after either one.
- **One-tap mode:** an optional setting that skips the two buttons, so a single touch marks a chore done.

### Checklist (added at the owner's request)

- **One-off reminders,** like “clear out the dryer,” kept apart from chores. They aren't scheduled, counted in the daily limit or undone with chores.
- **Closed,** it is a small 📝 button in the bottom-right corner. A yellow number shows how many items are waiting.
- **Tap it** to type a reminder, or use the microphone button where the browser supports speech. The keyboard microphone works everywhere.
- **With items,** it opens into a short list with a checkbox beside each. On wall screens and iPads the cards move left to make room. On phones the list sits along the bottom and the cards scroll above it. Hide shrinks it back to the button on that device.
- **Checking an item** strikes it through, and it goes away after about a second. Tapping it again before then keeps it. Items stay until they're checked off, across days and on every device.
- **In the photo frame,** the bare button fades with the header. An open list stays.

### Background and photo frame

- **With no photos,** the background is a drawn scene that says “No more chores today. You’re free.”
- **With uploaded photos,** a different photo shows each day. Photos don’t repeat until every one has had a turn.
- **When all cards are gone,** the photo fills the screen and the header fades after 8 seconds. A touch brings it back.
- **Storage** uses the chore app’s own volume. Direct folder access was set aside for the iPad.
- **On phones and Safari,** which can’t open folders, you upload photos instead. Uploaded photos show on every device.

### First-time setup

1. **Choose rooms.** Enter bedroom and bathroom counts and choose whether there’s a kitchen. The next screen asks separately about a living room, dining room and common room, plus the number of other common areas. The wizard adds up the selections and accepts 1–20 rooms.
2. **For each room,** review the suggested name and type and change either as needed. Types include bedroom, common area, bathroom or kitchen. Its chores appear beside it as you choose.
3. **Every room** offers flooring and optional weekly laundry. Multiple laundry chores show their room names in the main title.
4. **What day does the trash go out?** This becomes a weekly chore fixed to that day.
5. **How many chores a day at most?** The app suggests a higher limit when needed.

The local wizard covers these steps, with a live preview of the chores each room adds. Live deployment is still unverified.

### Add a task

Tap Add task, say or type the name, then tap how often:

- Every week, every 2 weeks or every 3 weeks
- Every month, 2 months, 3 months or 4 months
- Every 6 months or every year

Room and person are optional. The app says when the task first comes up.

### Settings

Every settings change **saves by itself** as soon as you make it. A typed task or room name saves when you leave the box. **Close** just leaves the screen. There is no Save button for settings.

- **7-day plan:** see the whole week and change the daily limit from 1 to 12. The new limit saves right away.
- **Tasks:** every chore by room. Tap one to rename, reschedule or remove it. Those edits save on change. Assigning a person waits until sharing is turned on.
- **Rooms:** add, edit or remove rooms. Edits to an existing room save on change. Adding a room stays an explicit Add room action. Running setup again is still later work.
- **Photos:** add photos from a phone or iPad, see them all, swap or remove any. The limit is 31 per home. Existing larger collections keep all their photos. Folder picking is not built, because the iPad and iPhone can’t open folders.
- **People:** switch sharing on, then name up to 5 people. Chores split evenly until you assign them. Removing a person hands their chores back to the even split.
- **Options:** trash day, postpone priority colors (default on), one-tap mode and time estimates (both default off). Each saves right away.

## How the app picks each day

The planner fills each day up to your limit, in this order:

1. Chores postponed to that day.
2. Chores tied to a weekday, such as trash.
3. Everything else that’s due, starting with whatever is latest for how often it repeats.

Anything that doesn’t fit waits for the next day and moves up the list. A chore’s next date counts from the day you finished it, not the day it was planned.

The weekly planner spreads chores across the week, keeps each chore close to its nearest due date, and preserves trash weekday and explicit postpones. The current daily maximum is 12. Whether that cap should be 16 is under review; the default stays 12. The 16-tile layout was not adopted.

The original spreadsheet put all 33 dated chores on Saturdays, up to 13 in one day. This planner fixes that. A five-room home on the starter list needs about 16 chores a week, which fits a limit of 3 or 4 a day.

New homes get staggered start dates, so nobody faces the oven and the windows on day one.

## Starter chores for each room

These schedules fill in by themselves and are only a starting point. They combine your list with published cleaning advice, rounded to the app’s nine choices.

| Room | Every week | Every 2 weeks | Every month or longer |
| --- | --- | --- | --- |
| Kitchen | Counters, stove, sink, floor | Microwave | Fridge (monthly), oven (6 months) |
| Bathroom | Toilet, sink, floor | Mirror, tub and shower |  |
| Bedroom | Laundry, if there’s a basket | Sheets | Dust (monthly) |
| Common area |  | Dust | Couch and chairs (2 months) |
| Whole home | Trash, on your day |  | Air filter (3 months), windows (6 months) |

Every room can add weekly laundry. Kitchens and bathrooms default to weekly floor cleaning, with an extra weekly vacuum for rugs. Bedrooms and common areas use the following floor schedules.

| Floor | What gets added |
| --- | --- |
| Carpet | Vacuum weekly |
| Rug or Hardwood + rug | Vacuum the rug weekly, sweep every 2 weeks, mop monthly |
| Hard floor or Hardwood | Vacuum or sweep every 2 weeks, mop monthly |
| No floor chores | None |

**What the research says**

- **Rugs need more than bare floors.** [Bob Vila](https://www.bobvila.com/articles/how-often-should-you-vacuum.md) suggests twice a week for rugs and carpet, weekly for hard floors, and daily with pets. The starter list is lighter, to keep the daily count low.
- **Sheets:** [Cleveland Clinic](https://health.clevelandclinic.org/how-often-should-you-wash-your-bed-sheets) advises fresh sheets every one to two weeks.
- **Kitchen and bathroom:** [Hunker](https://www.hunker.com/13717299/how-often-you-really-need-to-clean-everything-in-your-home-follow-this-easy-schedule?c_crid=cta1) lists the stove, microwave, toilet, sink and mirrors as weekly jobs. It puts the range hood and fridge shelves at monthly.
- **Oven:** [Apartment Therapy](https://www.apartmenttherapy.com/house-cleaning-schedule-weekly-monthly-seasonal-annual-257612) says every 3 to 6 months.
- **Safety and upkeep:** [The Hartford](https://www.thehartford.com/insights-center/home/home-maintenance-guide) recommends monthly smoke alarm tests, gutters twice a year and a yearly dryer vent cleaning. It says to change air filters every 3 months, or monthly with pets.

## What other chore apps teach us

- **Backlogs drive people away.** One [Tody reviewer](https://appshunter.io/ios/app/595339588/reviews) described tasks piling up, a red bar, stress, then quitting. That’s why this app shows today only.
- **A daily list matched to you works.** [Sweepy](https://sweepy.com/) builds each day’s list around how much you can do. Your daily limit does this with one number.
- **Voice and sharing are often missing.** An [Android Authority review](https://www.androidauthority.com/google-tasks-alternative-chores-3501415) of Clean As Duck wished for voice entry, syncing and shared chores.
- **Fixed days matter.** [Tody users](https://justuseapp.com/en/app/595339588/tody/reviews) asked for chores tied to a weekday, a search box and one tap to finish the same job in several rooms.

**Ideas to add after the first version**

| Idea | Why it helps |
| --- | --- |
| Away mode | Pauses everything for a trip, then eases back in instead of piling up |
| Light day | One tap drops today to a single chore |
| Pets question in setup | Raises vacuuming and air filter changes |
| Do a room together | Groups chores from the same room on the same day |
| Phone reminder | One notification at a time you choose, never more |
| History | Shows when each chore was last done |
| Outdoor and seasonal packs | Yard, patio, pool and holiday lists you can switch on |
| Supplies note | “We’re out of dishwasher tabs” from a chore’s card |

## Sprints

Each sprint ends with something you can use, tested on a wall-size screen and a phone. Sprint 0 is finished.

### Sprint 0: Foundation (done)

- [x] Planner: daily limit, postponing, trash day, 7-day plan and undo
- [x] Starter chores for every room type
- [x] Server: saved data, household PIN, live updates and photo storage
- [x] Automatic tests, including a simulated year of chores

### Sprint 1: Touch dashboard

- [x] Header, with Add task and Settings at the top right
- [x] Cards that fill the screen for 1 to 12 chores, wall and phone
- [x] Tap for Done or Do tomorrow, green fade, Undo
- [x] “No more chores today” background
- [x] PIN sign-in screen, and live updates between devices

**Finished when** four chores can be cleared one by one, each in under 3 seconds.

Local Sprint 1 work is in place for iPad and iPhone browser checks: text-forward cards, version-checked undo, PIN screen, live updates, and shape-sensitive Done / Do tomorrow choices. Settings is a sectioned screen. The local Sprint 2 setup wizard can create a new home on this computer. Real-device and home-screen checks are still open. Full iPad acceptance is not marked.

### Sprint 2: Setup and first launch

- [x] Room selection by type, room details, trash day and daily limit
- [x] Live preview of the chores each room adds
- [x] Configure the GitHub remote
- [ ] Verify Railway service, storage volume and PIN

**Finished when** a new home can be set up on the live site and survives a redeploy.

The local setup wizard is in place: room questions, live preview, trash day and daily limit. The configured remote points to `RichardGarza/home-chore-dashboard`.

### Sprint 3: Tasks and settings

- [x] Add task with voice and the nine schedules
- [x] Edit, reschedule and remove any task
- [x] 7-day plan, rooms, trash day and daily limit

**Finished when** a spoken task can be added in two taps after the name.

Local Sprint 3 screens are in the main project: Add task with keyboard fallback and a speech button when the browser supports it, task rename/reschedule/remove, rooms, trash day, and a daily limit of 1 to 12. After the name, adding takes a schedule tap and an Add task tap. Settings save automatically. Photos are available. People remains a later-sprint placeholder. The 16-tile layout was not adopted. Spoken-task and real-device acceptance are still open. Nothing new was pushed.

### Sprint 4: Photo frame

- [ ] Pick a folder on the wall screen, and remember it after a restart (not built: the main screen is now an iPad, which can’t open folders. Upload covers it)
- [x] Upload from phones, shrunk before sending
- [x] A new photo each day, and full-screen frame mode when chores are done

**Finished when** clearing the last card leaves only the photo. Done locally with synthetic photos; still to try on a real iPhone and iPad.

### Sprint 5: People and options

- [x] Sharing switch, up to 5 names, assignment on each task
- [x] Names on dashboard cards
- [x] Time estimates and one-tap mode

Done December 22, 2026. Sharing, time estimates and one-tap mode all start off. Names show as a chip at the top right of each card. Assign a person or change minutes in Tasks or in Add task.

### Sprint 6: Wall and phone polish

- [x] Add to Home Screen on phones
- [x] Keep the wall screen awake, open full screen when the computer starts
- [x] Keep working through a short internet outage, then catch up
- [x] Dimming at night, and a check against screen burn-in
- [x] Backup and restore

Done December 22, 2026, checked in headless Chrome. Still to try on the real iPad and iPhone.

- **Home Screen:** PNG icons (iOS ignores SVG ones), including a maskable icon for Android. Settings explains how to add it when the app isn't already running from the Home Screen.
- **Awake and full screen:** "Keep the screen awake" (This screen only) holds a screen wake lock while the app is open. iPadOS 18.4 or later supports it from the Home Screen. Otherwise, set Auto-Lock to Never. The main screen is now an iPad, so "open when the computer starts" means opening the Home Screen app. Guided Access (Settings › Accessibility) keeps it there.
- **Outages:** a service worker keeps the screens, and the last chores each device saw, so the app opens offline. Chores finished or pushed off offline stay that way on that screen, show "Offline · N to send", and are sent when the connection returns. Anything from an earlier day, or already changed on another device, is dropped. Undo works offline too. The checklist, adding tasks and settings still need a connection.
- **Night and burn-in:** "Dim at night" darkens one screen between the hours you pick, and a touch brightens it for a minute. On wall-size screens the header and cards drift by up to 2 pixels every 5 minutes. Standard iPads have LCD screens that don't burn in. The drift covers OLED iPad Pros.
- **Backup:** Settings › Backup downloads one JSON file, with or without photos. Restore checks the file first, keeps the current home on the volume as `home.before-restore-<time>.json`, and never deletes photo files.

## How it’s built

One small Node server runs the whole app, with no outside packages and no build step. Automatic deployments depend on the Railway service settings.

| Part | Choice | Reason |
| --- | --- | --- |
| Screens | Plain HTML, CSS and JavaScript | Fast to load, simple to change |
| Data | One file on a Railway volume | A single home needs no database |
| Sync | Live updates from the server | A chore finished on a phone leaves the wall right away |
| Sign-in | One household PIN, remembered per device | The address is public, so chores and photos need a lock |
| Voice | The browser’s speech recognition | Falls back to the keyboard’s own microphone |

**Things to watch**

- **The volume is required.** Without it, the API returns 503 and nothing is saved to ephemeral storage. A [new volume](https://docs.railway.com/volumes/reference.md) starts at 0.5 GB on Railway’s Free and Trial plans.
- **Folder photos need Chrome or Edge.** [Safari and Firefox don’t support it](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access). Chrome can [remember the permission](https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api?hl=en), but may ask again after a restart.
- **iPhone photos in HEIC format** won’t show from a folder in Chrome. Uploading from the phone converts them.
- **Voice needs permission** for the microphone, and some browsers send speech to an online service.

## Open questions

Each has a default, so none of them holds up Sprint 1.

1. **What will the wall screen be?** The current target is a full-screen iPad, with an iPhone for use on the go.
2. **Should daily chores, like dishes, be allowed?** Default: no. They would use up the daily limit every day.
3. **Does a postponed chore count toward tomorrow’s limit?** Default: yes, so tomorrow never goes over.
4. **When only one card is left, should one touch finish it?** Default: no, it still offers Done or Do tomorrow. One-tap mode changes that for every card.
5. **Should trash show on pickup day or the evening before?** Default: on the day you pick.
6. **One photo all day, or a slideshow once chores are done?** Default: one photo a day.
7. **Should setup ask about pets?** Default: not in the first version.
8. **With several people, should each phone show only its owner’s chores?** Default: every device shows everyone’s.
9. **Should the daily maximum stay 12, or rise to 16?** Under review only. Default: keep 12 until the owner decides. The 16-tile layout was not adopted.
