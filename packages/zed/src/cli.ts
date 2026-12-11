/**
 * @sirket/zed-models — Zed editörü için şirket gateway'i.
 *
 * Zed settings.json'da language_models.openai_compatible.<id> altına adres ve model listesini yazar.
 * Zed anahtarı <ID>_API_KEY ortam değişkeninden (ör. SIRKET_API_KEY) ya da kendi arayüzünden alır.
 * init anahtarı ~/.config/sirket-ai/<id>.key dosyasına (izin 600) koyar ve shell profili değişkeni bu
 * dosyadan okur; profil dosyasında anahtar açıkça durmaz. Zed açılışta login shell ortamını yükler.
 */
import { homedir } from "node:os"
import { join } from "node:path"
import { runCli, ui, bold, type Agent } from "../../core/src/cli.js"
import { editJSONC, readText, writeText } from "../../core/src/fsutil.js"
import { persistEnv } from "../../core/src/env.js"
import type { ModelInfo } from "../../core/src/models.js"
import { readSharedConfig, resolveSettings, sharedDir, str } from "../../core/src/settings.js"

const PACKAGE_NAME = "@sirket/zed-models"

function settingsFile() {
  if (process.platform === "win32") return join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "Zed", "settings.json")
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "zed", "settings.json")
}
/** Zed: "sirket" → SIRKET_API_KEY */
export const envName = (id: string) => `${id.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^a-z0-9]+/gi, "_").toUpperCase()}_API_KEY`
const keyFile = (id: string) => join(sharedDir(), `${id}.key`)

export const toZedModel = (m: ModelInfo) => ({
  name: m.id,
  display_name: m.name,
  max_tokens: m.context,
  max_output_tokens: m.output,
  capabilities: { tools: m.toolCall, images: m.vision, parallel_tool_calls: false, prompt_cache_key: false },
})

const agent: Agent = {
  packageName: PACKAGE_NAME,
  title: "Zed",
  slug: "zed",
  readKey: async (s) => str(await readText(keyFile(s.providerId)).catch(() => undefined)),

  async configure(ctx) {
    const id = ctx.settings.providerId
    await writeText(keyFile(id), ctx.key + "\n", 0o600)
    ui.ok(`Anahtar: ${keyFile(id)} (izin 600), Zed bunu ${envName(id)} ortam değişkeninden okur.`)
    if (process.platform === "win32") {
      await persistEnv(`${PACKAGE_NAME}-key`, { [envName(id)]: ctx.key })
      ui.ok(`${envName(id)} kullanıcı ortam değişkeni olarak ayarlandı (setx).`)
    }
    await editJSONC(settingsFile(), [{ path: ["language_models", "openai_compatible", id, "api_url"], value: ctx.settings.baseURL }])
    ui.ok(`Sağlayıcı "${id}" yazıldı: ${settingsFile()}`)
  },

  shell(cmd) {
    const s = resolveSettings()
    const id = readSharedConfig().providerId ?? s.providerId
    const name = envName(id)
    const file = keyFile(id)
    return {
      sh: [
        `[ -r "${file}" ] && export ${name}="$(cat "${file}")"`,
        `case $- in *i*) ( ${cmd} sync --quiet --max-age 6h >/dev/null 2>&1 & ) ;; esac`,
      ].join("\n"),
      fish: [
        `test -r "${file}"; and set -gx ${name} (cat "${file}")`,
        `status is-interactive; and begin; ${cmd} sync --quiet --max-age 6h >/dev/null 2>&1 &; disown; end`,
      ].join("\n"),
    }
  },

  async sync(ctx, models) {
    const file = settingsFile()
    const changed = await editJSONC(file, [
      { path: ["language_models", "openai_compatible", ctx.settings.providerId, "api_url"], value: ctx.settings.baseURL },
      { path: ["language_models", "openai_compatible", ctx.settings.providerId, "available_models"], value: models.map(toZedModel) },
    ])
    return { changed, files: [file] }
  },

  finish: (ctx) => [
    `Oturumu kapatıp açın (ya da yeni terminalden ${bold("zed")} başlatın) ki Zed ${envName(ctx.settings.providerId)} değişkenini görsün.`,
    `Alternatif: Zed'de Agent paneli > ayarlar > "${ctx.settings.providerId}" sağlayıcısına anahtarı girin (Zed sistem anahtarlığına kaydeder).`,
    `Model listesi Zed settings.json değişince kendiliğinden yenilenir; liste terminal açılışlarında (en çok 6 saatte bir) güncellenir.`,
  ],
}

runCli(agent)
