/**
 * opencode 1.x ve onun fork'u Kilo için ortak plugin ve init yardımcıları.
 * İkisi de aynı plugin API'sini (`{ id, server }`, config/auth hook'ları) ve aynı dosya düzenini kullanır;
 * yalnızca klasör adları ve ortam değişkeni önekleri farklıdır.
 */
import type { Hooks, Plugin, PluginModule } from "@opencode-ai/plugin"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { editJSONC, parseJSONC, readJSON, readText, writeJSON } from "./fsutil.js"
import { explainError } from "./http.js"
import { loadModels, type ModelInfo } from "./models.js"
import { resolveSettings, sharedApiKey, str, xdgConfig, xdgData, type Settings } from "./settings.js"

export type V1App = {
  /** Klasör adı: "opencode" | "kilo" */
  app: string
  packageName: string
  /** Komut adı: "opencode" | "kilo" */
  bin: string
  /** Aranacak config dosyaları (öncelik sırasıyla). İlki yoksa oluşturulur. */
  configFiles: string[]
}

export const v1Paths = (a: V1App) => ({
  configDir: join(xdgConfig(), a.app),
  authFile: join(xdgData(), a.app, "auth.json"),
})

export function v1ConfigFile(a: V1App): string {
  const dir = v1Paths(a).configDir
  return a.configFiles.map((f) => join(dir, f)).find(existsSync) ?? join(dir, a.configFiles[0])
}

// --------------------------------------------------------------------------- anahtar

export async function readV1Key(a: V1App, providerId: string): Promise<string | undefined> {
  try {
    const entry = (await readJSON(v1Paths(a).authFile))?.[providerId]
    if (entry?.type === "api" && str(entry.key)) return entry.key
  } catch {}
  return undefined
}

/** auth.json'a {type:"api", key} yazar; diğer kayıtlar korunur, izin 600. */
export async function saveV1Key(a: V1App, providerId: string, key: string, file = v1Paths(a).authFile) {
  const data = (await readJSON(file)) ?? {}
  data[providerId] = { type: "api", key }
  await writeJSON(file, data, 0o600)
  return file
}

// --------------------------------------------------------------------------- config

function specName(entry: unknown): string | undefined {
  const spec = Array.isArray(entry) ? entry[0] : entry
  return typeof spec === "string" ? spec : undefined
}

export const isPackage = (pkg: string, spec: string | undefined) =>
  !!spec && (spec === pkg || spec.startsWith(`${pkg}@`))

/**
 * Config dosyasına plugin'i ekler (varsa dokunmaz) ve "autoupdate": false yapar.
 * Yorumlar ve biçim korunur (JSONC). `options` boş değilse plugin [paket, options] olarak eklenir;
 * plugin zaten varsa options onunkiyle birleştirilir.
 */
export async function updateV1Config(a: V1App, options: Record<string, string>, file = v1ConfigFile(a)) {
  const cfg = parseJSONC(await readText(file)) ?? {}
  const plugins: unknown[] = Array.isArray(cfg.plugin) ? cfg.plugin : []
  const idx = plugins.findIndex((p) => isPackage(a.packageName, specName(p)))
  const edits: Array<{ path: (string | number)[]; value: unknown; append?: boolean }> = []
  const hasOptions = Object.keys(options).length > 0

  if (!existsSync(file)) edits.push({ path: ["$schema"], value: a.app === "opencode" ? "https://opencode.ai/config.json" : undefined })
  if (idx < 0) {
    const entry = hasOptions ? [a.packageName, options] : a.packageName
    edits.push(Array.isArray(cfg.plugin) ? { path: ["plugin", -1], value: entry, append: true } : { path: ["plugin"], value: [entry] })
  } else if (hasOptions) {
    const cur = plugins[idx]
    const prev = Array.isArray(cur) && cur[1] && typeof cur[1] === "object" ? cur[1] : {}
    edits.push({ path: ["plugin", idx], value: [specName(cur), { ...prev, ...options }] })
  }
  if (cfg.autoupdate !== false) edits.push({ path: ["autoupdate"], value: false })

  const changed = await editJSONC(file, edits.filter((e) => e.value !== undefined))
  return { file, pluginAdded: idx < 0, optionsUpdated: idx >= 0 && hasOptions, autoupdateChanged: cfg.autoupdate !== false, changed }
}

export function readV1Options(a: V1App): Record<string, unknown> {
  try {
    const cfg = parseJSONC(readFileSync(v1ConfigFile(a), "utf8"))
    for (const p of cfg?.plugin ?? []) if (Array.isArray(p) && isPackage(a.packageName, specName(p))) return p[1] ?? {}
  } catch {}
  return {}
}

// --------------------------------------------------------------------------- plugin

type Notice = { message: string; variant: "info" | "warning" | "error" }

const toV1Model = (m: ModelInfo) => ({
  id: m.id,
  name: m.name,
  tool_call: m.toolCall,
  attachment: m.vision,
  reasoning: m.reasoning,
  limit: { context: m.context, output: m.output },
})

function mergeModels(auto: Record<string, any>, manual: Record<string, any>) {
  const out: Record<string, any> = { ...auto }
  for (const [id, m] of Object.entries(manual)) out[id] = { ...(auto[id] ?? {}), ...m }
  return out
}

/**
 * Plugin modülü. Yalnızca default export olarak verilmelidir: opencode named export'ları
 * eski (legacy) plugin fonksiyonu sanıp çağırır.
 */
export function createV1Plugin(a: V1App): PluginModule {
  const server: Plugin = async ({ client }, options) => {
    const s: Settings = resolveSettings(options ?? {})
    const log = (level: "info" | "warn" | "error", message: string) =>
      client.app.log({ body: { service: "sirket-models", level, message } }).catch(() => {})

    let toastScheduled = false
    /**
     * Plugin'ler TUI'den önce yüklenir ve TUI'nin bağlandığını bildiren bir olay plugin'lere gelmez
     * (opencode 1.19.6'da test edildi). TUI hazır olmadan gönderilen toast kaybolur; bu yüzden aynı toast
     * birkaç kez gönderilir. Metin aynı olduğu için ekranda tek toast olarak görünür.
     */
    const showNotice = (notice: Notice) => {
      if (toastScheduled) return
      toastScheduled = true
      for (const ms of [1500, 3000, 6000, 10000]) {
        const t = setTimeout(() => {
          client.tui
            .showToast({ body: { title: s.name, message: notice.message, variant: notice.variant, duration: 15000 } })
            .catch(() => {})
        }, ms)
        ;(t as any).unref?.()
      }
    }

    const readKey = async () =>
      str(process.env.COMPANY_LLM_API_KEY) ?? (await readV1Key(a, s.providerId)) ?? sharedApiKey()

    const hooks: Hooks = {
      // `<bin> auth login` listesinde şirket provider'ı çıkar ve API anahtarını sorar.
      auth: {
        provider: s.providerId,
        methods: [{ type: "api", label: `${s.name} API anahtarı` }],
        loader: async (getAuth) => {
          const auth = await getAuth().catch(() => undefined)
          if (auth?.type === "api") return { apiKey: auth.key }
          const key = await readKey()
          return key ? { apiKey: key } : {}
        },
      },

      // Her açılışta çalışır: modelleri çekip config.provider[providerId]'yi doldurur.
      config: async (config) => {
        const apiKey = await readKey()
        let models: ModelInfo[] = []
        let notice: Notice | undefined

        if (!apiKey) {
          notice = {
            variant: "warning",
            message: `${s.name}: API anahtarı bulunamadı. Terminalde "npx ${a.packageName} init" veya "${a.bin} auth login" çalıştırın.`,
          }
          await log("warn", notice.message)
        } else {
          const r = await loadModels(s, apiKey)
          models = r.models
          if (r.error) {
            const message =
              `${s.name}: model listesi alınamadı (${explainError(r.error)}).` +
              (r.cachedAt ? ` ${r.cachedAt} tarihli önbellek kullanılıyor.` : "")
            notice = { variant: r.cachedAt ? "warning" : "error", message }
            await log("warn", message)
          } else await log("info", `${models.length}/${r.total} chat modeli yüklendi (${s.baseURL})`)
        }
        if (notice) showNotice(notice)

        const existing = (config.provider ??= {})[s.providerId] ?? {}
        config.provider[s.providerId] = {
          ...existing,
          name: existing.name ?? s.name,
          npm: existing.npm ?? "@ai-sdk/openai-compatible",
          options: { baseURL: s.baseURL, ...(apiKey ? { apiKey } : {}), ...existing.options },
          // Kullanıcının elle yazdığı model ayarları otomatik gelenlerin üstüne yazılır.
          models: mergeModels(Object.fromEntries(models.map((m) => [m.id, toV1Model(m)])), existing.models ?? {}),
        }
      },
    }
    return hooks
  }
  return { id: a.packageName, server }
}
