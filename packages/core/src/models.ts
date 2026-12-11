/** Model listesini çekme, chat/completions filtresi ve önbellek. */
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { getJSON, loadCA } from "./http.js"
import { str, xdgCache, type Env, type Settings } from "./settings.js"

export type ModelInfo = {
  id: string
  name: string
  toolCall: boolean
  vision: boolean
  reasoning: boolean
  context: number
  output: number
}

// chat/completions OLMAYAN modelleri id'sinden yakalamak için (metadata yoksa kullanılır)
const NON_CHAT_ID =
  /(embed|embedding|rerank|whisper|transcri|tts|speech|audio|dall-?e|image|imagen|stable-?diffusion|flux|sora|veo|moderation|realtime|search-api|babbage|davinci-00|ada-00|clip|ocr)/i

const lower = (v: unknown) => (typeof v === "string" ? v.toLowerCase() : undefined)

/** true: chat/completions var, false: yok, undefined: metadata'dan anlaşılmıyor */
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

export function isChatModel(m: any, s: Pick<Settings, "include" | "exclude">): boolean {
  const id: string = m.id
  if (s.include && !new RegExp(s.include, "i").test(id)) return false
  if (s.exclude && new RegExp(s.exclude, "i").test(id)) return false
  return chatFromMetadata(m) ?? !NON_CHAT_ID.test(id)
}

const num = (...vals: unknown[]) => vals.find((v): v is number => typeof v === "number" && v > 0)
const bool = (...vals: unknown[]) => vals.find((v): v is boolean => typeof v === "boolean")

export function toModelInfo(m: any): ModelInfo {
  const context = num(m.max_input_tokens, m.context_length, m.context_window, m.max_context_length, m.max_model_len) ?? 128000
  const output = num(m.max_output_tokens, m.max_completion_tokens, m.top_provider?.max_completion_tokens, m.max_tokens) ?? 8192
  return {
    id: m.id,
    name: str(m.display_name) ?? str(m.name) ?? m.id,
    toolCall: bool(m.supports_function_calling, m.capabilities?.function_calling, m.capabilities?.tool_calls) ?? true,
    vision: bool(m.supports_vision, m.capabilities?.vision) ?? false,
    reasoning: bool(m.supports_reasoning, m.capabilities?.reasoning) ?? /\b(o\d|r1|reason|think)/i.test(m.id),
    context,
    output: Math.min(output, context),
  }
}

// LiteLLM gibi gateway'ler /model/info ile mode/limit bilgisini verir; yoksa sessizce atla.
async function fetchModelInfo(s: Settings, apiKey: string, ca?: string): Promise<Map<string, any>> {
  const map = new Map<string, any>()
  const root = s.baseURL.replace(/\/v1$/, "")
  for (const url of [...new Set([`${s.baseURL}/model/info`, `${root}/model/info`])]) {
    try {
      const body = await getJSON(url, apiKey, ca, 5000)
      for (const item of body?.data ?? []) {
        const id = item?.model_name ?? item?.id
        if (id) map.set(id, { ...(item.model_info ?? {}), ...item })
      }
      if (map.size) return map
    } catch {}
  }
  return map
}

export async function fetchChatModels(
  s: Settings,
  apiKey: string,
  ca?: string,
): Promise<{ total: number; models: ModelInfo[] }> {
  const body = await getJSON(`${s.baseURL}/models`, apiKey, ca)
  const list: any[] = Array.isArray(body) ? body : (body?.data ?? body?.models ?? [])
  const info = await fetchModelInfo(s, apiKey, ca)
  const models: ModelInfo[] = []
  for (const raw of list) {
    const id = raw?.id ?? raw?.name
    if (typeof id !== "string") continue
    const m = { ...(info.get(id) ?? {}), ...raw, id }
    if (isChatModel(m, s)) models.push(toModelInfo(m))
  }
  models.sort((a, b) => a.id.localeCompare(b.id))
  return { total: list.length, models }
}

// --------------------------------------------------------------------------- önbellek

export type Cache = { fetchedAt: string; baseURL: string; models: ModelInfo[] }

export const cacheFile = (providerId: string, env: Env = process.env) =>
  join(xdgCache(env), "sirket-ai", `${providerId}-models.json`)

export async function readCache(s: Settings, env: Env = process.env): Promise<Cache | undefined> {
  try {
    const c = JSON.parse(await readFile(cacheFile(s.providerId, env), "utf8")) as Cache
    return c.baseURL === s.baseURL && Array.isArray(c.models) ? c : undefined
  } catch {
    return undefined
  }
}

export async function writeCache(s: Settings, models: ModelInfo[], env: Env = process.env) {
  try {
    const file = cacheFile(s.providerId, env)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, JSON.stringify({ fetchedAt: new Date().toISOString(), baseURL: s.baseURL, models }, null, 2))
  } catch {}
}

export type LoadResult = {
  models: ModelInfo[]
  total?: number
  /** Sunucuya ulaşılamadıysa hata; models bu durumda önbellekten gelir (varsa). */
  error?: unknown
  cachedAt?: string
}

/** Modelleri çeker; başarısız olursa son başarılı listeyi döndürür. */
export async function loadModels(s: Settings, apiKey: string): Promise<LoadResult> {
  try {
    const ca = await loadCA(s.caFile)
    const r = await fetchChatModels(s, apiKey, ca)
    await writeCache(s, r.models)
    return r
  } catch (error) {
    const cache = await readCache(s)
    return { models: cache?.models ?? [], error, cachedAt: cache?.fetchedAt }
  }
}

/** Öntanımlı model seçimi: tercih listesindeki ilk eşleşen, yoksa ilk model. */
export function pickDefault(models: ModelInfo[], prefer: RegExp[] = []): string | undefined {
  for (const re of prefer) {
    const m = models.find((x) => re.test(x.id))
    if (m) return m.id
  }
  return models[0]?.id
}
