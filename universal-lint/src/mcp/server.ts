#!/usr/bin/env node
import { readManifestVersion, serveMcp } from "@shared/mcp-core.js";
import { createHandlers } from "./handlers.js";
import { buildTools } from "./tools.js";

const h = createHandlers();

serveMcp({ name: "lint", version: readManifestVersion(import.meta.url), tools: buildTools(h), onClose: h.closeAll });
