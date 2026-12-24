# Decide the assignment rules

Type: wayfinder:grilling
Status: open
Assignee:
Blocked by:
Map: [Chores v1](../map.md)

## Question

How does assignment work? Must every task have an assignee, or can a shared task be open to "einer von uns"? Can the other member complete a task assigned to someone else, and if so, who counts as having done it? Does a recurring task keep its assignee for every occurrence? Can a personal task be created for the other member, or is a personal task always the creator's own?

## Comments

### Provisional answer (2026-12-24)

Not grilled yet. The user asked for v1 to be built in one go, so the agent picked an answer to build against. It is recorded in [`SPEC.md`](../../../SPEC.md) and marked _(provisional)_ there. This ticket stays open until the user confirms or changes it.

- A shared task is assigned to one member or to either ("Egal wer"). A personal task always has an assignee and may be created for the other member.
- Any member can complete any task they see; the history records the active member of the device as the one who did it.
- A recurring task keeps its assignee for every occurrence.
- See SPEC "Assignment" and "Visibility".
