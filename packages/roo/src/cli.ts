/**
 * @sirket/roo-models — Roo Code (VS Code eklentisi) için şirket gateway'i.
 *
 * Roo Code, VS Code ayarındaki `roo-cline.autoImportSettingsPath` dosyasını HER eklenti açılışında içe aktarır.
 * init bu dosyayı (~/.config/sirket-ai/roo-code-settings.json) oluşturur ve ayarı VS Code'a (ve Cursor,
 * VSCodium, Windsurf gibi türevlere) yazar. Roo, OpenAI uyumlu sağlayıcıda model listesini gateway'in
 * /models adresinden kendisi çeker; sync yalnızca seçili modelin limitlerini günceller.
 */
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { runCli, ui, bold, type Agent, type Ctx } from "../../core/src/cli.js"
import { editJSONC, readJSON, writeJSON } from "../../core/src/fsutil.js"
import { pickDefault, type ModelInfo } from "../../core/src/models.js"
import { sharedDir, str } from "../../core/src/settings.js"

const PACKAGE_NAME = "@sirket/roo-models"
const SETTING = "roo-cline.autoImportSettingsPath"
const importFile = () => join(sharedDir(), "roo-code-settings.json")

/** VS Code ve türevlerinin kullanıcı ayar dosyaları (yalnız kurulu olanlar; hiçbiri yoksa VS Code). */
export function vscodeSettingsFiles(): string[] {
  const products = ["Code", "Code - Insiders", "VSCodium", "Cursor", "Windsurf"]
  const base =
    process.platform === "darwin"
      ? join(homedir(), "Library", "Application Support")
      : process.platform === "win32"
        ? process.env.APPDATA || join(homedir(), "AppData", "Roaming")
        : process.env.XDG_CONFIG_HOME || join(homedir(), ".config")
  const found = products.map((p) => join(base, p, "User")).filter(existsSync)
  return (found.length ? found : [join(base, "Code", "User")]).map((d) => join(d, "settings.json"))
}

const profileName = (ctx: Ctx) => ctx.settings.name

function buildImport(ctx: Ctx, model?: ModelInfo) {
  return {
    providerProfiles: {
      currentApiConfigName: profileName(ctx),
      apiConfigs: {
        [profileName(ctx)]: {
          apiProvider: "openai",
          openAiBaseUrl: ctx.settings.baseURL,
          openAiApiKey: ctx.key,
          openAiStreamingEnabled: true,
          ...(model
            ? {
                openAiModelId: model.id,
                openAiCustomModelInfo: {
                  contextWindow: model.context,
                  maxTokens: model.output,
                  supportsImages: model.vision,
                  supportsPromptCache: false,
                },
              }
            : {}),
        },
      },
    },
  }
}

const agent: Agent = {
  packageName: PACKAGE_NAME,
  title: "Roo Code",
  slug: "roo",
  readKey: async () => {
    try {
      const d = await readJSON(importFile())
      const p = d?.providerProfiles
      return str(p?.apiConfigs?.[p?.currentApiConfigName]?.openAiApiKey)
    } catch {
      return undefined
    }
  },

  async configure(ctx) {
    const file = importFile()
    if (!existsSync(file)) await writeJSON(file, buildImport(ctx), 0o600)
    ui.ok(`İçe aktarma dosyası: ${file} (izin 600)`)
    for (const f of vscodeSettingsFiles()) {
      try {
        const changed = await editJSONC(f, [{ path: [SETTING], value: file }])
        ui.ok(`${SETTING} ${changed ? "yazıldı" : "zaten ayarlı"}: ${f}`)
      } catch (e) {
        ui.warn((e as Error).message)
        ui.info(`Elle ekleyin: "${SETTING}": "${file}"`)
      }
    }
  },

  async sync(ctx, models) {
    const file = importFile()
    const prev = await readJSON(file).catch(() => undefined)
    const cur = prev?.providerProfiles?.apiConfigs?.[profileName(ctx)]?.openAiModelId
    const ids = new Set(models.map((m) => m.id))
    const id =
      ctx.args.model && ids.has(ctx.args.model) ? ctx.args.model : cur && ids.has(cur) ? cur : pickDefault(models, [/coder/i, /claude/i, /gpt/i])
    const next = buildImport(ctx, models.find((m) => m.id === id))
    const changed = JSON.stringify(prev) !== JSON.stringify(next)
    if (changed) await writeJSON(file, next, 0o600)
    return { changed, files: [file], note: `Öntanımlı model: ${id}` }
  },

  finish: (ctx) => [
    `VS Code'u yeniden başlatın: Roo Code açılışta "${profileName(ctx)}" profilini içe aktarıp seçer.`,
    `Not: Profil her VS Code açılışında yeniden içe aktarılır ve seçili profil yapılır. İstemiyorsanız VS Code ayarlarından ${bold(SETTING)} satırını silin.`,
  ],
}

runCli(agent)
