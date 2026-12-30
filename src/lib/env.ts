// Every key the app can use. Read at call time, so tests can change them.
const get = (k: string) => process.env[k]?.trim() || "";

export const env = {
  password: () => get("APP_PASSWORD"),
  extensionToken: () => get("EXTENSION_TOKEN"),
  dataDir: () => get("DATA_DIR") || "./data",
  claude: () => !!(get("ANTHROPIC_API_KEY") || get("ANTHROPIC_AUTH_TOKEN") || get("ANTHROPIC_PROFILE")),
  model: () => get("AI_MODEL") || "claude-opus-5-6",
  dfs: () => (get("DATAFORSEO_LOGIN") && get("DATAFORSEO_PASSWORD") ? { login: get("DATAFORSEO_LOGIN"), password: get("DATAFORSEO_PASSWORD") } : null),
  dfsBase: () => get("DATAFORSEO_URL") || "https://api.dataforseo.com",
  reddit: () => (get("REDDIT_CLIENT_ID") && get("REDDIT_CLIENT_SECRET") && get("REDDIT_USERNAME") ? { id: get("REDDIT_CLIENT_ID"), secret: get("REDDIT_CLIENT_SECRET"), user: get("REDDIT_USERNAME").replace(/^\/?u\//, "") } : null),
  jobs: () => get("RUN_JOBS") !== "0",
};
