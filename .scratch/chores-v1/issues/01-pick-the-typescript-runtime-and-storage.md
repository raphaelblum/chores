# Pick the TypeScript runtime and storage for the add-on

Type: wayfinder:research
Status: closed
Assignee:
Blocked by:
Map: [Chores v1](../map.md)

## Question

Which TypeScript runtime, server setup and storage should the Chores Home Assistant add-on use? The add-on is served via Ingress as a sidebar panel on a Raspberry Pi (aarch64), and both server and UI are TypeScript. Compare Node.js, Bun and Deno on Home Assistant add-on base images: image size, aarch64 support, how TypeScript gets built or run, and what a minimal HTTP server plus static UI looks like in each. For storage, compare SQLite with a JSON file in `/data` for a two-member task list with completion history: concurrent writes from two phones, backups, and migrations. Use `../japanese-trainer/japanisch_trainer/` as the reference for the add-on shape (`config.yaml`, Ingress, `/data`).

## Comments

### Resolution

Findings are on the throwaway branch [`research/typescript-runtime-and-storage`](https://github.com/raphaelblum/chores/blob/research/typescript-runtime-and-storage/.scratch/chores-v1/research/typescript-runtime-and-storage.md), which is never merged.

- **Runtime: Node.js LTS (recommended).** It is the only one of the three in Alpine's main repo, so it works on the HA base image or `node:<lts>-alpine`. Built-in type stripping runs `node server.ts` without a build step. The UI still needs `tsc` or esbuild. Node 26 becomes active LTS on 2026-10-28, so prefer it if the build starts after that.
- **Bun** is the strong alternative (TypeScript, bundler and SQLite in one binary), but Alpine doesn't package it and it is unconfirmed on a Raspberry Pi 4. **Deno** comes third: no musl build, and its bundler is experimental.
- **Storage: SQLite via built-in `node:sqlite` (recommended).** It needs no native module and gives transactions, constraints, and migrations via `PRAGMA user_version`. The catch: an open SQLite file isn't safe in HA's hot backup, so use `backup: cold` (a few seconds of downtime per backup) or snapshot before the backup. `node:sqlite` is still a release candidate, and its class name differs between Node 24 (`DatabaseSync`) and 26 (`Database`).
- **JSON alternative:** a JSON file with an atomic rename, as Japanisch Trainer does it. It is hot-backup-safe and easily holds a two-member history, but offers no queries or migrations.
- **Concurrent writes from two phones:** the real risk is whole-list writes overwriting each other. Small per-action endpoints ("mark task X done") avoid it whichever storage is used.
- **Build:** without `image:` in `config.yaml`, the Pi builds the image itself. Since Supervisor 2026.04, `BUILD_FROM` is no longer passed by default. Both feed into the map's "Install and update" fog.

### Decision

Confirmed by the user on 2026-10-26: **Node.js LTS + SQLite via `node:sqlite`**, as recommended. The add-on therefore needs `backup: cold` or a snapshot step before backups, and writes go through small per-action endpoints.
