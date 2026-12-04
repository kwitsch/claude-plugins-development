---
paths:
  - "src/skills/**"
  - "assets/skills/**"
  - "tests/skill.test.ts"
---

# Skill `universal-format`

- The driver holds no formatting logic: per file it calls `formatPre` as a Write would and writes the returned content back, so languages, exclusions and ignore rules are the hook's.
- Fail open per file; exit 0 on every real run (2 only for a missing or unreadable list file); the printed summary is the signal.
- `disable-model-invocation: true`, no `userConfig`; the skill directory names no other plugin (tested).
- `SKILL.md` must never contain the exclamation-mark-plus-backtick preprocessor sequence (tested).
