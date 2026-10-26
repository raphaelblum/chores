# Issue tracker: Local Markdown

Issues and specs (you may know a spec as a PRD) for this repo live as markdown
files in `.scratch/`.

## Conventions

- One feature per directory: `.scratch/<feature-slug>/`
- The spec is `.scratch/<feature-slug>/spec.md`. The product-wide spec is `SPEC.md` at the repo root.
- Implementation issues are one file per ticket at
  `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01` — never a
  single combined tickets file
- Triage state is recorded as a `Status:` line near the top of each issue file
  (see `triage-labels.md` for the role strings)
- Comments and conversation history append to the bottom of the file under a
  `## Comments` heading
- Issue files are committed, not gitignored

## When a skill says "publish to the issue tracker"

Create a new file under `.scratch/<feature-slug>/` (creating the directory if needed).

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the
issue number directly.

## Wayfinding operations

The tracker has no native labels, assignees or blocking, so a wayfinder map and its tickets carry them as header lines under the title:

- **Map:** `.scratch/<effort>/map.md`, with `Type: wayfinder:map`.
- **Ticket:** a child issue at `.scratch/<effort>/issues/<NN>-<slug>.md`, with these header lines:
  - `Type: wayfinder:<research|prototype|grilling|task>`
  - `Status: open` or `Status: closed`. Wayfinder tickets never take a triage role.
  - `Assignee:` names whoever claimed it. Leave it empty while unclaimed.
  - `Blocked by:` lists links to the tickets it waits on.
  - `Map:` links back to the map.
- **Claim:** set `Assignee:` before any work, and commit so concurrent sessions see it.
- **Resolve:** add the answer under `## Comments` (`### Resolution`), set `Status: closed`, and add a line to the map's Decisions so far.
- **Frontier:** tickets that are `Status: open`, have an empty `Assignee:`, and whose `Blocked by:` targets are all `Status: closed`.
- **Research findings** live on a throwaway `research/<name>` branch that is pushed and never merged. The ticket links to it under `## Comments`.
