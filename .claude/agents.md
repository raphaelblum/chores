# Claude Code Agents Configuration

## Commit Strategy

**Preference:** One commit per feature/ticket.

- Each completed wayfinder ticket or feature should result in its own commit
- Commits should be atomic and self-contained
- Commit message should explain the **why**, not the **what**
- Format: Use conventional commits (feat:, fix:, chore:, etc.)

### Example

```
feat: rotate a chore to whoever did it least recently

- Look at the completion history per person
- Break ties by who has fewer open chores this week
- Skip people marked as away
```

## Wayfinder Sessions

This project uses wayfinder to chart the route to the Chores MVP. See `WAYFINDER.md` for the map and ticket details.

- Tickets are in `wayfinder/` directory
- Each ticket resolution = 1 commit
- Map is updated after each ticket closes

## Notes

- Chores runs locally on Raspberry Pi + Home Assistant (no external APIs)
- Shared household for 2 people (Raphael + partner)
- Sister project: `../food-planner` is a finished Home Assistant app for the same household. Its stack and deployment decisions ([WF-001](../food-planner/wayfinder/WF-001-tech-stack.md), [WF-002](../food-planner/wayfinder/WF-002-ha-integration.md)) are the starting point here — reuse them unless a chores-specific need argues otherwise, rather than researching them again.
