# Research: how an add-on pushes a notification to one phone

Ticket: [02 – Find how an add-on pushes a notification to one phone](../issues/02-find-how-an-add-on-pushes-to-one-phone.md)
Researched: 2026-10-26, against the live docs and the `dev` branches of `home-assistant/core` and `home-assistant/frontend`.

Note on naming: Home Assistant now calls add-ons **apps** in its docs, and the developer docs moved from `developers.home-assistant.io` to `contributors.home-assistant.io` (old URLs 301-redirect). The `config.yaml` keys and Supervisor endpoints (`/addons/...`) keep their old names.

## Answer in short

1. Add `homeassistant_api: true` to `config.yaml`. The add-on then calls Core's REST API through the Supervisor proxy at `http://supervisor/core/api/`, authenticated with `Authorization: Bearer ${SUPERVISOR_TOKEN}`. No user token, port or SSL setup.
2. Send with `POST http://supervisor/core/api/services/notify/mobile_app_<device>` and a body `{"title", "message", "data": {"url", "clickAction", "tag", ...}}`. Use this legacy per-device service, **not** the newer `notify.send_message` entity action: the entity action only takes `message` and `title`, so it cannot carry a tap URL.
3. List phones with `GET http://supervisor/core/api/services`, take the `notify` domain, and keep the service names starting with `mobile_app_`. Store that service name on the member.
4. Tapping can open the add-on's panel on both Android and iOS: set `data.url` (iOS) and `data.clickAction` (Android) to the relative path `/<full add-on slug>`, for example `/local_chores` or `/<repo-hash>_chores`. A deeper path (`/<slug>/task/42`) reaches the add-on only through the frontend's `postMessage` bridge, not through the iframe URL.
5. Gotchas: cloud push works away from home, but the tap needs the phone to reach Home Assistant remotely; 500 cloud pushes per device per day; delivery errors are only logged, and the service call still returns 200.

## 1. Permissions and the endpoint to call

`config.yaml` reference ([configuration](https://contributors.home-assistant.io/apps/reference/configuration/)):

- `homeassistant_api`: "Access to the Home Assistant Core API, through the proxy at `http://supervisor/core/api`." The same page warns: "Through the proxy, your app acts as an administrator of Home Assistant."
- `hassio_api` / `hassio_role`: not needed. `/addons/self/info` works without them (see section 4).
- `auth_api`: not needed (Chores has no Home Assistant users).

Communication guide ([communication](https://contributors.home-assistant.io/apps/guides/communication/)):

- Required setup: `homeassistant_api: true` plus the `SUPERVISOR_TOKEN` environment variable, which the Supervisor injects into the container. You don't need the port, SSL settings, or a user's access token.
- `http://supervisor/core/api/` maps to Core's `/api/`. WebSocket is at `ws://supervisor/core/websocket`, authenticated by sending the `SUPERVISOR_TOKEN` as `access_token`.
- The guide says to treat the token as an administrator credential.

Example from the guide:

```bash
curl -sSL \
  -H "Authorization: Bearer ${SUPERVISOR_TOKEN}" \
  -H "Content-Type: application/json" \
  http://supervisor/core/api/config
```

So the Chores `config.yaml` only needs one more line compared to Japanisch Trainer's:

```yaml
homeassistant_api: true
```

## 2. The service call and its payload

### Which action

The companion docs ([notifications basic](https://companion.home-assistant.io/docs/notifications/notifications-basic/), source [`docs/notifications/basic.md`](https://github.com/home-assistant/companion.home-assistant/blob/master/docs/notifications/basic.md)) document per-device actions named `notify.mobile_app_<device_id>`. At least `message` is required.

Core source confirms how the name is built:

- [`notify/legacy.py`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/notify/legacy.py): each target becomes its own service, `target_name = slugify(f"{self._target_service_name_prefix}_{name}")`, where the prefix is the integration name (`mobile_app`).
- [`mobile_app/notify.py`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/mobile_app/notify.py): the targets are `push_registrations()`, which maps each registration's `device_name` to its webhook id, and only includes devices that support push.
- [`mobile_app/util.py`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/mobile_app/util.py) `supports_push()`: a device supports push if it registered a `push_token` and `push_url` (cloud push) or a `push_websocket_channel` (local push). A phone where notification permission was denied gets no service.

The service name comes from the device name the app reported at registration (e.g. "Pixel 8" becomes `notify.mobile_app_pixel_8`). Renaming the device in the Home Assistant UI does not change it.

**Newer alternative, not suitable:** `mobile_app` also creates a `notify` **entity** per device (`MobileAppNotifyEntity` in the same file), used with `notify.send_message`. Its `async_send_message(self, message, title=None)` takes only message and title, and the `send_message` schema in [`notify/services.yaml`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/notify/services.yaml) has no `data` field. So it cannot set `url`/`clickAction`, `tag`, or any other companion-app option. The legacy `notify.mobile_app_*` service passes `data` through unchanged (`data[ATTR_DATA] = data_arg`), so use that.

### REST call

[REST API](https://contributors.home-assistant.io/core/internals/rest-api/): `POST /api/services/<domain>/<service>` calls an action and waits for it to finish. Through the proxy:

```bash
curl -sSL -X POST \
  -H "Authorization: Bearer ${SUPERVISOR_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
        "title": "Aufgabe fällig",
        "message": "Hebeanlage putzen",
        "data": {
          "url": "/local_chores",
          "clickAction": "/local_chores",
          "tag": "chores-task-42"
        }
      }' \
  http://supervisor/core/api/services/notify/mobile_app_pixel_8
```

The equivalent in TypeScript is a plain `fetch` with the same headers and body.

Useful `data` fields from the companion docs (basic.md):

- `url` (iOS) / `clickAction` (Android): what opens on tap (section 4).
- `tag`: "Replace an existing notification by using a tag". One tag per task keeps a re-sent reminder from stacking. Sending `message: "clear_notification"` with the same tag removes it.
- `group`: groups notifications visually.
- `channel` (Android 8+): defaults to `General`. A dedicated `channel` such as `Chores` lets the user mute or tune Chores reminders separately on Android.

Core drops the title if it equals the default `"Home Assistant"` (`ATTR_TITLE_DEFAULT` in [`notify/__init__.py`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/notify/__init__.py)).

### Response and errors

From [`api/__init__.py`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/api/__init__.py) (`APIDomainServicesView`):

- Unknown service (phone removed or renamed): **400**. Treat this as "link broken, ask to re-link".
- A `HomeAssistantError` raised by the service: **500** with the message. `mobile_app` raises this only when a target is local-push-only and not connected right now.
- Otherwise **200** with a JSON list of changed states (empty for notify).

**200 does not mean delivered.** In `MobileAppNotificationService._async_send_remote_message_target`, errors from the cloud push relay, including HTTP 429 rate-limit errors, are caught and only **logged** (`_LOGGER.warning` for rate limits, `_LOGGER.error` otherwise). The add-on cannot detect a failed cloud push from the response.

## 3. Listing the phones so a member can be linked

[REST API](https://contributors.home-assistant.io/core/internals/rest-api/): `GET /api/services` "Returns the registered actions, grouped by domain". The source builds it as `[{"domain": key, "services": value} for key, value in descriptions.items()]`, where `services` is an object keyed by service name.

```bash
curl -sSL -H "Authorization: Bearer ${SUPERVISOR_TOKEN}" \
  http://supervisor/core/api/services
```

Algorithm:

1. Find the entry with `domain === "notify"`.
2. Keep the keys of `services` that start with `mobile_app_` (e.g. `mobile_app_pixel_8`, `mobile_app_raphaels_iphone`).
3. Show them in the member settings with a readable label (strip `mobile_app_`, replace `_` with spaces), and store the full service name on the member.

Each per-target service also carries `name: "Send a notification via mobile_app_<device>"` (legacy.py), which adds nothing beyond the key.

Notes:

- This lists only devices that can receive push (see `supports_push` above). That is exactly the set Chores can use.
- The prefix filter also keeps out the platform's base service. `mobile_app` is loaded by discovery without a name, so legacy.py registers its base service as `slugify(conf_name or SERVICE_NOTIFY)`, which is `notify.notify`. That service sends to **all** devices when no `target` is given (`targets = push_registrations(self.hass).values()`), so never use it. User-made notify groups (e.g. `notify.all_devices`) also don't start with `mobile_app_`.
- If nicer names are wanted later, the WebSocket API (`ws://supervisor/core/websocket`) exposes the device registry with user-editable device names. That is optional. The service name stays the key to store.
- Because the device picks its member ("Wer bist du?") and Home Assistant users are out of scope, the add-on cannot tell which phone is the one currently open. The member must choose the phone from this list once (or the UI suggests it). This is a UX decision for the spec.

## 4. Opening the add-on's panel on tap

### What the companion docs say

basic.md, "Opening a URL": tapping can open "A relative URL to your Home Assistant instance, like `/lovelace/test`", opened on the server that sent the notification. The example sets both keys under `data`:

```yaml
data:
  # iOS URL
  url: "/lovelace/cameras"
  # Android URL
  clickAction: "/lovelace/cameras"
```

Relative URLs are listed without a platform marker, so they apply to both iOS and Android. Only `app://`, `settings://`, intent URIs, `deep-link://` and `noAction` are marked Android-only. The docs do not mention add-on/app panels by name.

### What the panel URL is

- [`hassio/addon_panel.py`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/hassio/addon_panel.py) registers each app panel with `frontend.async_register_built_in_panel(hass, "app", frontend_url_path=addon, ..., require_admin=data.admin, config={"addon": addon})`, where `addon` is the app's **full slug**. So the sidebar panel lives at `/<full slug>`.
- [Supervisor API, apps](https://contributors.home-assistant.io/apps/supervisor-api/apps/) `GET /addons/<app>/info`: `slug` is the "Slug of the app, including the repository prefix". `ingress_panel` is `true` if the app shows in the sidebar. A local install gets `local_<slug>`; one from a repository gets `<repo-hash>_<slug>`.
- The add-on can look up its own slug at runtime with `GET http://supervisor/addons/self/info` (no extra permission: "`self` is an alias", and `/addons/self/info` needs no `hassio_api`; see [Supervisor API](https://contributors.home-assistant.io/apps/supervisor-api/)). The response wraps the fields in `data`.
- [`hassio/__init__.py`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/hassio/__init__.py) also registers a generic `app` panel (`frontend.async_register_built_in_panel(hass, "app")`). The frontend ([`ha-panel-app.ts`](https://github.com/home-assistant/frontend/blob/dev/src/panels/app/ha-panel-app.ts)) handles routes like `/app/<slug>` for any ingress app, even one without a sidebar entry.

So the tap target is:

```json
{ "url": "/<full slug>", "clickAction": "/<full slug>" }
```

`/app/<full slug>` is a fallback that works even if the sidebar panel is disabled.

Non-admin Home Assistant users can open it. `panel_admin: false` makes `require_admin` false, and the frontend's Supervisor calls the panel needs (`/addons/<slug>/info`, ingress session) are explicitly allowed for non-admins ([`hassio/websocket_api.py`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/hassio/websocket_api.py): "Endpoints needed for ingress can't require admin because add-ons can set `panel_admin: false`").

### Deep-linking to a specific task

`ha-panel-app.ts` always loads the iframe at `src=${this._addon.ingress_url!}`, the app's ingress root. A path after the slug (`/local_chores/task/42`) is **not** appended to the iframe URL. It is only forwarded over `postMessage`:

- The add-on page sends `window.parent.postMessage({ type: "home-assistant/subscribe-properties" }, "*")`.
- The panel answers with `{ type: "home-assistant/properties", narrow, route, safeAreaInsets }`. For a dedicated app panel, `route` is the route tail after the slug ("A dedicated app panel already receives the app's route tail"), and it is re-sent when the route changes.
- The add-on can also ask the frontend to navigate with `{ type: "home-assistant/navigate", path }`.

So v1 can open the Chores panel on tap. Opening a specific task would need the UI to subscribe and route on `route.path`. That's possible, but it relies on an undocumented frontend contract (found in source, not in the docs).

### Not verified

The tap-to-panel behaviour was derived from the companion docs plus frontend/core source. It was not tried on a real Android or iOS device. A quick manual test with Developer Tools > Actions (`notify.mobile_app_<phone>` with `data.url`/`clickAction` set to `/<slug>`) on each platform would settle it before the spec relies on it.

## 5. Gotchas

- **Away from home, delivery:** cloud push goes from Home Assistant to the push relay at the device's `push_url` and then via Firebase Cloud Messaging ([details.md](https://companion.home-assistant.io/docs/notifications/notification-details/): "the app uses Google's Firebase cloud messaging service"). It reaches the phone anywhere with internet. Home Assistant only needs outbound internet; no Nabu Casa subscription is mentioned as a requirement.
- **Away from home, tapping:** the relative URL opens "on the server that sent the notification", using whatever URL the app uses at that moment. If the household has no remote access (no external URL / Home Assistant Cloud), the notification arrives but the panel won't load until the phone is back on home Wi-Fi.
- **Local push** ([local.md](https://companion.home-assistant.io/docs/notifications/notification-local/)): delivered over the WebSocket instead of APNs/FCM. On iOS it only works on the internal URL with configured SSIDs. Core tries local push first and falls back to cloud push (`push_channel.async_send_notification(data, partial(...send remote...))`). A device that registered **only** local push and isn't connected makes the call fail with 500 ("not connected to local push notifications"). Local push doesn't count against rate limits.
- **Rate limit** ([details.md](https://companion.home-assistant.io/docs/notifications/notification-details/)): "a maximum of 500 push notifications per day per device", resetting at midnight UTC. Errors don't count. One reminder per due task is far below this, but a bug that loops could hit it, and the add-on would not notice (errors are only logged).
- **Privacy:** notification content is not end-to-end encrypted on Firebase ("could be processed by Google"); nothing is stored on remote servers. Task titles in notifications are fine for Chores.
- **iOS opt-out:** an iOS user who opts out of Firebase in the companion app privacy settings gets no notifications (details.md).
- **Broken links:** the service name changes if the phone is re-registered under a different device name, or disappears if the app is removed. The add-on should treat a 400 on send as "phone link broken" and surface it in the UI.
- **Admin token:** `homeassistant_api` gives the add-on admin rights over Home Assistant. Keep `SUPERVISOR_TOKEN` server-side only, never send it to the browser.

## Sources

- Apps config reference: https://contributors.home-assistant.io/apps/reference/configuration/
- Apps communication guide: https://contributors.home-assistant.io/apps/guides/communication/
- Supervisor API overview: https://contributors.home-assistant.io/apps/supervisor-api/
- Supervisor API, apps endpoints: https://contributors.home-assistant.io/apps/supervisor-api/apps/
- Core REST API: https://contributors.home-assistant.io/core/internals/rest-api/
- Companion docs, notifications: https://companion.home-assistant.io/docs/notifications/notifications-basic/ (source `docs/notifications/basic.md`), `details.md` (privacy, rate limiting), `local.md` (local push) in https://github.com/home-assistant/companion.home-assistant
- Core source (`dev`): `homeassistant/components/mobile_app/{notify,util,const}.py`, `notify/{__init__,legacy}.py`, `notify/services.yaml`, `api/__init__.py`, `hassio/{__init__,addon_panel,websocket_api}.py` in https://github.com/home-assistant/core
- Frontend source (`dev`): `src/panels/app/ha-panel-app.ts` in https://github.com/home-assistant/frontend
