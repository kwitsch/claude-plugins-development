declare module "claude-code" {
  interface BuiltinToolInputs {
    Grep: { pattern?: string };
    Glob: { pattern?: string };
  }
}

export {};
