---
paths:
  - "src/mcp/vendor/**"
  - "src/mcp/prettier.ts"
  - "plugin/mcp/vendor/**"
  - "package.json"
  - "tsdown.config.ts"
---

# Vendored bundle: what must hold

- Own code never goes into the bundle: `src/mcp/vendor/index.ts` exports only prettier and the three plugin loaders.
- The plugin loaders stay dynamic `import()`s (a static import evaluates the plugin at every server start; `tests/build.test.ts` checks it).
- `prettier`, `prettier-plugin-java`, `@prettier/plugin-php`, `prettier-plugin-sh` and `sh-syntax` are pinned exactly in `package.json`; `sh-syntax` equals the version `prettier-plugin-sh` resolves. Do not bump `prettier-plugin-sh` past 0.16.1 without checking the bundle. Dependabot ignores all five (`.github/dependabot.yml`): a bump is a build-input change and needs a version bump in the same PR.
- The bundle output must be reproducible on every machine (minified, no comments, content-hashed chunk names): CI and Sync build it fresh.
- Three wasm files ship (two of prettier-plugin-java beside its chunk in `mcp/vendor/`, sh-syntax's `main.wasm` in `mcp/`, one directory above the chunks) and must stay mode 0644.
