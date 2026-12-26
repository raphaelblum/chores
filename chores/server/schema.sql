-- The whole database schema. It runs on every start, so every statement has
-- to be safe to repeat; a change to an existing table needs a migration in
-- db.ts, counted in PRAGMA user_version.

PRAGMA foreign_keys = ON;

-- The two people of the household. `position` is 0 or 1 and decides the
-- member's colour; there is no third member.
CREATE TABLE IF NOT EXISTS members (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT    NOT NULL,
  position       INTEGER NOT NULL UNIQUE CHECK (position IN (0, 1)),
  -- The Home Assistant action that reaches this member's phone,
  -- `mobile_app_pixel_8`. NULL while no phone is linked.
  notify_service TEXT,
  -- Home Assistant answered that it doesn't know the action any more.
  notify_broken  INTEGER NOT NULL DEFAULT 0 CHECK (notify_broken IN (0, 1))
);

CREATE TABLE IF NOT EXISTS rooms (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  name     TEXT    NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tasks (
  -- AUTOINCREMENT so that an id is never given out twice: a phone that still
  -- shows a deleted task must not complete whichever task took over its id.
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  title          TEXT    NOT NULL,
  note           TEXT    NOT NULL DEFAULT '',
  room_id        INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  kind           TEXT    NOT NULL CHECK (kind IN ('recurring', 'one_off')),

  -- Recurring tasks only; all three are NULL for a one-off task.
  interval_count INTEGER CHECK (interval_count >= 1),
  interval_unit  TEXT    CHECK (interval_unit IN ('day', 'week', 'month', 'year')),
  schedule       TEXT    CHECK (schedule IN ('after_completion', 'fixed')),
  -- The first due date of the schedule; a fixed schedule counts its grid from
  -- here. Set to due_on when the task is created and whenever an edit restarts
  -- the schedule. Written for a one-off task as well, where it means nothing.
  anchor_on      TEXT,

  -- The day the open occurrence is due, YYYY-MM-DD. NULL only for a one-off
  -- task without a date.
  due_on         TEXT,
  -- The day the open occurrence was due before anyone postponed it; the next
  -- one is counted from here. Always the same as due_on for a one-off task.
  scheduled_on   TEXT,

  visibility     TEXT    NOT NULL CHECK (visibility IN ('shared', 'personal')),
  -- NULL means either member, which only a shared task can have.
  assignee_id    INTEGER REFERENCES members(id),
  remind         INTEGER NOT NULL DEFAULT 1 CHECK (remind IN (0, 1)),

  created_at     TEXT    NOT NULL,
  -- When anything last happened to the task, ISO timestamp in UTC. Every write
  -- sets it: a reminder waits until its tasks have been left alone for a while.
  changed_at     TEXT    NOT NULL,
  -- One-off tasks only: when it was done. A done one-off task is closed and
  -- lives on in the history.
  done_at        TEXT,
  -- Deleting only marks the task, so that it can be brought back and its
  -- history keeps its title.
  deleted_at     TEXT,

  CHECK ((kind = 'recurring') = (interval_count IS NOT NULL)),
  CHECK ((kind = 'recurring') = (interval_unit IS NOT NULL)),
  CHECK ((kind = 'recurring') = (schedule IS NOT NULL)),
  CHECK (kind = 'one_off'
         OR (due_on IS NOT NULL AND anchor_on IS NOT NULL AND scheduled_on IS NOT NULL)),
  CHECK (visibility = 'shared' OR assignee_id IS NOT NULL)
);

-- One row per time a task was done or one occurrence was skipped.
CREATE TABLE IF NOT EXISTS completions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id     INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  kind        TEXT    NOT NULL CHECK (kind IN ('done', 'skipped')),
  member_id   INTEGER REFERENCES members(id) ON DELETE SET NULL,
  -- The day it was done, in the household's time zone.
  done_on     TEXT    NOT NULL,
  -- When it was recorded, ISO timestamp in UTC.
  at          TEXT    NOT NULL,
  -- The due date the occurrence had, and the day it was scheduled for; taking
  -- the completion back restores both.
  prev_due_on       TEXT,
  prev_scheduled_on TEXT,
  -- The due date it gave the task; NULL for a one-off task, which it closed.
  -- It can only be taken back while the task is still due then.
  next_due_on TEXT
);

CREATE INDEX IF NOT EXISTS idx_completions_task ON completions(task_id, id);

-- Which reminder went to whom; a task that isn't in here yet makes the phone
-- ring at once instead of with the next repeat. The due date is part of the key, so a
-- postponed occurrence is a new one and reminds again, and a task that is
-- open to both members is tracked per member.
CREATE TABLE IF NOT EXISTS reminders (
  task_id   INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  due_on    TEXT    NOT NULL,
  sent_at   TEXT    NOT NULL,
  PRIMARY KEY (task_id, member_id, due_on)
);

-- The card with the due tasks that is on a member's phone, as far as the app
-- knows: the phone doesn't tell when it is swiped away. No row, no card.
CREATE TABLE IF NOT EXISTS cards (
  member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  -- The phone it was sent to; the member may have linked another one since.
  service   TEXT    NOT NULL,
  -- What Home Assistant updates and removes it by.
  tag       TEXT    NOT NULL,
  message   TEXT    NOT NULL,
  -- When it was last sent as a new card, ISO timestamp in UTC; the repeat
  -- counts from here.
  sent_at   TEXT    NOT NULL
);

-- Single values: `reminder_time` (HH:MM) and `rooms_seeded` (set once the
-- starting rooms were created, so that deleted ones don't come back).
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
