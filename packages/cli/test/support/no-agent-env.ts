const SET_FOR_AGENTS_BY_DEVBOX = ["AGENT_BROWSER_ARGS", "CLAUDE_CONFIG_DIR"];

for (const name of SET_FOR_AGENTS_BY_DEVBOX) {
  Reflect.deleteProperty(process.env, name);
}
