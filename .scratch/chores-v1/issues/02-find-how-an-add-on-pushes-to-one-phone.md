# Find how an add-on pushes a notification to one phone

Type: wayfinder:research
Status: open
Assignee:
Blocked by:
Map: [Chores v1](../map.md)

## Question

How does a Home Assistant add-on send a push notification to one specific phone through the Home Assistant companion app? Find out which add-on permissions it needs (for example `homeassistant_api` and the Supervisor token), which API call sends it (a `notify.mobile_app_<device>` service call, or something else), how the add-on can list the available phones so a member can be linked to one, and whether a notification can open the add-on's panel when tapped. Chores itself has no Home Assistant users: each device picks its member ("Wer bist du?").
