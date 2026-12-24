# Decide when a recurring task falls due again

Type: wayfinder:grilling
Status: open
Assignee:
Blocked by:
Map: [Chores v1](../map.md)

## Question

When is a recurring task due next? Is the interval counted from the day it was last completed (cleaned the Hebeanlage on 10 May, so it is due again around 10 May next year), or from a fixed calendar slot (always in March, always on Mondays), or a choice per task? What does "due" mean for a yearly task: a day, a week, a month? What happens while a task is overdue, and can a member skip or postpone one occurrence?

## Comments

### Provisional answer (2026-12-24)

Not grilled yet. The user asked for v1 to be built in one go, so the agent picked an answer to build against. It is recorded in [`SPEC.md`](../../../SPEC.md) and marked _(provisional)_ there. This ticket stays open until the user confirms or changes it.

- Everything is due on a calendar day. An overdue task stays overdue until it is done, skipped or postponed.
- Each recurring task chooses its schedule: **after completion** (default; one interval after the day it was done) or **fixed** (a grid of dates one interval apart; missed dates don't pile up).
- Intervals are every N days, weeks, months or years.
- A member can skip an occurrence (recorded as skipped) or postpone it to another day.
- See SPEC "Falling due"; the rules are `chores/shared/schedule.ts` and its tests.
