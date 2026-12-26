# Decide when a reminder fires and which phone gets it

Type: wayfinder:grilling
Status: open
Assignee:
Blocked by: [Find how an add-on pushes a notification to one phone](02-find-how-an-add-on-pushes-to-one-phone.md), [Decide when a recurring task falls due again](03-decide-when-a-recurring-task-falls-due-again.md)
Map: [Chores v1](../map.md)

## Question

v1 sends one push notification to the assignee when a task falls due. At what time of day does it fire, does it repeat while the task stays overdue, and what happens for a task open to both members? How is each member linked to their phone (picked in the app, configured in the add-on options)? What does the notification say, and does tapping it open the task?

## Comments

### Provisional answer (2026-12-24)

Not grilled yet. The user asked for v1 to be built in one go, so the agent picked an answer to build against. It is recorded in [`SPEC.md`](../../../SPEC.md) and marked _(provisional)_ there. This ticket stays open until the user confirms or changes it.

- One notification per member in the morning at the reminder time (a household setting, default 08:00), listing the tasks that newly fall due for them. A task added or moved to today later in the day is announced a few minutes later, bursts bundled into one notification. A task open to either member goes to both.
- Each occurrence is announced once; an overdue task is not announced again, a notification only counts what is still overdue.
- Each member links one phone in the app's settings (from Home Assistant's `notify.mobile_app_*` actions), with a test button.
- Tapping opens the Chores panel, not the task.
- See SPEC "Reminders".

### Changed with the user (2026-12-26)

The user wants a reminder that stays until the task is done and only goes away when it is deliberately swiped away; both phones are iPhones. One card per member (a Live Activity) replaces the single announcement: it follows what gets done, and comes back every 3 hours until 21:00 while something is open. The rest of the provisional answer stands. See SPEC "Reminders".
