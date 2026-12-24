# Prototype the start screen

Type: wayfinder:prototype
Status: open
Assignee:
Blocked by: [Decide when a recurring task falls due again](03-decide-when-a-recurring-task-falls-due-again.md), [Decide the assignment rules](04-decide-the-assignment-rules.md)
Map: [Chores v1](../map.md)

## Question

What does a member see when opening Chores on the phone in the Home Assistant app? How are overdue, due-soon and later tasks grouped; how do "mine", "shared" and the other member's personal tasks (toggled on with a checkbox) show; and how does a member complete a task and add a new one? Build a rough, clickable mobile prototype to react to.

## Comments

### Provisional answer (2026-12-24)

No separate prototype was built. The user asked for v1 to be built in one go, so the start screen exists as the real app (`chores/web/`), described in [`SPEC.md`](../../../SPEC.md) "Screens". This ticket stays open until the user has reacted to it.

- Groups: Überfällig, Heute, Diese Woche, Später (collapsed), Irgendwann.
- Filter Alle / Meine, and a checkbox for the other member's personal tasks.
- A tick completes a task (toast with "Rückgängig"); a "+" button adds one; tapping a row opens the task sheet.
