/**
 * opencode plugin: şirket LLM gateway'indeki güncel modelleri her açılışta çeker
 * ve chat/completions destekleyenleri opencode config'ine provider olarak ekler.
 *
 * Ayarlar (ortam değişkeni ile ezilebilir):
 *   COMPANY_LLM_BASE_URL     OpenAI uyumlu API adresi (…/v1)
 *   COMPANY_LLM_API_KEY      API anahtarı (yoksa `opencode auth login` ile kaydedilen kullanılır)
 *   COMPANY_LLM_PROVIDER_ID  opencode içindeki provider id'si
 *   COMPANY_LLM_NAME         opencode'da görünen provider adı
 *   COMPANY_LLM_INCLUDE      sadece bu regex'e uyan model id'leri (opsiyonel)
 *   COMPANY_LLM_EXCLUDE      bu regex'e uyan model id'lerini at (opsiyonel)
 */
import type { Plugin } from "@opencode-ai/plugin"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

// ---- Şirkete göre düzenlenecek varsayılanlar --------------------------------
const DEFAULTS = {
  baseURL: "https://llm.sirket.com/v1",
  providerId: "sirket",
  name: "Şirket LLM",
}
// ---------------------------------------------------------------------------

const env = process.env
const BASE_URL = (env.COMPANY_LLM_BASE_URL || DEFAULTS.baseURL).replace(/\/+$/, "")
const PROVIDER_ID = env.COMPANY_LLM_PROVIDER_ID || DEFAULTS.providerId
const PROVIDER_NAME = env.COMPANY_LLM_NAME || DEFAULTS.name
const FETCH_TIMEOUT_MS = 8000

const DATA_DIR = join(env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "opencode")
const CACHE_FILE = join(env.XDG_CACHE_HOME || join(homedir(), ".cache"), "opencode", `${PROVIDER_ID}-models.json`)

// chat/completions OLMAYAN modelleri id'sinden yakalamak için (metadata yoksa kullanılır)
const NON_CHAT_ID =
  /(embed|embedding|rerank|whisper|transcri|tts|speech|audio|dall-?e|image|imagen|stable-?diffusion|flux|sora|veo|moderation|omni-moderation|realtime|search-api|babbage|davinci-00|ada-00|clip|ocr)/i

type ModelEntry = {
  id: string
  name: string
  tool_call: boolean
  attachment: boolean
  reasoning: boolean
  limit: { context: number; output: number }
}

type Cache = { fetchedAt: string; baseURL: string; models: Record<string, ModelEntry> }

// --------------------------------------------------------------------------- API key

async function readStoredKey(): Promise<string | undefined> {
  if (env.COMPANY_LLM_API_KEY) return env.COMPANY_LLM_API_KEY
  try {
    const auth = JSON.parse(await readFile(join(DATA_DIR, "auth.json"), "utf8"))
    const entry = auth?.[PROVIDER_ID]
    if (entry?.type === "api" && typeof entry.key === "string" && entry.key) return entry.key
  } catch {}
  return undefined
}

// --------------------------------------------------------------------------- HTTP

async function getJSON(url: string, apiKey: string): Promise<any> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status} ${res.statusText}`)
  return res.json()
}

// LiteLLM gibi gateway'ler /model/info ile mode/limit bilgisini verir; yoksa sessizce atla.
async function fetchModelInfo(apiKey: string): Promise<Map<string, any>> {
  const map = new Map<string, any>()
  const root = BASE_URL.replace(/\/v1$/, "")
  for (const url of [`${BASE_URL}/model/info`, `${root}/model/info`]) {
    try {
      const body = await getJSON(url, apiKey)
      for (const item of body?.data ?? []) {
        const id = item?.model_name ?? item?.id
        if (id) map.set(id, { ...(item.model_info ?? {}), ...item })
      }
      if (map.size) return map
    } catch {}
  }
  return map
}

// --------------------------------------------------------------------------- filtre

function lower(v: unknown) {
  return typeof v === "string" ? v.toLowerCase() : undefined
}

/** true: chat/completions destekliyor, false: desteklemiyor, undefined: metadata'dan anlaşılmıyor */
function chatFromMetadata(m: any): boolean | undefined {
  const caps = m?.capabilities
  if (caps && typeof caps === "object" && !Array.isArray(caps)) {
    for (const k of ["chat_completions", "chat_completion", "chat"]) if (typeof caps[k] === "boolean") return caps[k]
  }
  if (Array.isArray(caps)) return caps.some((c: any) => /chat/i.test(String(c)))

  const endpoints = m?.supported_endpoints ?? m?.endpoints ?? m?.supported_generation_methods
  if (Array.isArray(endpoints) && endpoints.length)
    return endpoints.some((e: any) => /chat|generateContent/i.test(String(e?.path ?? e?.name ?? e)))

  const mode = lower(m?.mode) ?? lower(m?.task) ?? lower(m?.type) ?? lower(m?.model_type)
  if (mode && mode !== "model") return /chat|llm|text-generation|completion|responses/.test(mode)
  return undefined
}

function isChatModel(m: any): boolean {
  const id: string = m.id
  if (env.COMPANY_LLM_INCLUDE && !new RegExp(env.COMPANY_LLM_INCLUDE, "i").test(id)) return false
  if (env.COMPANY_LLM_EXCLUDE && new RegExp(env.COMPANY_LLM_EXCLUDE, "i").test(id)) return false
  return chatFromMetadata(m) ?? !NON_CHAT_ID.test(id)
}

function num(...vals: unknown[]): number | undefined {
  for (const v of vals) if (typeof v === "number" && v > 0) return v
  return undefined
}

function toEntry(m: any): ModelEntry {
  const context = num(m.max_input_tokens, m.context_length, m.context_window, m.max_context_length, m.max_model_len) ?? 128000
  const output = num(m.max_output_tokens, m.max_completion_tokens, m.top_provider?.max_completion_tokens, m.max_tokens) ?? 8192
  return {
    id: m.id,
    name: m.display_name ?? m.name ?? m.id,
    tool_call: m.supports_function_calling ?? m.capabilities?.function_calling ?? m.capabilities?.tool_calls ?? true,
    attachment: m.supports_vision ?? m.capabilities?.vision ?? false,
    reasoning: m.supports_reasoning ?? m.capabilities?.reasoning ?? /\b(o\d|r1|reason|think)/i.test(m.id),
    limit: { context, output: Math.min(output, context) },
  }
}

async function fetchChatModels(apiKey: string): Promise<Record<string, ModelEntry>> {
  const body = await getJSON(`${BASE_URL}/models`, apiKey)
  const list: any[] = Array.isArray(body) ? body : (body?.data ?? body?.models ?? [])
  const info = await fetchModelInfo(apiKey)

  const models: Record<string, ModelEntry> = {}
  for (const raw of list) {
    const id = raw?.id ?? raw?.name
    if (typeof id !== "string") continue
    const m = { ...(info.get(id) ?? {}), ...raw, id }
    if (isChatModel(m)) models[id] = toEntry(m)
  }
  return models
}

// --------------------------------------------------------------------------- cache

async function readCache(): Promise<Cache | undefined> {
  try {
    const c = JSON.parse(await readFile(CACHE_FILE, "utf8")) as Cache
    return c.baseURL === BASE_URL ? c : undefined
  } catch {
    return undefined
  }
}

async function writeCache(models: Record<string, ModelEntry>) {
  try {
    await mkdir(dirname(CACHE_FILE), { recursive: true })
    const c: Cache = { fetchedAt: new Date().toISOString(), baseURL: BASE_URL, models }
    await writeFile(CACHE_FILE, JSON.stringify(c, null, 2))
  } catch {}
}

// --------------------------------------------------------------------------- plugin

export const CompanyModelsPlugin: Plugin = async ({ client }) => {
  const log = (level: "info" | "warn" | "error", message: string) =>
    client.app.log({ body: { service: "company-models", level, message } }).catch(() => {})

  let notice: { message: string; variant: "info" | "warning" | "error" } | undefined

  return {
    // `opencode auth login` listesinde şirket provider'ı çıkar ve API key'i sorar.
    auth: {
      provider: PROVIDER_ID,
      methods: [{ type: "api", label: `${PROVIDER_NAME} API anahtarı` }],
      loader: async (getAuth) => {
        const auth = await getAuth().catch(() => undefined)
        if (auth?.type === "api") return { apiKey: auth.key }
        return env.COMPANY_LLM_API_KEY ? { apiKey: env.COMPANY_LLM_API_KEY } : {}
      },
    },

    // Her açılışta çalışır: modelleri çekip config.provider[PROVIDER_ID]'yi doldurur.
    config: async (config) => {
      const apiKey = await readStoredKey()
      let models: Record<string, ModelEntry> = {}

      if (!apiKey) {
        notice = {
          variant: "warning",
          message: `${PROVIDER_NAME}: API anahtarı yok. "opencode auth login" ile "${PROVIDER_NAME}" seçip anahtarınızı girin.`,
        }
      } else {
        try {
          models = await fetchChatModels(apiKey)
          await writeCache(models)
          await log("info", `${Object.keys(models).length} chat modeli yüklendi (${BASE_URL})`)
        } catch (err) {
          const cache = await readCache()
          models = cache?.models ?? {}
          const msg = `${PROVIDER_NAME}: model listesi alınamadı (${(err as Error).message}).` +
            (cache ? ` ${cache.fetchedAt} tarihli önbellek kullanılıyor.` : "")
          notice = { variant: cache ? "warning" : "error", message: msg }
          await log("warn", msg)
        }
      }

      const existing = (config.provider ??= {})[PROVIDER_ID] ?? {}
      config.provider[PROVIDER_ID] = {
        ...existing,
        name: existing.name ?? PROVIDER_NAME,
        npm: existing.npm ?? "@ai-sdk/openai-compatible",
        options: {
          baseURL: BASE_URL,
          ...(apiKey ? { apiKey } : {}),
          ...existing.options,
        },
        // Kullanıcının elle yazdığı model ayarları otomatik gelenlerin üstüne yazılır.
        models: mergeModels(models, existing.models ?? {}),
      }
    },

    // Uyarıyı TUI açıldıktan sonra toast olarak göster.
    event: async ({ event }) => {
      if (!notice || event.type !== "server.connected") return
      const { message, variant } = notice
      notice = undefined
      await client.tui.showToast({ body: { message, variant } }).catch(() => {})
    },
  }
}

function mergeModels(auto: Record<string, ModelEntry>, manual: Record<string, any>) {
  const out: Record<string, any> = { ...auto }
  for (const [id, m] of Object.entries(manual)) out[id] = { ...(auto[id] ?? {}), ...m }
  return out
}
