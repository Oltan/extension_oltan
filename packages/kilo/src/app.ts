import type { V1App } from "../../core/src/opencode-v1.js"

/** Kilo CLI, opencode'un fork'udur: aynı plugin API'si, farklı klasörler (~/.config/kilo, ~/.local/share/kilo). */
export const APP: V1App = {
  app: "kilo",
  packageName: "@sirket/kilo-models",
  bin: "kilo",
  configFiles: ["kilo.json", "kilo.jsonc", "opencode.json", "opencode.jsonc", "config.json"],
}
