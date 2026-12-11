import { runCli, ui, bold, type Agent } from "../../core/src/cli.js"
import { readV1Key, readV1Options, saveV1Key, updateV1Config } from "../../core/src/opencode-v1.js"
import { APP } from "./app.js"

const agent: Agent = {
  packageName: APP.packageName,
  title: "Kilo",
  slug: "kilo",
  askRegistry: true,
  // models.dev'e istek atılmasın. Kilo, opencode'daki OPENCODE_ önekini KILO_ olarak değiştirmiştir.
  env: { KILO_DISABLE_MODELS_FETCH: "1" },
  readKey: (s) => readV1Key(APP, s.providerId),
  readOptions: () => readV1Options(APP),
  saveKey: (ctx) => saveV1Key(APP, ctx.settings.providerId, ctx.key),
  async configure(ctx) {
    try {
      const r = await updateV1Config(APP, ctx.overrides as Record<string, string>)
      ui.ok(r.pluginAdded ? `Plugin eklendi: ${r.file}` : `Plugin zaten ekli${r.optionsUpdated ? ", options güncellendi" : ", dokunulmadı"}: ${r.file}`)
      ui.ok(`"autoupdate": false ${r.autoupdateChanged ? "ayarlandı" : "zaten ayarlı"}`)
    } catch (e) {
      ui.warn((e as Error).message)
    }
  },
  finish: (ctx) => [
    `Yeni bir terminalde ${bold("kilo")} çalıştırın ya da VS Code'u yeniden başlatın; modeller ${bold(`${ctx.settings.providerId}/…`)} olarak görünecek.`,
    `Kilo Code (VS Code) sertifika için: Ayarlar > ${bold("kilo-code.new.extraCaCerts")} alanına CA dosyasının yolunu yazın.`,
  ],
}

runCli(agent)
