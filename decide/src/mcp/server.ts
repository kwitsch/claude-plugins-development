#!/usr/bin/env node
import { fileURLToPath, URL } from "node:url";
import { readVersion, serve } from "./protocol.ts";

serve({ name: "decide-skills", version: readVersion(import.meta.url), skillsRoot: fileURLToPath(new URL("../mcp-skills/", import.meta.url)) });
