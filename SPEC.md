# Chores v1 — Spec

Chores is a task list for the two members of one household: recurring maintenance (yearly: Hebeanlage putzen; every few months: Waschmaschine entfusseln), weekly tasks and one-off to-dos. The goal is to not forget things. It is not a fairness tracker.

It runs as a Home Assistant add-on, shown as a sidebar panel via Ingress and mainly used in the Home Assistant app on the phone. Vocabulary follows `GLOSSARY.md`. All code is English, the UI is German (`CLAUDE.md`).

> **Status of the decisions.** Tickets 01 and 02 were decided with the user. Tickets 03–07 and the map's "Not yet specified" items were **decided provisionally by the agent** on 2026-12-24 so that v1 could be built in one go. They are marked _(provisional)_ below and are meant to be challenged.

## Members

- A household has exactly two **members**. On the first start the app asks for both names ("Wer wohnt hier?"). Names can be changed later; members cannot be added or removed.
- There is no login and no Home Assistant user. Each device picks its **active member** ("Wer bist du?"), remembers the choice in the browser, and can switch at any time.
- Each member has a fixed colour (first member, second member) that marks their tasks and their entries in the history.

## Tasks

A **task** carries _(provisional, ticket 05)_:

| Field | Notes |
|---|---|
| Title | Required, up to 120 characters. |
| Note | Optional how-to text ("Filter unten links aufschrauben"), up to 2000 characters. |
| Room | Optional. One of the household's **rooms** (UI: _Bereich_): seeded with Küche, Bad, Wohnzimmer, Schlafzimmer, Keller, Garten; the list can be edited. |
| Kind | **Recurring** (_wiederkehrend_) or **one-off** (_einmalig_). |
| Interval | Recurring only: every N days, weeks, months or years. The editor offers presets (wöchentlich, alle 2 Wochen, monatlich, alle 3 Monate, halbjährlich, jährlich) and a custom count and unit. |
| Schedule | Recurring only, see "Falling due". |
| Due date | Required for a recurring task (the first time it is due; defaults to today). Optional for a one-off task: without one it is due "irgendwann". |
| Visibility | **Shared** (_gemeinsam_) or **personal** (_nur für mich_). |
| Assignee | A member, or for a shared task also "Egal wer" (either member). |
| Remind | Whether a reminder goes out when the task falls due. On by default. |

The history of completions (when, by whom) is kept for every task.

### Assignment _(provisional, ticket 04)_

- A shared task is assigned to one member or to either ("Egal wer"). A personal task always has an assignee, by default the member who creates it; it may also be created for the other member.
- Any member can complete any task they can see. The history records who did it, which is the active member of the device, not the assignee.
- A recurring task keeps its assignee for every occurrence. There is no rotation.

### Visibility

- By default a member sees all shared tasks and their own personal tasks.
- The other member's personal tasks are hidden by default and shown with a checkbox ("Auch Annas Aufgaben zeigen"). This is for clarity, not privacy; the server sends all tasks to both.
- The start screen can be narrowed to "Meine": tasks assigned to the active member or to either.

### Falling due _(provisional, ticket 03)_

- Everything is due on a **calendar day**, never at a time of day. "Today" is the day in the household's time zone.
- A task whose due date has passed is **overdue** and stays overdue until it is done, skipped or postponed. Nothing expires by itself.
- A recurring task has one open occurrence at a time. Completing it moves the due date on, according to its **schedule**:
  - **After completion** (_ab Erledigung_, the default): the next due date is one interval after the day it was done. Right for maintenance: the Hebeanlage was cleaned on 10 May, so it is due again on 10 May next year, however late that was.
  - **Fixed** (_fester Termin_): due dates lie on a fixed grid, one interval apart, counted from the first due date ("jeden Montag", "jeden 1. März"). The next due date is the first grid date after both the day it was done and the day it was scheduled for (the due date before any postponing). So three missed Mondays don't pile up, and a task done on Sunday for Monday is next due the Monday after. A monthly grid on the 31st uses the last day of shorter months and returns to the 31st.
- **Completing on another day:** a task can be recorded as done on an earlier day ("gestern", or a date), never on a future one.
- **Skip** (_Überspringen_, recurring only): moves on to the next occurrence as if the task had been done today or, when it is not due yet, on its due date, so skipping never brings a task forward. It is recorded in the history as skipped, not done.
- **Postpone** (_Verschieben_): gives the open occurrence a new due date (morgen, in 3 Tagen, in einer Woche, or a date). The schedule is untouched: a fixed task returns to its grid afterwards, also when it was pulled forward (moved from the 31st to the 27th and done then, it is next due on the 31st of the following month). Right afterwards it can be taken back ("Rückgängig"), also to a date that has passed.
- **Editing** the due date, interval or schedule in the editor restarts the schedule from the new due date.
- Completing a **one-off** task closes it: it leaves the lists and stays in the history.
- **Undo:** the latest history entry of a task can be taken back. That removes the entry and restores the due date the occurrence had (a closed one-off task is open again). It is only possible while the task still has the due date the entry gave it (a one-off task: is still closed), not after the due date was edited or postponed.
- **Delete** removes a task from all lists but keeps its history. Right after deleting it can be brought back ("Rückgängig").

The exact rules are `chores/shared/schedule.ts` with its tests.

## Reminders _(provisional, ticket 07)_

- Each member links **one phone** in the settings, picked from the phones Home Assistant can push to (the `notify.mobile_app_*` actions). A "Test senden" button sends a test notification.
- From the **reminder time** on (one household setting, default 08:00), each member with a linked phone has **one card** on the lock screen with everything that is due for them: open tasks due today or earlier, with `remind` on, assigned to them or to either member. The card is a Live Activity of the companion app (`live_update`): neither a tap nor "clear all" removes it, only swiping away that very card. _(Decided with the user on 2026-12-26; both use iPhones.)_
- The card follows what gets done, without a sound, within a minute. When nothing is left it is removed, at any time of day.
- As long as something is open, the card **comes back every 3 hours** with a sound, swiped away or not, but not from 21:00 on. The next morning it comes back at the reminder time.
- A task that newly falls due after that (added or moved to today) brings the card back at once, also after 21:00. The app waits until none of the new tasks has been changed for three minutes, so a burst of new tasks (setting the app up, planning the day) makes one sound rather than a dozen. A postponed occurrence has a new due date and counts as new on that day.
- Before the reminder time nothing is sent; the card can only be removed.
- "Comes back" means the old card is ended and a new one is started under a new `tag`. An update isn't enough: iOS ends a card after 8 hours at most, and Home Assistant may not hear of that or of a swipe, and would go on updating a card that is gone. It never tells the app either, so a card that was swiped away can also reappear when a task on it is done.
- If the app was not running at the reminder time, or a member links their phone later, the card goes out as soon as that is the case. When a member links another phone or unlinks theirs, the card is removed from the old one.
- Live Activities need iOS 17.2 and Home Assistant 2026.7. Anything older shows an ordinary notification.
- Tapping the card opens the Chores panel (not a specific task).
- If Home Assistant no longer knows a linked phone (HTTP 400), the link is marked as broken and the settings ask to link it again. Other failures are retried later the same day.
- A 400 only counts as a broken link when Home Assistant reports that it is running (`state` in its config); while it is still starting, it is a failure like any other and is retried.
- Wording: title `Zu erledigen`, in the corner the number of tasks, below it the titles, at most four and then `und 3 weitere`. With overdue tasks there are two lines: `Überfällig: …` and `Heute: …`.

## Screens

Phone first; a bottom tab bar with three areas and the settings behind the member's avatar in the header. German UI, light and dark following the device.

A wider window (a tablet, the desktop browser) shows the same screens laid out for its width:

- From 720 px the tabs, "Neue Aufgabe" and the avatar with the member's name stand in a bar at the top instead of the tab bar and the "+". The bar, the title and the page share one width, so everything lines up on every tab. Where the bar is too narrow for all its words, they give way in turn: the name, the app's name, the words of "Neue Aufgabe".
- From 900 px a page has two columns. _Fällig_: what is due now (Überfällig, Heute) on the left, what comes later on the right. _Alle_: the rooms, down the left column and then the right one, split where the two are most alike in height. _Verlauf_: one line per entry.
- A page is laid out by the width of the window alone, never by what is on it: a search that finds less, or a filter, must not move the title or the field being typed in. A room keeps its column while it has tasks.
- The task sheet, the editor and the settings open as dialogs over the page (editor and settings from 720 × 480 px); the avatar's menu drops from the avatar.
- With a keyboard, Page Up/Down scroll the page, Escape closes what lies on top, and Ctrl+Z takes back what a toast offers to take back.

1. **Setup** ("Wer wohnt hier?") on the very first start, then **"Wer bist du?"** on every device that has not picked a member.
2. **Start screen** (tab _Fällig_): what to do now and soon. Groups: Überfällig, Heute, Diese Woche (the next 7 days), Später (collapsed), Irgendwann (one-off tasks without a date). Each row has a large tick to complete, the title, when it is due, the interval, the room and the assignee. An overdue task and one due today also have a button "Morgen" that postpones it to tomorrow with one tap; the reminder's card can't have buttons, but a tap on it leads here. Filter: Alle / Meine, and the checkbox for the other member's personal tasks. Completing shows a toast with "Rückgängig". A "+" button adds a task. When there are no tasks at all, the screen offers **suggestions** (typical maintenance tasks) to start from; afterwards they stay available in a folded group at the end of the list until the member dismisses them.
3. **Task sheet** (tap a row): note, due date, interval, assignee, last time done, the task's history, and the actions Erledigt, Erledigt am …, Verschieben, Überspringen, Bearbeiten, Löschen.
4. **Editor** (new and edit): all fields from "Tasks", with validation messages in German.
5. **All tasks** (tab _Alle_): every open task grouped by room, with interval, next due date and when it was last done. A search field.
6. **History** (tab _Verlauf_): what was done, newest first, grouped by day, with who did it and "Rückgängig" where it still applies.
7. **Settings**: active member switch, the members' names and phones (with test notification and the broken-link hint), reminder time, rooms (add, rename, delete), version.

Two phones stay in step by re-reading the state every 15 seconds while the app is visible and whenever it comes back to the foreground.

## Architecture

Same shape as the sister project Food Planner (`../food-planner/food_planner/`).

| Place | Content |
|---|---|
| `repository.yaml` | Registers the repository with Home Assistant as an add-on repository. |
| `chores/config.yaml`, `chores/Dockerfile` | The add-on: Ingress on port 8099, `homeassistant_api: true`, `backup: cold`. |
| `chores/shared/` | Types of the API (`api.ts`) and the pure date and schedule logic, used by server and page. |
| `chores/server/` | Node 24 server on built-ins only (`node:http`, `node:sqlite`), run directly from TypeScript. `schema.sql` is the whole schema. |
| `chores/web/` | The page: React and Vite, built into `web/dist` and served by the server. |

- **Runtime (ticket 01):** Node.js 24 with built-in type stripping and SQLite through `node:sqlite` (`DatabaseSync`). The server has no npm dependencies. TypeScript that needs transpiling (enums, parameter properties, namespaces) is not allowed; `erasableSyntaxOnly` enforces it.
- **Data:** `/data/chores.db` in production, `chores/data/dev.db` in development (`CHORES_DB` overrides). `/data` is part of Home Assistant backups; `backup: cold` stops the add-on for the copy.
- **Access:** no `ports` entry, Ingress only. In production the server only answers the ingress proxy (`CHORES_TRUSTED_PROXY=172.30.32.2`).
- **Home Assistant (ticket 02):** `http://supervisor/core/api` with `SUPERVISOR_TOKEN`; in development `HA_API_URL` and `HA_TOKEN` stand in. The token never reaches the page.
- **Time zone:** the `TZ` variable the Supervisor sets; if it is missing, the `time_zone` of Home Assistant's config; otherwise the machine's zone.
- **Writes** are small per-action endpoints. Completing, skipping and postponing carry the due date and the latest history entry the page was showing, so the same occurrence is never completed twice from two phones (409 instead). Saving the editor sends only the fields the member changed, so an edit keeps whatever the other phone did to the rest of the task meanwhile.

### API

All paths are relative (`api/state`), because behind Ingress the app lives under a prefix only known at runtime. Bodies and answers are JSON; the types are in `chores/shared/api.ts`. Errors answer `{ error }` in German; 422 adds `fields`, 409 adds `state`.

| Endpoint | Body | Answer |
|---|---|---|
| `GET api/health` | | `{ ok: true }` |
| `GET api/state` | | `State` |
| `POST api/setup` | `SetupInput` | `State`. 409 once members exist. |
| `PATCH api/members/:id` | `MemberInput` | `State` |
| `GET api/phones` | | `Phone[]`. 503 without Home Assistant. |
| `POST api/members/:id/test-notification` | | `{ ok: true }`. 422 without a linked phone, 409 (with `state`) when the link is broken. |
| `PUT api/settings` | `Settings` | `State` |
| `POST api/rooms` | `RoomInput` | `State` |
| `PATCH api/rooms/:id` | `RoomInput` | `State` |
| `DELETE api/rooms/:id` | | `State`. Its tasks lose their room. |
| `POST api/tasks` | `TaskInput` | `State` |
| `PATCH api/tasks/:id` | `TaskUpdate` | `State` |
| `DELETE api/tasks/:id` | | `State` |
| `POST api/tasks/:id/restore` | | `State` |
| `POST api/tasks/:id/complete` | `CompleteInput` | `CompleteResult` |
| `POST api/tasks/:id/skip` | `CompleteInput` | `CompleteResult`. Recurring tasks only. |
| `POST api/tasks/:id/postpone` | `PostponeInput` | `State` |
| `GET api/tasks/:id/history` | | `Completion[]`, newest first |
| `GET api/history?before=<id>&limit=<n>` | | `HistoryPage` |
| `DELETE api/completions/:id` | | `State`. 409 unless it is the task's latest entry and the task is unchanged since (see "Undo"). |

## Install and update _(provisional)_

Like the sister projects: this repository is an add-on repository. In Home Assistant, add its URL under _Einstellungen → Apps → App installieren → ⋮ → Repositories_, install **Chores** and start it; Home Assistant builds the image on the device. A new version is released by raising `version` in `chores/config.yaml` and pushing; `/data` survives updates.

## Out of scope for v1

- Statistics and fairness tracking, automatic rotation of assignees, more than two members.
- Login, privacy between the members, Home Assistant user accounts.
- Several reminders per task, a reminder time per task or per member, and sparing a member the notification for a task they have just entered themselves.
- Opening a specific task from a notification.
- Pausing a task, sub-tasks, attachments.
