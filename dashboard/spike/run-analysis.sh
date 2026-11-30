#!/usr/bin/env bash
# Task 0 spike: one headless audit analysis over dashboard/spike/run/ on the
# Claude subscription login. Usage: run-analysis.sh <log-name>
set -u
SPIKE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$SPIKE/../.." && pwd)"
RUN="$SPIKE/run"
LOG="$SPIKE/logs/${1:-analysis}"
mkdir -p "$SPIKE/logs" "$RUN/refs" "$SPIKE/plugin/.claude-plugin"

# The plugin folder must NOT contain the audit folder: Claude Code treats files
# under --plugin-dir as sensitive and denies writes to them.
cp -R "$REPO/agents" "$SPIKE/plugin/"
printf '{"name":"cro","version":"2.1.0","description":"Staged copy of the CRO agents."}\n' \
    > "$SPIKE/plugin/.claude-plugin/plugin.json"

# --restricted blocks reads outside the audit folder, so the method travels with it.
cp "$REPO"/skills/cro/references/{scoring,test-readiness,business-types,ux-heuristics,quality-gates,psychology-principles,conversion-benchmarks}.md "$RUN/refs/"
cp "$REPO/skills/cro-audit/SKILL.md" "$RUN/refs/cro-audit.md"

cd "$RUN" || exit 1
# env -i: nothing from the caller (ANTHROPIC_API_KEY, CLAUDE_CODE_*) reaches the child.
# The perl alarm stops the run after 30 minutes.
perl -e 'alarm shift @ARGV; exec @ARGV' 1800 \
env -i HOME="$HOME" USER="$USER" LOGNAME="$USER" PATH="$PATH" LANG=en_US.UTF-8 TMPDIR="${TMPDIR:-/tmp}" \
    CLAUDE_CODE_DISABLE_AUTO_MEMORY=1 CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1 \
    claude -p \
    --model sonnet \
    --plugin-dir "$SPIKE/plugin" \
    --tools "Read,Write,Edit,Glob,Grep,Agent" \
    --restricted \
    --strict-mcp-config \
    --setting-sources "" \
    --permission-mode acceptEdits \
    --permission-prompts none \
    --no-session-persistence \
    --forward-subagent-text \
    --output-format stream-json --verbose \
    < "$SPIKE/prompt.md" > "$LOG.jsonl" 2> "$LOG.err"
status=$?
echo "claude exit=$status"
exit "$status"
