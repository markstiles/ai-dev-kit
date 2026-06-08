#!/usr/bin/env bash
# Syncs ~/.copilot agents and skills into ~/.claude user directories.
# Safe to re-run: adds new links, removes stale ones, skips non-copilot entries.

set -uo pipefail

COPILOT="$HOME/.copilot"
CLAUDE="$HOME/.claude"

# Safety: refuse to run if the two roots resolve to the same directory
if [[ "$(realpath "$COPILOT")" == "$(realpath "$CLAUDE")" ]]; then
  echo "ERROR: COPILOT and CLAUDE resolve to the same directory — aborting to prevent circular symlinks." >&2
  exit 1
fi
ADDED=0
REMOVED=0
SKIPPED=0

log_add()    { echo "  + $1"; ADDED=$((ADDED + 1)); }
log_remove() { echo "  - $1"; REMOVED=$((REMOVED + 1)); }
log_skip()   { SKIPPED=$((SKIPPED + 1)); }

# ── Agents ───────────────────────────────────────────────────────────────────
echo "Agents  ($COPILOT/agents → $CLAUDE/agents)"
mkdir -p "$CLAUDE/agents"

# Prune stale agent links
for link in "$CLAUDE/agents"/*.md; do
  [[ -L "$link" ]] || continue
  target=$(readlink "$link")
  [[ "$target" == "$COPILOT/agents/"* ]] || continue
  [[ -e "$target" ]] && continue
  log_remove "$(basename "$link") (stale → $target)"
  rm "$link"
done

# Add/update agent links
for src in "$COPILOT/agents"/*.agent.md; do
  [[ -f "$src" ]] || continue
  name=$(basename "$src" .agent.md)
  dest="$CLAUDE/agents/${name}.md"
  if [[ -L "$dest" ]] && [[ "$(readlink "$dest")" == "$src" ]]; then
    log_skip "$name"
  else
    ln -sf "$src" "$dest"
    log_add "$name.md → $(basename "$src")"
  fi
done

# ── Skills (Skill tool) ───────────────────────────────────────────────────────
echo ""
echo "Skills  ($COPILOT/skills → $CLAUDE/skills)"
mkdir -p "$CLAUDE/skills"

# Prune stale skill dir links
for link in "$CLAUDE/skills"/*/; do
  link="${link%/}"
  [[ -L "$link" ]] || continue
  target=$(readlink "$link")
  [[ "$target" == "$COPILOT/skills/"* ]] || continue
  [[ -e "$target" ]] && continue
  log_remove "$(basename "$link") (stale → $target)"
  rm "$link"
done

# Add/update skill directory links
for src in "$COPILOT/skills"/*/; do
  src="${src%/}"
  name=$(basename "$src")
  [[ "$name" == "archive" ]] && continue
  [[ -L "$src" ]] && continue  # skip symlinks — real skill dirs only
  [[ -f "$src/SKILL.md" ]] || continue
  dest="$CLAUDE/skills/$name"
  # Normalize readlink output (strip trailing slash) before comparing
  current_target=$(readlink "$dest" 2>/dev/null | sed 's|/$||')
  if [[ -L "$dest" ]] && [[ "$current_target" == "$src" ]]; then
    log_skip "$name"
  else
    rm -f "$dest"          # remove existing symlink/file before linking
    ln -sf "$src" "$dest"  # -sf safe now that dest is gone
    log_add "$name → $src"
  fi
done

# ── Commands (slash commands) ─────────────────────────────────────────────────
echo ""
echo "Commands  ($COPILOT/skills → $CLAUDE/commands)"
mkdir -p "$CLAUDE/commands"

# Prune stale command links
for link in "$CLAUDE/commands"/*.md; do
  [[ -L "$link" ]] || continue
  target=$(readlink "$link")
  [[ "$target" == "$COPILOT/skills/"* ]] || continue
  [[ -e "$target" ]] && continue
  log_remove "$(basename "$link") (stale → $target)"
  rm "$link"
done

# Add/update command links
for src in "$COPILOT/skills"/*/SKILL.md; do
  [[ -f "$src" ]] || continue
  name=$(basename "$(dirname "$src")")
  [[ "$name" == "archive" ]] && continue
  dest="$CLAUDE/commands/${name}.md"
  if [[ -L "$dest" ]] && [[ "$(readlink "$dest")" == "$src" ]]; then
    log_skip "$name"
  else
    ln -sf "$src" "$dest"
    log_add "$name.md → $src"
  fi
done

# ── Summary ───────────────────────────────────────────────────────────────────
echo ""
echo "Done — added $ADDED, removed $REMOVED, unchanged $SKIPPED"
