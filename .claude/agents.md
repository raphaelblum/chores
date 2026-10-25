# Claude Code Agents Configuration

## Commit Strategy

**Preference:** One commit per feature/ticket.

- Each completed ticket or feature should result in its own commit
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

## Notes

- Chores runs locally on Raspberry Pi + Home Assistant (no external APIs)
- Shared household for 2 people (Raphael + partner)
