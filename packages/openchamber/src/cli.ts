import { existsSync } from "node:fs"
import { join } from "node:path"
import { runCli, ui, bold, type Agent } from "../../core/src/cli.js"
import { editJSONC, parseJSONC, readText } from "../../core/src/fsutil.js"
import { isPackage } from "../../core/src/opencode-v1.js"
import { xdgConfig } from "../../core/src/settings.js"
import { readFileSync } from "node:fs"

const PACKAGE_NAME = "@sirket/openchamber-models"

/** opencode 2.x de ~/.config/opencode/opencode.json(c) okur; plugin listesinin adı "plugins"dir. */
function configFile() {
  const dir = join(xdgConfig(), "opencode")
  return ["opencode.json", "opencode.jsonc", "config.json"].map((f) => join(dir, f)).find(existsSync) ?? join(dir, "opencode.json")
}

const entryName = (e: any): string | undefined => (typeof e === "string" ? e : typeof e?.package === "string" ? e.package : undefined)

function readOptions(): Record<string, unknown> {
  try {
    const cfg = parseJSONC(readFileSync(configFile(), "utf8"))
    for (const p of cfg?.plugins ?? []) if (isPackage(PACKAGE_NAME, entryName(p)) && typeof p === "object") return p.options ?? {}
  } catch {}
  return {}
}

const agent: Agent = {
  packageName: PACKAGE_NAME,
  title: "OpenChamber / opencode 2.x",
  slug: "openchamber",
  askRegistry: true,
  env: { OPENCODE_DISABLE_MODELS_FETCH: "1" },
  readOptions,
  async configure(ctx) {
    const file = configFile()
    try {
      const cfg = parseJSONC(await readText(file)) ?? {}
      const list: unknown[] = Array.isArray(cfg.plugins) ? cfg.plugins : []
      const idx = list.findIndex((p) => isPackage(PACKAGE_NAME, entryName(p)))
      const options = ctx.overrides as Record<string, string>
      const hasOptions = Object.keys(options).length > 0
      const edits: Array<{ path: (string | number)[]; value: unknown; append?: boolean }> = []
      if (idx < 0) {
        const entry = hasOptions ? { package: PACKAGE_NAME, options } : PACKAGE_NAME
        edits.push(Array.isArray(cfg.plugins) ? { path: ["plugins", -1], value: entry, append: true } : { path: ["plugins"], value: [entry] })
      } else if (hasOptions) {
        const cur: any = list[idx]
        edits.push({ path: ["plugins", idx], value: { package: entryName(cur), options: { ...(cur?.options ?? {}), ...options } } })
      }
      if (cfg.autoupdate !== false) edits.push({ path: ["autoupdate"], value: false })
      await editJSONC(file, edits)
      ui.ok(idx < 0 ? `Plugin eklendi ("plugins"): ${file}` : `Plugin zaten ekli${hasOptions ? ", options güncellendi" : ", dokunulmadı"}: ${file}`)
      ui.ok(`"autoupdate": false ${cfg.autoupdate !== false ? "ayarlandı" : "zaten ayarlı"}`)
    } catch (e) {
      ui.warn((e as Error).message)
    }
  },
  finish: (ctx) => [
    `OpenChamber'ı (ya da ${bold("opencode2")}) yeniden başlatın; modeller ${bold(`${ctx.settings.providerId}/…`)} olarak görünecek.`,
    `Anahtarı daha sonra OpenChamber'daki sağlayıcı ayarlarından ya da ${bold(`opencode2 auth login ${ctx.settings.providerId}`)} ile değiştirebilirsiniz.`,
  ],
}

runCli(agent)
