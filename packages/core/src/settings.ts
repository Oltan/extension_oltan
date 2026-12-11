/**
 * Ortak ayarlar. Öncelik sırası:
 *   ortam değişkeni > agent'a özel ayar (plugin options vb.) > ~/.config/sirket-ai/config.json > varsayılan
 *
 * ~/.config/sirket-ai/config.json tüm paketlerin ortak dosyasıdır (izin 600). init burada API anahtarını
 * ve init'te verilen ayarları saklar; plugin'i olmayan agent'ların sync komutu anahtarı buradan okur.
 */
import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { readJSON, writeJSON } from "./fsutil.js"

export const DEFAULT_BASE_URL = "https://llm.sirket.com/v1"
export const DEFAULT_PROVIDER_ID = "sirket"
export const DEFAULT_NAME = "Şirket LLM"

export type Env = Record<string, string | undefined>

export type Settings = {
  baseURL: string
  providerId: string
  name: string
  include?: string
  exclude?: string
  caFile?: string
}

export type SharedConfig = Partial<Settings> & { apiKey?: string }

export function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined
}

export function expandHome(p: string): string {
  return p === "~" || p.startsWith("~/") || p.startsWith("~\\") ? join(homedir(), p.slice(1)) : p
}

export const xdgConfig = (env: Env = process.env) => env.XDG_CONFIG_HOME || join(homedir(), ".config")
export const xdgData = (env: Env = process.env) => env.XDG_DATA_HOME || join(homedir(), ".local", "share")
export const xdgCache = (env: Env = process.env) => env.XDG_CACHE_HOME || join(homedir(), ".cache")

export const sharedDir = (env: Env = process.env) => join(xdgConfig(env), "sirket-ai")
export const sharedConfigFile = (env: Env = process.env) => join(sharedDir(env), "config.json")

/** Ortak dosyayı okur; yoksa ya da bozuksa {} döner. Senkron: plugin'lerin ilk anında da kullanılabilir. */
export function readSharedConfig(env: Env = process.env): SharedConfig {
  try {
    const v = JSON.parse(readFileSync(sharedConfigFile(env), "utf8"))
    return v && typeof v === "object" && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}

/** Ortak dosyaya alanları yazar (undefined olanlar silinir), izin 600. */
export async function updateSharedConfig(patch: SharedConfig, env: Env = process.env) {
  const file = sharedConfigFile(env)
  const cur = ((await readJSON(file)) ?? {}) as Record<string, unknown>
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || v === "") delete cur[k]
    else cur[k] = v
  }
  await writeJSON(file, cur, 0o600)
  return file
}

export function resolveSettings(options: Record<string, unknown> = {}, env: Env = process.env): Settings {
  const shared = readSharedConfig(env)
  const pick = (envName: string, key: keyof Settings) =>
    str(env[envName]) ?? str(options[key]) ?? str(shared[key])
  return {
    baseURL: (pick("COMPANY_LLM_BASE_URL", "baseURL") ?? DEFAULT_BASE_URL).replace(/\/+$/, ""),
    providerId: pick("COMPANY_LLM_PROVIDER_ID", "providerId") ?? DEFAULT_PROVIDER_ID,
    name: pick("COMPANY_LLM_NAME", "name") ?? DEFAULT_NAME,
    include: pick("COMPANY_LLM_INCLUDE", "include"),
    exclude: pick("COMPANY_LLM_EXCLUDE", "exclude"),
    caFile: pick("COMPANY_LLM_CA_FILE", "caFile"),
  }
}

/** Ortak dosyadaki ya da ortamdaki anahtar. Agent'ın kendi deposu ayrıca kontrol edilir. */
export function sharedApiKey(env: Env = process.env): string | undefined {
  return str(env.COMPANY_LLM_API_KEY) ?? str(readSharedConfig(env).apiKey)
}

/** https://host/v1 → https://host (Anthropic uyumlu istemciler /v1'i kendileri ekler). */
export function gatewayRoot(baseURL: string) {
  return baseURL.replace(/\/+$/, "").replace(/\/v1$/, "")
}
