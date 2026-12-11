/** CA destekli HTTP. Bun'da (opencode/kilo plugin'leri) fetch, Node'da node:https kullanılır. */
import { readFile } from "node:fs/promises"
import * as http from "node:http"
import * as https from "node:https"
import { rootCertificates } from "node:tls"
import { expandHome } from "./settings.js"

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
    public body?: string,
  ) {
    super(message)
  }
}

const isBun = typeof (globalThis as any).Bun !== "undefined"

export type RequestOptions = {
  method?: string
  headers?: Record<string, string>
  body?: string
  ca?: string
  timeoutMs?: number
}

/** JSON isteği. `ca` verilirse sistem kök sertifikalarına EK olarak güvenilir. */
export async function requestJSON(url: string, o: RequestOptions = {}): Promise<any> {
  const timeoutMs = o.timeoutMs ?? 8000
  const headers = { Accept: "application/json", ...(o.body ? { "Content-Type": "application/json" } : {}), ...o.headers }
  const cas = o.ca ? [...rootCertificates, o.ca] : undefined

  if (isBun) {
    const res = await fetch(url, {
      method: o.method ?? "GET",
      headers,
      body: o.body,
      signal: AbortSignal.timeout(timeoutMs),
      ...(cas ? { tls: { ca: cas } } : {}),
    } as RequestInit)
    const text = await res.text()
    if (!res.ok) throw new HttpError(res.status, `${url} -> HTTP ${res.status} ${res.statusText}`, text)
    return parse(url, text)
  }

  return new Promise((resolve, reject) => {
    const u = new URL(url)
    const mod = u.protocol === "http:" ? http : https
    const req = mod.request(
      u,
      { method: o.method ?? "GET", headers, ...(cas ? { ca: cas } : {}), timeout: timeoutMs },
      (res) => {
        let body = ""
        res.setEncoding("utf8")
        res.on("data", (c) => (body += c))
        res.on("end", () => {
          const status = res.statusCode ?? 0
          if (status < 200 || status >= 300) return reject(new HttpError(status, `${url} -> HTTP ${status}`, body))
          try {
            resolve(parse(url, body))
          } catch (e) {
            reject(e)
          }
        })
      },
    )
    req.on("timeout", () => req.destroy(new Error(`${url} zaman aşımı (${timeoutMs} ms)`)))
    req.on("error", reject)
    if (o.body) req.write(o.body)
    req.end()
  })
}

function parse(url: string, text: string) {
  try {
    return text ? JSON.parse(text) : undefined
  } catch {
    throw new Error(`${url} geçerli JSON döndürmedi`)
  }
}

export function getJSON(url: string, apiKey: string, ca?: string, timeoutMs = 8000) {
  return requestJSON(url, { headers: { Authorization: `Bearer ${apiKey}` }, ca, timeoutMs })
}

/** Kullanıcıya gösterilecek kısa hata açıklaması. */
export function explainError(e: unknown): string {
  const err = e as Error & { code?: string }
  if (e instanceof HttpError && (e.status === 401 || e.status === 403))
    return `API anahtarı reddedildi (HTTP ${e.status}). Anahtarı kontrol edip init'i tekrar çalıştırın.`
  if (/certificate|self[- ]signed|UNABLE_TO_GET_ISSUER|UNABLE_TO_VERIFY|CERT_/i.test(`${err?.code} ${err?.message}`))
    return `TLS sertifika hatası: ${err.message}. Şirket CA sertifikasını init'te (--ca) verin.`
  return `Bağlantı kurulamadı: ${err?.message ?? String(e)}`
}
