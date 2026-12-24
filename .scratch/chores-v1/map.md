# Chores v1

Type: wayfinder:map
Status: open

## Destination

`SPEC.md` at the repo root describes Chores v1 completely enough that building can start with nothing left to decide. The build itself is a separate step after this map, not part of it.

## Notes

- **Domain:** a task list for the two members of one household: recurring maintenance (yearly: Hebeanlage putzen; occasional: Waschmaschine entfusseln, Geschirrspüler putzen), weekly tasks and one-off to-dos. Vocabulary lives in `GLOSSARY.md`; use its terms.
- **Settled while charting** (standing decisions, not tickets):
  - Tasks are recurring (weekly up to yearly) or one-off, each with an assignee.
  - Tasks are shared (both see them by default) or personal (hidden from the other member by default). This is for clarity, not privacy: the household keeps no secrets.
  - The app is a Home Assistant add-on shown as a sidebar panel via Ingress, mainly used in the Home Assistant app on the phone. The reference is the sister project's add-on at `../japanese-trainer/japanisch_trainer/` (`config.yaml`, `DOCS.md`). Data lives in `/data`, so it is part of Home Assistant backups.
  - Server and UI are both TypeScript, with no Python and no plain JavaScript.
  - No Home Assistant users: each device picks its active member ("Wer bist du?"), like Japanisch Trainer's profile picker, and can switch any time.
  - v1 has simple reminders: one push notification to the assignee when a task falls due. Configurable times and multiple reminders come later.
- **Skills:** grilling tickets call `grilling` and `domain-modeling`. Ask the user **one question per message, in German**. The map and tickets are written in English; the UI is German (see `CLAUDE.md`).

## Decisions so far

<!-- the index: one line per closed ticket, enough to judge relevance, then zoom the link for the detail the ticket holds -->

- [Pick the TypeScript runtime and storage for the add-on](issues/01-pick-the-typescript-runtime-and-storage.md): **Node.js LTS + SQLite via `node:sqlite`**. Runs TypeScript without a build step on the server and needs a cold backup (or a snapshot step) for the SQLite file.
- [Find how an add-on pushes a notification to one phone](issues/02-find-how-an-add-on-pushes-to-one-phone.md): `homeassistant_api` + Supervisor token, then call `notify.mobile_app_<device>`. Phones are listed via `/api/services`, and a tap opens the add-on panel (not a specific task).

## Built ahead of the map (2026-12-24)

The user asked for v1 to be built in one go before the open tickets were grilled. The agent wrote [`SPEC.md`](../../SPEC.md) and the app in `chores/` against provisional answers to tickets 03 to 07 and to the items below. Each of those tickets carries its provisional answer as a comment and stays open until the user confirms or changes it; changing an answer means changing the spec and the app.

## Not yet specified

- **Seed tasks:** whether v1 ships with a starter list of typical maintenance tasks to pick from, and which ones. Depends on what a task carries.
- **Install and update:** how the add-on is distributed (own add-on repository like Japanisch Trainer's GitHub URL?), versioned and updated on the Pi.
- **Editing flows:** changing, deleting and undoing a completion of a task; likely surfaces from the start-screen prototype.
- **Writing the spec:** assembling `SPEC.md` from the closed tickets once the frontier is empty.

## Out of scope

- Statistics on who does how much, and fairness tracking. Not asked for; the goal is to not forget things.
- Automatic rotation of assignees between members.
- More than two members.
- Real privacy or login, including Home Assistant user accounts. Ruled out because the household keeps no secrets and picking the member per device is enough.
