# Research: TypeScript runtime and storage for the Chores add-on

Ticket: [01 – Pick the TypeScript runtime and storage](../issues/01-pick-the-typescript-runtime-and-storage.md) · Map: [Chores v1](../map.md)
Researched: 2026-10-26. Sources are linked inline. "Inferred" marks a conclusion I drew rather than one a source states.

## TL;DR

- **Runtime:** **Node.js** is the conservative pick. It is packaged in Alpine `main` (so it drops into the Home Assistant base image with one `apk add`), it runs `.ts` files natively with stable type stripping, and it ships SQLite built in. **Bun** is the leanest developer experience (TypeScript, bundler and SQLite in one binary) but is not packaged for Alpine and has one unverified Raspberry Pi risk. **Deno** ranks third: glibc-only binary, experimental bundler, permission flags to manage.
- **Storage:** both options are fine at this scale. **SQLite via `node:sqlite`** gives transactions, constraints, and schema versioning with no native dependency, but needs `backup: cold` (or a pre-backup snapshot) to be safe in Home Assistant backups. A **JSON file** with atomic rename is what Japanisch Trainer does today, is hot-backup-safe for free, and holds a two-member completion history easily.
- **Recommendation (decision left to you):** Node.js 24 LTS on the Home Assistant Alpine base image, `node:http` server run straight from `.ts`, UI compiled to ES modules at image build, storage in SQLite through `node:sqlite` with `backup: cold`. Details and trade-offs at the end.

## 1. What the reference add-on looks like today

From `../japanese-trainer/japanisch_trainer/`:

- `config.yaml`: `ingress: true`, `ingress_port: 8099`, `panel_icon`, `panel_title`, `panel_admin: false`, `arch: [aarch64, amd64]`, no `ports`, no `image` (so the Supervisor builds the image on the Pi).
- `Dockerfile`: `FROM python:3.13-alpine`, a fixed upstream image, not a Home Assistant base image. No S6, no Bashio. `CMD` starts the server directly with `--trusted 172.30.32.2`.
- `server.py`: a threaded stdlib HTTP server. It serves `www/` as static files and `/api/*` as JSON. It rejects any client that is not the Ingress proxy, holds one global lock around every API call, and writes JSON with temp file plus `os.replace` (atomic rename) into `/data`.
- Storage: `shared.json` plus one `users/<profile>.json` per profile. Whole-document read-modify-write under the lock.

Chores can copy this shape almost one to one: Ingress only, server on 8099, trust only `172.30.32.2`, data in `/data`, static UI plus a JSON API.

## 2. Home Assistant constraints that matter here

Home Assistant now calls add-ons **apps**; the developer docs moved to `contributors.home-assistant.io`. The `config.yaml` keys are unchanged.

| Fact | Source |
|---|---|
| Base images: `base` (Alpine 3.22–3.24), `base-python`, `base-debian`, `base-ubuntu`. Published for `amd64` and `arm64` only, multi-arch since 2026.03.1. They include S6 overlay, Bashio, and Tempio. | [home-assistant/docker-base](https://github.com/home-assistant/docker-base) |
| "You do not have to use these images. Any image works, as long as it runs on the architectures in your `arch`." | [Build the container image](https://contributors.home-assistant.io/apps/guides/dockerfile/) |
| Since Supervisor 2026.04.0, `BUILD_FROM` is no longer passed by default. Use a fixed `FROM` or `ARG BUILD_FROM=<default>`. `build.yaml` is deprecated. | [Build the container image](https://contributors.home-assistant.io/apps/guides/dockerfile/) |
| With the base images you need `init: false`, because S6 must be PID 1. With a plain image such as `node:alpine`, the default `init: true` is right. | [Configuration](https://contributors.home-assistant.io/apps/reference/configuration/), [Build a real app](https://contributors.home-assistant.io/apps/build-a-real-app/) |
| Without `image`, "the Supervisor builds the app on the device", so the Pi runs the Docker build, including any `npm ci` or bundling step. | [Configuration](https://contributors.home-assistant.io/apps/reference/configuration/), [Build the container image](https://contributors.home-assistant.io/apps/guides/dockerfile/) |
| `arch` accepts only `aarch64` and `amd64`. | [Configuration](https://contributors.home-assistant.io/apps/reference/configuration/) |
| Ingress: the server only ever sees requests from `172.30.32.2` and should deny everything else. Every request carries `X-Ingress-Path`. Use **relative URLs** in the UI, because absolute paths like `/api` would hit Home Assistant. The proxy supports HTTP/1.x, streaming and WebSockets. | [Add a web interface with ingress](https://contributors.home-assistant.io/apps/guides/ingress/) |
| `/data`: "The private, persistent storage of your app. Read and write, included in backups." | [Runtime environment](https://contributors.home-assistant.io/apps/reference/environment/) |
| `backup` defaults to `hot` (backed up while running). `cold` stops the app during the backup. `backup_pre` and `backup_post` run a command **in the container** around a hot backup. `backup_exclude` takes globs. | [Configuration](https://contributors.home-assistant.io/apps/reference/configuration/) |

Consequence for any runtime (inferred): a single long-running process is enough. No S6 is needed, so a plain upstream runtime image is as valid as the Home Assistant base image, and that is exactly what Japanisch Trainer does with `python:3.13-alpine`.

## 3. Runtimes compared

### Versions and availability (as of 2026-10-26)

| | Node.js | Bun | Deno |
|---|---|---|---|
| Release line | v24 "Krypton": **Maintenance LTS** since 2026-10-20, EOL 2028-04-30. v26: Current, **Active LTS from 2026-10-28**, EOL 2029-04-30 ([nodejs/release](https://github.com/nodejs/release)) | single release line | 2.x (official images pin 2.9.8) ([deno_docker](https://github.com/denoland/deno_docker)) |
| Alpine 3.24 package (aarch64) | `nodejs` 24.22.1 in **main**, `nodejs-current` 26.12.1 in community ([pkgs.alpinelinux.org](https://pkgs.alpinelinux.org/packages?name=nodejs*&branch=v3.24&arch=aarch64)) | **none** ([pkgs.alpinelinux.org](https://pkgs.alpinelinux.org/packages?name=bun*&branch=v3.24&arch=aarch64)) | none (Deno ships glibc builds only, see below) |
| Linux arm64 build | yes (official `node:*-alpine` arm64v8) | yes, glibc **and musl** zips ([Bun install](https://bun.com/docs/installation)) | `deno-aarch64-unknown-linux-gnu` only, no musl ([Deno install](https://docs.deno.com/runtime/getting_started/installation/)) |
| Official Alpine image, arm64 compressed size* | `node:24-alpine` 62.3 MB, `node:26-alpine` 68.0 MB | `oven/bun:alpine` 58.1 MB | `denoland/deno:alpine` 47.8 MB |
| How the Alpine image works | native musl build | native musl build | copies glibc from distroless into `/usr/local/lib/glibc` and patches the binary rpath with `patchelf` ([alpine.dockerfile](https://github.com/denoland/deno_docker/blob/main/alpine.dockerfile)) |

\* Docker Hub tag API, measured 2026-10-26. Image size is **not a differentiator**: all three land in the 50–70 MB compressed range. The Alpine `nodejs` package is 17.1 MiB to download and 46.7 MiB installed, and pulls `icu-libs` and `sqlite-libs` ([package page](https://pkgs.alpinelinux.org/package/v3.24/main/aarch64/nodejs)).

### Running TypeScript

- **Node.js:** type stripping is on by default since v22.18 / v23.6 and **Stable since v24.12 / v25.2** ([Node TypeScript docs](https://nodejs.org/api/typescript.html)). `node server.ts` just works, with these limits:
  - Erasable syntax only. `enum`, `namespace` with runtime code, parameter properties and import aliases throw `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. v26.0.0 removed `--experimental-transform-types`. Setting `erasableSyntaxOnly` in `tsconfig.json` makes `tsc` enforce the same rules.
  - Imports must carry the `.ts` extension (`allowImportingTsExtensions` in tsconfig).
  - `tsconfig.json` is ignored at runtime, and TypeScript inside `node_modules` is not handled.
  - Type checking stays a separate `tsc --noEmit` step.
- **Bun:** runs `.ts` natively with its own transpiler. Its bundler (`bun build`) and HTML imports in `Bun.serve` also bundle **frontend** TypeScript and CSS, on demand in dev and from a prebuilt manifest in production ([Bun.serve docs](https://bun.com/docs/runtime/http/server)).
- **Deno:** runs `.ts` natively. `deno bundle --platform=browser` builds the UI but is "an experimental subcommand and is subject to changes" ([deno bundle](https://docs.deno.com/runtime/reference/cli/bundle/)).

**The UI must be compiled for the browser either way.** Browsers do not run `.ts`. With Node that means a build step: `tsc` emitting ES modules into `www/`, or esbuild as a dev dependency. Bun covers it with no extra tool.

### Minimal server plus static UI

- **Node.js:** `node:http` `createServer`, with a small hand-written static file handler (the Python reference does the same in ~150 lines total). Get the client IP from `req.socket.remoteAddress` for the `172.30.32.2` check. No dependencies.
- **Bun:** `Bun.serve({ routes: { "/": homepage, "/api/tasks": {...} }, fetch })`, files via `Bun.file()`, HTML import for the UI ([Bun.serve docs](https://bun.com/docs/runtime/http/server)). No dependencies.
- **Deno:** `Deno.serve(handler)` plus `serveDir` from `jsr:@std/http/file-server`. Needs `--allow-net` and `--allow-read`, plus `--allow-write` for `/data` ([Deno HTTP server](https://docs.deno.com/runtime/fundamentals/http_server/)).

### Raspberry Pi caveat (unverified)

Bun documents CPU baselines for x64 only. Its docs say nothing about the minimum ARMv8 feature level ([Bun install](https://bun.com/docs/installation)). A Raspberry Pi 4 (Cortex-A72) lacks the ARM crypto extensions, and other software has crashed there with `SIGILL` (illegal instruction) while running fine on a Pi 5 ([Node-RED forum](https://discourse.nodered.org/t/node-red-5-0-5-crashes-with-illegal-instruction-sigill-on-raspberry-pi-4-model-b/101715), [Garage #1287](https://git.deuxfleurs.fr/Deuxfleurs/garage/issues/1287)). I found **no** report of Bun failing on a Pi, and no statement that it is supported there. If Bun is chosen, run `bun --version` in the container on the actual Pi first. Node from Alpine `main` is built by the distro for generic aarch64, so this risk does not apply to it (inferred).

## 4. Storage compared

Scale first (inferred): two members, maybe 30–80 tasks, each completed at most weekly. That is roughly 4,000 completion rows a year, a few hundred KB as JSON. Either option is far from any limit.

### Concurrent writes from two phones

- Both options sit behind **one server process**, so the phones never touch the file directly. In Node and Bun, a synchronous write in the request handler cannot interleave with another request: the event loop serializes it (inferred). That covers what Japanisch Trainer needs a `threading.Lock` for.
- SQLite: "SQLite supports an unlimited number of simultaneous readers, but it will only allow one writer at any instant in time"; "a write transaction only takes milliseconds and so multiple writers can simply take turns" ([When to use SQLite](https://www.sqlite.org/whentouse.html)). With one process and one connection this never even comes into play.
- **The real race is at the API level, not the storage level** (inferred). If a phone sends back the whole task list (Japanisch Trainer's `PUT /profiles/<id>/data` style), the second phone can overwrite the first one's change. Small intent-shaped endpoints avoid this with either storage: `POST /tasks/:id/completions`, `PATCH /tasks/:id`. With SQLite that design comes naturally. With JSON it still works, since each request reloads, mutates one item and rewrites the file.

### Backups (the decisive difference)

- **JSON + atomic rename** (what `server.py` does): a hot backup tars `/data` and sees either the old or the new file, never half of one, because `rename(2)` replaces the target atomically ([rename(2)](https://man7.org/linux/man-pages/man2/rename.2.html)). It works with the default `backup: hot` as-is (inferred). On a Pi with an SD card, an `fsync` before the rename hardens it against power loss. The reference does not do that today.
- **SQLite** is not safe to copy as a plain file while it is open:
  - In WAL mode, committed transactions can live only in the `-wal` file. "If a database file is separated from its WAL file, then transactions that were previously committed to the database might be lost, or the database file might become corrupted" ([WAL](https://www.sqlite.org/wal.html)).
  - Even in rollback mode, a file copied mid-write can be torn. SQLite's answer is the Online Backup API or `VACUUM INTO` ([SQLite backup](https://www.sqlite.org/backup.html)).
  - Options in Home Assistant terms:
    1. **`backup: cold`**: the Supervisor stops the add-on, tars `/data`, and restarts it. This is the simplest, and a few seconds of downtime during the nightly backup do not matter for a task list. On a clean shutdown SQLite checkpoints and removes the WAL ([WAL §4](https://www.sqlite.org/wal.html)), so this assumes the server closes the database on `SIGTERM` (inferred).
    2. **`backup_pre`** runs in the container. It can snapshot via `VACUUM INTO /data/snapshot.db` or `node:sqlite`'s `backup()` ([Node sqlite.backup](https://nodejs.org/api/sqlite.html)), paired with `backup_exclude` for the live file. That gives zero downtime, but a restore then has to swap the snapshot back in, which is extra code.

### Migrations

- **SQLite:** `PRAGMA user_version` is an integer "available to applications to use however they want" ([PRAGMA](https://www.sqlite.org/pragma.html)). The standard pattern is a numbered list of SQL steps run inside a transaction at startup. Constraints (`STRICT` tables, foreign keys on by default in `node:sqlite`) catch bad data early.
- **JSON:** a `version` field in the file plus migration functions run on load. There is no schema enforcement, so validation lives in TypeScript (as `clean_word` does in Python today).

### SQLite bindings per runtime

| | Built in? | Notes |
|---|---|---|
| Node `node:sqlite` | yes, no native addon to compile | **Stability 1.2, release candidate**, in v24.15+ and v25.7+. Synchronous API (`prepare`/`run`/`get`/`all`), `timeout` option, `defensive` on by default since v24.14, `backup()` returns a Promise. **The class name differs by line:** `DatabaseSync` in v24, `Database` in v26 (`DatabaseSync` is a deprecated alias, DEP0210). No transaction helper: write `BEGIN`/`COMMIT` yourself. ([v26 docs](https://nodejs.org/api/sqlite.html), [v24 docs](https://nodejs.org/docs/latest-v24.x/api/sqlite.html)) The Alpine package links the system `sqlite-libs` ([package page](https://pkgs.alpinelinux.org/package/v3.24/main/aarch64/nodejs)). |
| `better-sqlite3` (Node) | no, native addon | Mature and synchronous, with prebuilt binaries "for major platforms/architectures" ([README](https://github.com/WiseLibs/better-sqlite3)). It has no edge over `node:sqlite` here and adds a native-build risk when the Supervisor builds on the Pi (inferred). |
| Bun `bun:sqlite` | yes, statically linked SQLite | Synchronous, with a `db.transaction()` helper (nested calls become savepoints), `strict` and `safeIntegers` options, `serialize()`. Bun recommends WAL ([bun:sqlite](https://bun.com/docs/runtime/sqlite)). |
| Deno `node:sqlite` | yes, since Deno 2.2 | Same API as Node's ([Deno node:sqlite](https://docs.deno.com/api/node/sqlite/)). |

## 5. Recommendation and trade-offs

**Recommended: Node.js 24 LTS + `node:http` + `node:sqlite`, `backup: cold`.**

- **Image:** `FROM ghcr.io/home-assistant/base:3.24` + `apk add --no-cache nodejs` with `init: false`, or simply `FROM node:24-alpine`, mirroring Japanisch Trainer's plain `python:3.13-alpine`. A multi-stage build compiles the UI (`tsc` or esbuild) in a build stage, so only `www/*.js` and the server `.ts` files ship.
- **Server:** `node server.ts` straight from TypeScript, with `erasableSyntaxOnly` and `allowImportingTsExtensions` in tsconfig and `tsc --noEmit` for type checking. Allow only `172.30.32.2`, relative URLs in the UI, and close the database on `SIGTERM`.
- **Storage:** one SQLite file in `/data`, schema steps keyed on `PRAGMA user_version`, intent-shaped API endpoints, `backup: cold` in `config.yaml`.

Why:

- Node is the only runtime packaged in Alpine `main`, with a published LTS schedule to 2028 (v24) or 2029 (v26). There is no unverified CPU risk on the Pi.
- Type stripping is stable, so the server needs no build step.
- `node:sqlite` removes the classic native-module pain and gives a real completion history with constraints, queries ("wann zuletzt erledigt?") and clean migrations.

Trade-offs to weigh:

- **Node vs. Bun:**
  - Bun would also bundle the UI and offers `db.transaction()`, so the project would need zero npm dependencies.
  - Node needs `tsc` or esbuild for the UI, and the TypeScript subset excludes `enum` and parameter properties.
  - Bun costs you: no Alpine package (use `oven/bun:alpine` or copy the binary), and the unverified Pi 4 compatibility.
  - If the Pi is a Pi 5 and you value one tool for everything, Bun is a reasonable choice.
- **Node 24 vs. 26:** 24 is in Alpine `main` today but already in Maintenance LTS (`DatabaseSync` naming). 26 becomes Active LTS on 2026-10-28 and uses `Database`, but on Alpine 3.24 it is only in community as `nodejs-current`. `node:26-alpine` avoids that. Pick 26 if the build starts after that date.
- **`node:sqlite` is a release candidate, not Stable (2).** Its API can still change, as the class rename shows. Pin the Node major version.
- **SQLite vs. JSON:**
  - The JSON file is simpler, matches the reference exactly, and is hot-backup-safe with no config.
  - SQLite needs `backup: cold` (seconds of downtime per backup) or snapshot code.
  - At this data size JSON is entirely adequate. Pick it if "like Japanisch Trainer" weighs more than queries and migrations.
- **On-device build:** without `image:` the Pi builds the image, including any `npm ci`/esbuild step. This ties into the open "Install and update" item on the map. Prebuilt images (`image:` plus the Home Assistant builder actions) would move that work to CI.

## Open points I could not verify

- Whether Bun's linux-aarch64 build runs on a Raspberry Pi 4 (Cortex-A72). No primary source either way.
- Which Pi model the household runs. That decides whether the Bun caveat matters.
- The compressed size of `ghcr.io/home-assistant/base:3.24` plus `nodejs` (not measured). Expect it near `node:24-alpine` (inferred).
