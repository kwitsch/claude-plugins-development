declare module "claude-code" {
  interface PluginState {
    decide: {
      /** decide's headless mode for this session; absent = off. */
      headless: boolean;
    };
  }
}
