# Chores — Conventions

## Language

- **All code is English**: identifiers, type names, enum/string-literal values (`"weekly"`, `"done"`), CSS class names, database schema, comments, and commit messages.
- **The app UI is German**: labels, placeholders, buttons, toasts, and validation messages shown to the user stay German (e.g. `"Aufgabe erledigt"`, `"Name fehlt."`).
- Seed data that users see (rooms like `Küche`, intervals like `wöchentlich`) is German too — it is content, not code.

## Agent skills

### Issue tracker

Issues live as markdown files under `.scratch/<feature>/issues/`; the wayfinder map is `WAYFINDER.md` with tickets in `wayfinder/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five canonical roles, unrenamed. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
