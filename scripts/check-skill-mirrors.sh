#!/bin/sh
# Fails if the skill mirrors drift from the canonical .agents/skills/.
# Skills git ignores (third-party, restored from skills-lock.json) are skipped.
# Usage: scripts/check-skill-mirrors.sh   (from any directory)
set -u

root=$(cd "$(dirname "$0")/.." && pwd)
canonical="$root/.agents/skills"
status=0

excludes=""
for dir in "$canonical"/*/; do
  name=$(basename "$dir")
  if git -C "$root" check-ignore -q ".agents/skills/$name"; then
    excludes="$excludes -x $name"
  fi
done

for mirror in .claude/skills .opencode/skills; do
  # shellcheck disable=SC2086 # $excludes is a list of -x flags
  if ! diff -r $excludes "$canonical" "$root/$mirror"; then
    echo "DRIFT: $mirror differs from .agents/skills (copy the canonical files over it)" >&2
    status=1
  fi
done

[ "$status" -eq 0 ] && echo "OK: .claude/skills and .opencode/skills match .agents/skills"
exit "$status"
