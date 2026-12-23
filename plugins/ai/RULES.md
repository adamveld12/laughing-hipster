# Hard rules (main agent and subagents)

- **Confirm MCP writes.** After any create/update call to Linear, Notion or another MCP tool, check that the response echoes the field you changed. Empty or unrelated output means the write did not apply. On a validation error, re-read the tool's `--help` schema before retrying; never guess argument names.
- **Verify cross-repo claims.** Before stating a fact about another repo, service or file (a unit exists, a value is set at path X), confirm it with `git grep origin/main` or a read. If you can't, say it is unverified. This applies to claims you pass on from a subagent.
