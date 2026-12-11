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
- The plugin loaders stay dynamic `import()`s (a static import evaluates the plugin at every server start).
- `prettier`, `prettier-plugin-java`, `@prettier/plugin-php`, `prettier-plugin-sh` and `sh-syntax` are pinned exactly in `package.json`; `sh-syntax` equals the version `prettier-plugin-sh` resolves. `prettier-plugin-sh` 0.20.2 resolves `sh-syntax` 0.7.0 (and `@reteps/dockerfmt` for Dockerfiles, which no language of this plugin uses); after any bump of the pair, run the shell test in `bundled-plugins.test.ts` and format a `.sh` through the built server. Dependabot ignores all five (`.github/dependabot.yml`): a bump is a build-input change and needs a version bump in the same PR.
- The bundle output must be reproducible on every machine (minified, no comments, content-hashed chunk names): CI and Sync build it fresh.
- Three wasm files ship (two of prettier-plugin-java beside its chunk in `mcp/vendor/`, sh-syntax's `main.wasm` in `mcp/`, one directory above the chunks) and must stay mode 0644.
