/**
 * @sirket/cline-models — Cline (VS Code eklentisi 4.x ve `cline` CLI) için şirket gateway'i.
 *
 * Cline 4 ayarlarını ~/.cline/data/settings altında tutar: providers.json (anahtar, adres, seçili model)
 * ve models.json (sağlayıcının model listesi). Eklenti ve CLI aynı dosyaları kullanır.
 */
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { runCli, ui, bold, type Agent, type Ctx } from "../../core/src/cli.js"
import { readJSON, writeJSON } from "../../core/src/fsutil.js"
import { pickDefault, type ModelInfo } from "../../core/src/models.js"
import { str } from "../../core/src/settings.js"

const PACKAGE_NAME = "@sirket/cline-models"

function providersFile() {
  if (process.env.CLINE_PROVIDER_SETTINGS_PATH) return process.env.CLINE_PROVIDER_SETTINGS_PATH
  const data = process.env.CLINE_DATA_DIR || join(process.env.CLINE_DIR || join(homedir(), ".cline"), "data")
  return join(data, "settings", "providers.json")
}
const modelsFile = () => join(dirname(providersFile()), "models.json")

const emptyProviders = () => ({ version: 1, modes: {}, providers: {} as Record<string, any> })

function chooseModel(ctx: Ctx, models: ModelInfo[], current?: string) {
  const ids = new Set(models.map((m) => m.id))
  if (ctx.args.model && ids.has(ctx.args.model)) return ctx.args.model
  if (current && ids.has(current)) return current
  return pickDefault(models, [/coder/i, /claude/i, /gpt/i])
}

const toClineModel = (m: ModelInfo) => ({
  id: m.id,
  name: m.name,
  contextWindow: m.context,
  maxTokens: m.output,
  supportsVision: m.vision,
  supportsReasoning: m.reasoning,
  capabilities: ["streaming", ...(m.toolCall ? ["tools"] : []), ...(m.vision ? ["images"] : []), ...(m.reasoning ? ["reasoning"] : [])],
})

async function writeProvider(ctx: Ctx, model: string | undefined, makeDefault: boolean) {
  const file = providersFile()
  const data = (await readJSON(file)) ?? emptyProviders()
  data.providers ??= {}
  const id = ctx.settings.providerId
  const prev = data.providers[id]?.settings ?? {}
  const settings = { ...prev, provider: id, apiKey: ctx.key, baseUrl: ctx.settings.baseURL, ...(model ? { model } : {}) }
  const changed = JSON.stringify(prev) !== JSON.stringify(settings) || (makeDefault && data.lastUsedProvider !== id)
  if (changed) {
    data.providers[id] = { settings, updatedAt: new Date().toISOString(), tokenSource: "manual" }
    if (makeDefault) data.lastUsedProvider = id
    await writeJSON(file, data, 0o600)
  }
  return { file, changed }
}

const agent: Agent = {
  packageName: PACKAGE_NAME,
  title: "Cline",
  slug: "cline",
  readKey: async (s) => {
    try {
      return str((await readJSON(providersFile()))?.providers?.[s.providerId]?.settings?.apiKey)
    } catch {
      return undefined
    }
  },

  async configure(ctx) {
    const { file } = await writeProvider(ctx, undefined, true)
    ui.ok(`Sağlayıcı "${ctx.settings.providerId}" eklendi ve seçildi: ${file} (izin 600)`)
  },

  async sync(ctx, models) {
    const s = ctx.settings
    const cur = (await readJSON(providersFile()).catch(() => undefined))?.providers?.[s.providerId]?.settings?.model
    const model = chooseModel(ctx, models, cur)
    const p = await writeProvider(ctx, model, false)

    const file = modelsFile()
    const data = (await readJSON(file)) ?? { version: 1, providers: {} }
    data.providers ??= {}
    const entry = {
      provider: {
        name: s.name,
        baseUrl: s.baseURL,
        defaultModelId: model,
        protocol: "openai-chat",
        client: "openai-compatible",
        capabilities: ["tools", "streaming"],
      },
      models: Object.fromEntries(models.map((m) => [m.id, toClineModel(m)])),
    }
    const changed = JSON.stringify(data.providers[s.providerId]) !== JSON.stringify(entry)
    if (changed) {
      data.providers[s.providerId] = entry
      await writeJSON(file, data)
    }
    return { changed: changed || p.changed, files: [file, p.file], note: `Seçili model: ${model}` }
  },

  finish: (ctx) => [
    `VS Code'da Cline'ı yeniden yükleyin (Developer: Reload Window) ya da ${bold(`cline -P ${ctx.settings.providerId}`)} çalıştırın.`,
    `Model listesi terminal açılışlarında (en çok 6 saatte bir) arka planda güncellenir; hemen güncellemek için: ${bold(`npx ${PACKAGE_NAME} sync`)}`,
  ],
}

runCli(agent)
