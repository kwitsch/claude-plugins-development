#!/usr/bin/env bash
# Usage: test-set.sh <from> <to>   (run in a repository that has both refs)
# Prints ALL when a changed file outside every workspace package is no *.md/LICENSE (.github/, config, lockfile, scripts under .claude/,
# any unlisted path), else the names of the packages whose tests read a changed *.md/LICENSE outside the packages: pnpm attributes
# those to the root, not to their readers. pr.yml adds the packages and their dependents to pnpm's git selection.
set -euo pipefail
from=$1 to=$2
# the workspace package dir of a path (pnpm-workspace.yaml: *, development/vitest/*, development/scripts, development/shared); empty for a root file
pkg_dir() {
  case $1 in
  development/vitest/*/*) cut -d/ -f1-3 <<<"$1" ;;
  development/scripts/* | development/shared/*) cut -d/ -f1-2 <<<"$1" ;;
  */*) echo "${1%%/*}" ;;
  esac
}
is_pkg() { git cat-file -e "$from:$1/package.json" 2>/dev/null || git cat-file -e "$to:$1/package.json" 2>/dev/null; }
removed=$(git diff --numstat "$from...$to" -- development/wiki/log.md | cut -f2) # empty when log.md is unchanged
files=$(git -c core.quotePath=false diff --no-renames --name-only "$from...$to") # both paths of a rename
docs=()
while IFS= read -r f; do
  [ -n "$f" ] || continue
  p=$(pkg_dir "$f")
  if [ -n "$p" ] && is_pkg "$p"; then continue; fi # a package file: pnpm selects it
  case $f in
  .github/*)
    echo ALL
    exit 0
    ;;
  development/wiki/log.md) [ "${removed:-0}" = 0 ] || docs+=("$f") ;; # append-only by the wiki's rule: an append is read by no test
  *.md | LICENSE) docs+=("$f") ;;
  *)
    echo ALL
    exit 0
    ;;
  esac
done <<<"$files"
[ ${#docs[@]} -gt 0 ] || exit 0
dirs=$(printf '%s\n' "${docs[@]}" | sed -n 's#^development/wiki/plugins/\([^/]*\)/.*#\1#p') # a plugin's wiki section
args=()
for f in "${docs[@]}"; do args+=(-e "$f"); done
hits=$(git grep -lF "${args[@]}" "$to" -- '*/tests/*' || [ $? -eq 1 ]) # tests naming a changed path; status 1 = no test names it: not an error
while IFS= read -r h; do # "<to>:<path>"; the owning package, not a cut at /tests/ (a nested <pkg>/assets/tests/ has no package.json)
  [ -n "$h" ] && dirs+=$'\n'$(pkg_dir "${h#*:}")
done <<<"$hits"
sort -u <<<"$dirs" | while read -r d; do
  if [ -n "$d" ] && git cat-file -e "$to:$d/package.json" 2>/dev/null; then git show "$to:$d/package.json" | jq -r .name; fi
done
