# Decide what a task carries besides its name

Type: wayfinder:grilling
Status: open
Assignee:
Blocked by:
Map: [Chores v1](../map.md)

## Question

Besides a name, the recurring/one-off choice, the assignee and the shared/personal choice, what does a task carry in v1? Candidates: a room or category (Küche, Bad, Keller), a note with how-to details ("Filter unten links aufschrauben"), a due date for one-off tasks, and a history of past completions (when, by whom). Which of these are in v1, and which are cut?

## Comments

### Provisional answer (2026-12-24)

Not grilled yet. The user asked for v1 to be built in one go, so the agent picked an answer to build against. It is recorded in [`SPEC.md`](../../../SPEC.md) and marked _(provisional)_ there. This ticket stays open until the user confirms or changes it.

- In v1: title, note, room (seeded list, editable), kind, interval and schedule, due date (optional for a one-off task), visibility, assignee, a remind switch, and the history of completions (when, by whom).
- Cut: sub-tasks, attachments, pausing a task.
- See SPEC "Tasks".
