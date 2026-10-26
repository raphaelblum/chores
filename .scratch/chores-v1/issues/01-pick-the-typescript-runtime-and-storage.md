# Pick the TypeScript runtime and storage for the add-on

Type: wayfinder:research
Status: open
Assignee:
Blocked by:
Map: [Chores v1](../map.md)

## Question

Which TypeScript runtime, server setup and storage should the Chores Home Assistant add-on use? The add-on is served via Ingress as a sidebar panel on a Raspberry Pi (aarch64), and both server and UI are TypeScript. Compare Node.js, Bun and Deno on Home Assistant add-on base images: image size, aarch64 support, how TypeScript gets built or run, and what a minimal HTTP server plus static UI looks like in each. For storage, compare SQLite with a JSON file in `/data` for a two-member task list with completion history: concurrent writes from two phones, backups, and migrations. Use `../japanese-trainer/japanisch_trainer/` as the reference for the add-on shape (`config.yaml`, Ingress, `/data`).
