import type { V1App } from "../../core/src/opencode-v1.js"

export const APP: V1App = {
  app: "opencode",
  packageName: "@sirket/opencode-models",
  bin: "opencode",
  configFiles: ["opencode.json", "opencode.jsonc", "config.json"],
}
