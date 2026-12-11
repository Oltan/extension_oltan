/**
 * @sirket/continue-models — Continue (VS Code / JetBrains eklentisi ve `cn` CLI) için şirket gateway'i.
 *
 * ~/.continue/config.yaml'daki models listesine şirket modellerini ekler. Anahtar config'e açık yazılmaz:
 * ~/.continue/.env dosyasına konur ve config'te ${{ secrets.SIRKET_API_KEY }} olarak kullanılır.
 * Kullanıcının kendi modelleri ve yorumları korunur; yalnızca bu paketin eklediği modeller yenilenir.
 */
import { homedir } from "node:os"
import { join } from "node:path"
import { Document, isMap, isSeq, parseDocument, YAMLSeq } from "yaml"
import { runCli, ui, bold, type Agent, type Ctx } from "../../core/src/cli.js"
import { readText, writeText } from "../../core/src/fsutil.js"
import { setIniKey } from "../../core/src/env.js"
import type { ModelInfo } from "../../core/src/models.js"
import { str } from "../../core/src/settings.js"

const PACKAGE_NAME = "@sirket/continue-models"

const continueDir = () => process.env.CONTINUE_GLOBAL_DIR || join(homedir(), ".continue")
const configFile = () => join(continueDir(), "config.yaml")
const envFile = () => join(continueDir(), ".env")
const secretName = (providerId: string) => `${providerId.replace(/[^a-z0-9]+/gi, "_").toUpperCase()}_API_KEY`

async function readDoc(): Promise<{ file: string; doc: Document }> {
  const file = configFile()
  const text = await readText(file)
  const doc = text?.trim()
    ? parseDocument(text)
    : new Document({ name: "Local Config", version: "1.0.0", schema: "v1", models: [] })
  if (doc.errors.length) throw new Error(`${file} okunamadı (YAML hatası); bozmamak için dokunulmadı: ${doc.errors[0].message}`)
  return { file, doc }
}

/** Bu paketin eklediği model mi? (provider openai + aynı apiBase) */
const isOurs = (m: any, baseURL: string) =>
  isMap(m) && m.get("provider") === "openai" && String(m.get("apiBase") ?? "").replace(/\/+$/, "") === baseURL

function toContinueModel(ctx: Ctx, m: ModelInfo) {
  return {
    name: `${ctx.settings.name}: ${m.name}`,
    provider: "openai",
    model: m.id,
    apiBase: ctx.settings.baseURL,
    apiKey: `\${{ secrets.${secretName(ctx.settings.providerId)} }}`,
    roles: ["chat", "edit", "apply"],
    capabilities: [...(m.toolCall ? ["tool_use"] : []), ...(m.vision ? ["image_input"] : [])],
    defaultCompletionOptions: { contextLength: m.context, maxTokens: m.output },
    ...(ctx.settings.caFile ? { requestOptions: { caBundlePath: ctx.settings.caFile } } : {}),
  }
}

const agent: Agent = {
  packageName: PACKAGE_NAME,
  title: "Continue",
  slug: "continue",
  readKey: async (s) => {
    const text = (await readText(envFile()).catch(() => undefined)) ?? ""
    const m = new RegExp(`^\\s*${secretName(s.providerId)}\\s*=\\s*(.*)$`, "m").exec(text)
    return str(m?.[1]?.replace(/^["']|["']$/g, ""))
  },

  async configure(ctx) {
    const env = envFile()
    await writeText(env, setIniKey((await readText(env)) ?? "", secretName(ctx.settings.providerId), ctx.key), 0o600)
    ui.ok(`Anahtar yazıldı: ${env} (${secretName(ctx.settings.providerId)}, izin 600)`)
  },

  async sync(ctx, models) {
    const { file, doc } = await readDoc()
    const before = String(doc)
    let seq = doc.get("models")
    if (!isSeq(seq)) {
      seq = new YAMLSeq()
      doc.set("models", seq)
    }
    const items = (seq as YAMLSeq).items
    const firstOurs = items.findIndex((m) => isOurs(m, ctx.settings.baseURL))
    const kept = items.filter((m) => !isOurs(m, ctx.settings.baseURL))
    const ours = models.map((m) => doc.createNode(toContinueModel(ctx, m)))
    // Şirket modelleri listede önceki yerlerinde kalır (yoksa başa eklenir: ilk model öntanımlı olur).
    const at = firstOurs >= 0 ? items.slice(0, firstOurs).filter((m) => !isOurs(m, ctx.settings.baseURL)).length : 0
    ;(seq as YAMLSeq).items = [...kept.slice(0, at), ...ours, ...kept.slice(at)]
    const after = String(doc)
    const changed = before !== after
    if (changed) await writeText(file, after)
    return { changed, files: [file] }
  },

  finish: () => [
    `VS Code / JetBrains'te Continue config'i kendiliğinden yeniden yükler; CLI için ${bold("cn")} çalıştırın.`,
    `Model listesi terminal açılışlarında (en çok 6 saatte bir) arka planda güncellenir; hemen güncellemek için: ${bold(`npx ${PACKAGE_NAME} sync`)}`,
  ],
}

runCli(agent)
