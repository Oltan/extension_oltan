/**
 * @sirket/opencode-models — opencode plugin'i.
 *
 * Her açılışta şirket LLM gateway'inden güncel modelleri çeker, chat/completions
 * destekleyenleri opencode config'ine provider olarak ekler.
 *
 * opencode.json:
 *   "plugin": [["@sirket/opencode-models", { "baseURL": "...", "caFile": "..." }]]
 *
 * NOT: Bu modül yalnızca default export içermelidir. opencode named export'ları
 * eski (legacy) plugin fonksiyonu sanıp çağırır.
 */
import type { Hooks, Plugin, PluginModule } from "@opencode-ai/plugin"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import {
  PACKAGE_NAME,
  cacheFile,
  fetchChatModels,
  loadCA,
  readStoredKey,
  resolveSettings,
  type ModelEntry,
  type Settings,
} from "./core.js"

type Cache = { fetchedAt: string; baseURL: string; models: Record<string, ModelEntry> }
type Notice = { message: string; variant: "info" | "warning" | "error" }

async function readCache(s: Settings): Promise<Cache | undefined> {
  try {
    const c = JSON.parse(await readFile(cacheFile(s.providerId), "utf8")) as Cache
    return c.baseURL === s.baseURL ? c : undefined
  } catch {
    return undefined
  }
}

async function writeCache(s: Settings, models: Record<string, ModelEntry>) {
  try {
    const file = cacheFile(s.providerId)
    await mkdir(dirname(file), { recursive: true })
    const c: Cache = { fetchedAt: new Date().toISOString(), baseURL: s.baseURL, models }
    await writeFile(file, JSON.stringify(c, null, 2))
  } catch {}
}

function mergeModels(auto: Record<string, ModelEntry>, manual: Record<string, any>) {
  const out: Record<string, any> = { ...auto }
  for (const [id, m] of Object.entries(manual)) out[id] = { ...(auto[id] ?? {}), ...m }
  return out
}

const server: Plugin = async ({ client }, options) => {
  const s = resolveSettings(options ?? {})
  const log = (level: "info" | "warn" | "error", message: string) =>
    client.app.log({ body: { service: "sirket-models", level, message } }).catch(() => {})

  let toastScheduled = false
  /**
   * Plugin'ler TUI'den önce yüklenir ve TUI'nin bağlandığını bildiren bir olay plugin'lere
   * gelmez (1.19.6'da test edildi). TUI hazır olmadan gönderilen toast kaybolur; bu yüzden
   * aynı toast birkaç kez gönderilir. Aynı metin olduğu için ekranda tek toast olarak görünür.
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

  const hooks: Hooks = {
    // `opencode auth login` listesinde şirket provider'ı çıkar ve API anahtarını sorar.
    auth: {
      provider: s.providerId,
      methods: [{ type: "api", label: `${s.name} API anahtarı` }],
      loader: async (getAuth) => {
        const auth = await getAuth().catch(() => undefined)
        if (auth?.type === "api") return { apiKey: auth.key }
        const key = await readStoredKey(s.providerId)
        return key ? { apiKey: key } : {}
      },
    },

    // Her açılışta çalışır: modelleri çekip config.provider[providerId]'yi doldurur.
    config: async (config) => {
      const apiKey = await readStoredKey(s.providerId)
      let models: Record<string, ModelEntry> = {}
      let notice: Notice | undefined

      if (!apiKey) {
        notice = {
          variant: "warning",
          message: `${s.name}: API anahtarı bulunamadı. Terminalde "npx ${PACKAGE_NAME} init" veya "opencode auth login" çalıştırın.`,
        }
        await log("warn", notice.message)
      } else {
        try {
          const ca = await loadCA(s.caFile)
          const res = await fetchChatModels(s, apiKey, ca)
          models = res.models
          await writeCache(s, models)
          await log("info", `${Object.keys(models).length}/${res.total} chat modeli yüklendi (${s.baseURL})`)
        } catch (err) {
          const cache = await readCache(s)
          models = cache?.models ?? {}
          const message =
            `${s.name}: model listesi alınamadı (${(err as Error).message}).` +
            (cache ? ` ${cache.fetchedAt} tarihli önbellek kullanılıyor.` : "")
          notice = { variant: cache ? "warning" : "error", message }
          await log("warn", message)
        }
      }
      if (notice) showNotice(notice)

      const existing = (config.provider ??= {})[s.providerId] ?? {}
      config.provider[s.providerId] = {
        ...existing,
        name: existing.name ?? s.name,
        npm: existing.npm ?? "@ai-sdk/openai-compatible",
        options: {
          baseURL: s.baseURL,
          ...(apiKey ? { apiKey } : {}),
          ...existing.options,
        },
        // Kullanıcının opencode.json'da elle yazdığı model ayarları otomatik gelenlerin üstüne yazılır.
        models: mergeModels(models, existing.models ?? {}),
      }
    },

  }
  return hooks
}

const plugin: PluginModule = { id: PACKAGE_NAME, server }
export default plugin
