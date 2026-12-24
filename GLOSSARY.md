# Chores

A household task list for two people: recurring maintenance and everyday to-dos, assigned to whoever does them.

## Language

### Household

**Member**:
One of the two people sharing the household.
_Avoid_: User, account, person

**Active member** (UI: _Wer bist du?_):
The member a device currently acts as, picked on that device and switchable at any time.
_Avoid_: Logged-in user, profile, current user

### Tasks

**Task** (UI: _Aufgabe_):
Something a member should do, either once or on a repeating interval.
_Avoid_: Chore, todo, job

**Recurring task** (UI: _wiederkehrend_):
A task that falls due again after each completion, on an interval from weekly up to yearly.
_Avoid_: Repeating task, routine

**One-off task** (UI: _einmalig_):
A task that is done once and then finished.
_Avoid_: Single task, ad-hoc task

**Assignee** (UI: _zugewiesen an_):
The member a task is assigned to. A shared task may also be assigned to either member (UI: _Egal wer_).
_Avoid_: Owner, responsible

**Room** (UI: _Bereich_):
Where in the household a task belongs, such as Küche or Keller. Optional, and the household edits the list.
_Avoid_: Category, tag, area

**Note** (UI: _Notiz_):
How-to details kept on a task, such as where the filter sits.
_Avoid_: Description, comment

### Falling due

**Interval** (UI: _Intervall_):
How often a recurring task repeats: every N days, weeks, months or years.
_Avoid_: Frequency, period, cycle

**Schedule** (UI: _ab Erledigung_ / _fester Termin_):
How a recurring task's next due date follows from a completion: one interval after the day it was done, or on fixed dates one interval apart.
_Avoid_: Mode, recurrence type

**Due date** (UI: _fällig am_):
The calendar day a task's open occurrence is due. Never a time of day.
_Avoid_: Deadline, date

**Occurrence**:
One round of a recurring task, from falling due to being done or skipped. A recurring task has one open occurrence at a time.
_Avoid_: Instance, run

**Overdue** (UI: _überfällig_):
A task whose due date has passed and that is still open.
_Avoid_: Late, expired

**Completion** (UI: _erledigt_):
The record that a member did a task on a day. The task's history is its completions and skips.
_Avoid_: Check-off, log entry

**Skip** (UI: _Überspringen_):
Moving a recurring task on to its next occurrence without doing it. Recorded in the history as skipped.
_Avoid_: Dismiss, ignore

**Postpone** (UI: _Verschieben_):
Giving the open occurrence a new due date without changing the schedule.
_Avoid_: Snooze, delay

### Reminders

**Reminder** (UI: _Erinnerung_):
The push notification that tells a member which tasks newly fall due for them: one in the morning at the reminder time, and another a few minutes after something is added for the same day.
_Avoid_: Alert, alarm, notification (for the concept)

**Linked phone** (UI: _Handy für Erinnerungen_):
The phone, known to Home Assistant through its companion app, that receives a member's reminders.
_Avoid_: Device, notify target

### Visibility

**Shared task** (UI: _gemeinsam_):
A task that concerns both members, so both see it by default.
_Avoid_: Common task, household task

**Personal task** (UI: _nur für mich_):
A task that concerns only its member and is hidden from the other member by default.
_Avoid_: Private task
