/**
 * Plugin (opencode içinde, Bun) ve init CLI (Node) tarafından ortak kullanılan kod:
 * ayarlar, dosya yolları, API anahtarı okuma, CA destekli HTTP ve model filtresi.
 */
import { readFile } from "node:fs/promises"
import * as http from "node:http"
import * as https from "node:https"
import { homedir } from "node:os"
import { join } from "node:path"
import { rootCertificates } from "node:tls"

export const PACKAGE_NAME = "@sirket/opencode-models"
export const DEFAULT_BASE_URL = "https://llm.sirket.com/v1"
export const DEFAULT_PROVIDER_ID = "sirket"
export const DEFAULT_NAME = "Şirket LLM"

export type Settings = {
  baseURL: string
  providerId: string
  name: string
  include?: string
  exclude?: string
  caFile?: string
}

type Env = Record<string, string | undefined>

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined
}

/**
 * Öncelik: ortam değişkeni > opencode.json plugin options > varsayılan.
 */
export function resolveSettings(options: Record<string, unknown> = {}, env: Env = process.env): Settings {
  return {
    baseURL: (str(env.COMPANY_LLM_BASE_URL) ?? str(options.baseURL) ?? DEFAULT_BASE_URL).replace(/\/+$/, ""),
    providerId: str(env.COMPANY_LLM_PROVIDER_ID) ?? str(options.providerId) ?? DEFAULT_PROVIDER_ID,
    name: str(env.COMPANY_LLM_NAME) ?? str(options.name) ?? DEFAULT_NAME,
    include: str(env.COMPANY_LLM_INCLUDE) ?? str(options.include),
    exclude: str(env.COMPANY_LLM_EXCLUDE) ?? str(options.exclude),
    caFile: str(env.COMPANY_LLM_CA_FILE) ?? str(options.caFile),
  }
}

// --------------------------------------------------------------------------- yollar
// opencode, Windows dahil her platformda XDG yollarını kullanır (~/.config, ~/.local/share, ~/.cache).

export function expandHome(p: string): string {
  return p === "~" || p.startsWith("~/") || p.startsWith("~\\") ? join(homedir(), p.slice(1)) : p
}

export function configDir(env: Env = process.env) {
  return join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "opencode")
}

export function dataDir(env: Env = process.env) {
  return join(env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "opencode")
}

export function cacheFile(providerId: string, env: Env = process.env) {
  return join(env.XDG_CACHE_HOME || join(homedir(), ".cache"), "opencode", `${providerId}-models.json`)
}

export function authFile(env: Env = process.env) {
  return join(dataDir(env), "auth.json")
}

// --------------------------------------------------------------------------- API anahtarı

export async function readStoredKey(providerId: string, env: Env = process.env): Promise<string | undefined> {
  if (str(env.COMPANY_LLM_API_KEY)) return str(env.COMPANY_LLM_API_KEY)
  try {
    const auth = JSON.parse(await readFile(authFile(env), "utf8"))
    const entry = auth?.[providerId]
    if (entry?.type === "api" && typeof entry.key === "string" && entry.key) return entry.key
  } catch {}
  return undefined
}

// --------------------------------------------------------------------------- HTTP

export async function loadCA(caFile?: string): Promise<string | undefined> {
  if (!caFile) return undefined
  const pem = await readFile(expandHome(caFile), "utf8")
  if (!pem.includes("-----BEGIN CERTIFICATE-----")) throw new Error(`${caFile} PEM formatında bir sertifika değil`)
  return pem
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

const isBun = typeof (globalThis as any).Bun !== "undefined"

/**
 * GET + JSON. `ca` verilirse sistem kök sertifikalarına EK olarak güvenilir.
 * Bun'da fetch kullanılır (HTTPS_PROXY/NO_PROXY'ye uyar); Node'da node:https.
 */
export async function getJSON(url: string, apiKey: string, ca?: string, timeoutMs = 8000): Promise<any> {
  const headers = { Authorization: `Bearer ${apiKey}`, Accept: "application/json" }
  const cas = ca ? [...rootCertificates, ca] : undefined

  if (isBun) {
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
      ...(cas ? { tls: { ca: cas } } : {}),
    } as RequestInit)
    if (!res.ok) throw new HttpError(res.status, `${url} -> HTTP ${res.status} ${res.statusText}`)
    return res.json()
  }

  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const mod = u.protocol === "http:" ? http : https
    const req = mod.request(u, { method: "GET", headers, ...(cas ? { ca: cas } : {}), timeout: timeoutMs }, (res) => {
      let body = ""
      res.setEncoding("utf8")
      res.on("data", (c) => (body += c))
      res.on("end", () => {
        const status = res.statusCode ?? 0
        if (status < 200 || status >= 300) return reject(new HttpError(status, `${url} -> HTTP ${status}`))
        try {
          resolve(JSON.parse(body))
        } catch {
          reject(new Error(`${url} geçerli JSON döndürmedi`))
        }
      })
    })
    req.on("timeout", () => req.destroy(new Error(`${url} zaman aşımı (${timeoutMs} ms)`)))
    req.on("error", reject)
    req.end()
  })
}

// --------------------------------------------------------------------------- model filtresi

export type ModelEntry = {
  id: string
  name: string
  tool_call: boolean
  attachment: boolean
  reasoning: boolean
  limit: { context: number; output: number }
}

// chat/completions OLMAYAN modelleri id'sinden yakalamak için (metadata yoksa kullanılır)
const NON_CHAT_ID =
  /(embed|embedding|rerank|whisper|transcri|tts|speech|audio|dall-?e|image|imagen|stable-?diffusion|flux|sora|veo|moderation|realtime|search-api|babbage|davinci-00|ada-00|clip|ocr)/i

function lower(v: unknown) {
  return typeof v === "string" ? v.toLowerCase() : undefined
}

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

function num(...vals: unknown[]): number | undefined {
  for (const v of vals) if (typeof v === "number" && v > 0) return v
  return undefined
}

function bool(...vals: unknown[]): boolean | undefined {
  for (const v of vals) if (typeof v === "boolean") return v
  return undefined
}

function toEntry(m: any): ModelEntry {
  const context = num(m.max_input_tokens, m.context_length, m.context_window, m.max_context_length, m.max_model_len) ?? 128000
  const output = num(m.max_output_tokens, m.max_completion_tokens, m.top_provider?.max_completion_tokens, m.max_tokens) ?? 8192
  return {
    id: m.id,
    name: str(m.display_name) ?? str(m.name) ?? m.id,
    tool_call: bool(m.supports_function_calling, m.capabilities?.function_calling, m.capabilities?.tool_calls) ?? true,
    attachment: bool(m.supports_vision, m.capabilities?.vision) ?? false,
    reasoning: bool(m.supports_reasoning, m.capabilities?.reasoning) ?? /\b(o\d|r1|reason|think)/i.test(m.id),
    limit: { context, output: Math.min(output, context) },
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
): Promise<{ total: number; models: Record<string, ModelEntry> }> {
  const body = await getJSON(`${s.baseURL}/models`, apiKey, ca)
  const list: any[] = Array.isArray(body) ? body : (body?.data ?? body?.models ?? [])
  const info = await fetchModelInfo(s, apiKey, ca)

  const models: Record<string, ModelEntry> = {}
  for (const raw of list) {
    const id = raw?.id ?? raw?.name
    if (typeof id !== "string") continue
    const m = { ...(info.get(id) ?? {}), ...raw, id }
    if (isChatModel(m, s)) models[id] = toEntry(m)
  }
  return { total: list.length, models }
}
