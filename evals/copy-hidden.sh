#!/bin/sh
# Copies a case's hidden tests ($CASE/hidden/) into the current directory (a worktree). Test files are stored as
# <name>.hidden so a plain `bun test` in this repo never runs them in place; the suffix is dropped on copy.
# Checks call it as: sh "$COPY_HIDDEN"
dst=$(pwd)
cd "$CASE/hidden" || exit 1
find . -type f | while IFS= read -r f; do
  mkdir -p "$dst/$(dirname "$f")" && cp "$f" "$dst/${f%.hidden}" || exit 1
done
