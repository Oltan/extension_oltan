/**
 * @sirket/openchamber-models — opencode 2.x plugin'i (OpenChamber opencode 2.x sunucusunu kullanır).
 *
 * Açılışta şirket gateway'inden chat modellerini çeker ve "sirket" provider'ını ekler. OpenChamber'da
 * ya da `opencode auth login sirket` ile anahtar girilince/değişince listeyi yeniden çeker.
 *
 * ~/.config/opencode/opencode.json:
 *   "plugins": ["@sirket/openchamber-models"]   veya   [{ "package": "...", "options": { "baseURL": "..." } }]
 */
import { join } from "node:path"
import { readJSON } from "../../core/src/fsutil.js"
import { explainError } from "../../core/src/http.js"
import { loadModels, type ModelInfo } from "../../core/src/models.js"
import { resolveSettings, sharedApiKey, str, xdgData } from "../../core/src/settings.js"

const PACKAGE_NAME = "@sirket/openchamber-models"
/** opencode 2.x içinde gömülü gelen OpenAI uyumlu sağlayıcı (npm'den paket indirmez). */
const PROVIDER_PACKAGE = "@opencode/ai/providers/openai-compatible"

// @opencode/plugin tiplerinin kullandığımız küçük bir kısmı.
type Credential = { type: string; key?: string }
type Ctx = {
  options?: Record<string, unknown>
  integration: {
    transform(cb: (ed: any) => void): Promise<unknown>
    connection: {
      active(id: string): Promise<unknown | undefined>
      resolve(conn: unknown): Promise<Credential | undefined>
    }
  }
  provider: { transform(cb: (ed: any) => void): Promise<unknown>; reload(): Promise<void> }
  event: { subscribe(o: { types: string[] }): AsyncIterable<unknown> }
}

const toV2Model = (providerID: string, m: ModelInfo) => ({
  id: m.id,
  modelID: m.id,
  providerID,
  name: m.name,
  capabilities: { tools: m.toolCall, input: m.vision ? ["text", "image"] : ["text"], output: ["text"] },
  variants: [],
  time: { released: 0 },
  cost: [],
  status: "active",
  enabled: true,
  limit: { context: m.context, output: m.output },
})

async function legacyKey(providerId: string) {
  try {
    const e = (await readJSON(join(xdgData(), "opencode", "auth.json")))?.[providerId]
    return e?.type === "api" ? str(e.key) : undefined
  } catch {
    return undefined
  }
}

const log = (msg: string) => console.error(`[${PACKAGE_NAME}] ${msg}`)

export default {
  id: PACKAGE_NAME,
  setup: async (ctx: Ctx) => {
    const s = resolveSettings(ctx.options ?? {})
    let models: ModelInfo[] = []
    /** Anahtar opencode'un kendi bağlantısından gelmiyorsa provider ayarına yazılır. */
    let fallbackKey: string | undefined

    async function connectionKey() {
      try {
        const conn = await ctx.integration.connection.active(s.providerId)
        if (!conn) return undefined
        const v = await ctx.integration.connection.resolve(conn)
        return v?.type === "key" ? str(v.key) : undefined
      } catch {
        return undefined
      }
    }

    async function refresh() {
      const fromConn = await connectionKey()
      fallbackKey = fromConn ? undefined : (str(process.env.COMPANY_LLM_API_KEY) ?? sharedApiKey() ?? (await legacyKey(s.providerId)))
      const key = fromConn ?? fallbackKey
      if (!key) {
        models = []
        log(`API anahtarı yok. "npx ${PACKAGE_NAME} init" çalıştırın ya da OpenChamber'da ${s.name} sağlayıcısına bağlanın.`)
        return
      }
      const r = await loadModels(s, key)
      models = r.models
      if (r.error)
        log(`Model listesi alınamadı: ${explainError(r.error)}${r.cachedAt ? ` (${r.cachedAt} tarihli önbellek kullanılıyor)` : ""}`)
    }

    await ctx.integration.transform((ed) => {
      ed.update(s.providerId, (i: any) => {
        i.name = s.name
      })
      ed.method.update({ integrationID: s.providerId, method: { type: "key", label: `${s.name} API anahtarı` } })
    })

    await refresh()

    await ctx.provider.transform((ed) => {
      ed.add({
        info: {
          id: s.providerId,
          integrationID: s.providerId,
          name: s.name,
          activation: "enabled",
          package: PROVIDER_PACKAGE,
          settings: { baseURL: s.baseURL, ...(fallbackKey ? { apiKey: fallbackKey } : {}) },
        },
        models: models.map((m) => toV2Model(s.providerId, m)),
      })
    })

    // Anahtar girilince ya da değişince modelleri yeniden çek.
    ;(async () => {
      for await (const _ of ctx.event.subscribe({ types: ["credential.updated", "credential.switched"] })) {
        await refresh()
        await ctx.provider.reload()
      }
    })().catch(() => {})
  },
}
