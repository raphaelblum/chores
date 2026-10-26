# Find how an add-on pushes a notification to one phone

Type: wayfinder:research
Status: closed
Assignee:
Blocked by:
Map: [Chores v1](../map.md)

## Question

How does a Home Assistant add-on send a push notification to one specific phone through the Home Assistant companion app? Find out which add-on permissions it needs (for example `homeassistant_api` and the Supervisor token), which API call sends it (a `notify.mobile_app_<device>` service call, or something else), how the add-on can list the available phones so a member can be linked to one, and whether a notification can open the add-on's panel when tapped. Chores itself has no Home Assistant users: each device picks its member ("Wer bist du?").

## Comments

### Resolution

Findings are on the throwaway branch [`research/add-on-push-to-one-phone`](https://github.com/raphaelblum/chores/blob/research/add-on-push-to-one-phone/.scratch/chores-v1/research/add-on-push-to-one-phone.md), which is never merged.

- **Permission:** `homeassistant_api: true` in `config.yaml`. The add-on then calls `http://supervisor/core/api/` with `Bearer ${SUPERVISOR_TOKEN}`.
- **Send:** `POST /api/services/notify/mobile_app_<device>` with `{title, message, data: {url, clickAction, tag}}`. Use this per-phone service, not `notify.send_message`, because that one cannot carry a tap link.
- **List phones:** `GET /api/services`, then take the `notify` services that start with `mobile_app_`. Linking a member to a phone means storing that service name.
- **Tap to open:** `data.url` (iOS) and `data.clickAction` (Android) set to `/<full add-on slug>` open the panel. The slug comes from `GET http://supervisor/addons/self/info`. Opening one specific task relies on an undocumented frontend bridge, so plan for "opens the app", not "opens the task".
- **Gotchas:** The call returns 200 even when delivery fails, and failures only show in the HA log. A renamed or removed phone returns 400. The limit is 500 pushes per phone per day. Away from home, the push arrives but the panel loads only if HA is reachable from outside.
- **Unverified:** The tap behavior comes from the docs and source code only. It was not tested on a real Android or iPhone.
