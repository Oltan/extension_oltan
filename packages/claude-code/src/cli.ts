/**
 * @sirket/claude-code-models — Claude Code'u şirket gateway'ine bağlar.
 *
 * Claude Code yalnızca Anthropic Messages API (/v1/messages) konuşur; gateway'in bunu sunması gerekir
 * (ör. LiteLLM). init ~/.claude/settings.json'a gateway adresini, anahtarı ve model seçiciyi yazar;
 * SessionStart hook'u her Claude Code açılışında model listesini günceller.
 */
import { homedir } from "node:os"
import { join } from "node:path"
import { readFileSync } from "node:fs"
import { runCli, ui, bold, type Agent, type Ctx } from "../../core/src/cli.js"
import { editJSONC, parseJSONC, readText } from "../../core/src/fsutil.js"
import { explainError, loadCA, requestJSON } from "../../core/src/http.js"
import { pickDefault, type ModelInfo } from "../../core/src/models.js"
import { gatewayRoot, str } from "../../core/src/settings.js"

const PACKAGE_NAME = "@sirket/claude-code-models"
const HOOK_MARK = "claude-code-models"

const settingsFile = () => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "settings.json")

function readSettings(): any {
  try {
    return parseJSONC(readFileSync(settingsFile(), "utf8")) ?? {}
  } catch {
    return {}
  }
}

/** Claude Code'un sonnet/opus/haiku takma adları gateway'deki hangi modellere gitsin. */
function aliasModels(models: ModelInfo[], fallback: string) {
  const find = (re: RegExp) => models.find((m) => re.test(m.id))?.id ?? fallback
  return {
    ANTHROPIC_DEFAULT_SONNET_MODEL: find(/sonnet/i),
    ANTHROPIC_DEFAULT_OPUS_MODEL: find(/opus/i),
    // Arka plan işleri (başlık, özet) haiku takma adını kullanır; gateway'de yoksa öntanımlı model.
    ANTHROPIC_DEFAULT_HAIKU_MODEL: find(/haiku/i),
  }
}

function chooseModel(ctx: Ctx, models: ModelInfo[], current?: string) {
  const ids = new Set(models.map((m) => m.id))
  if (ctx.args.model && ids.has(ctx.args.model)) return ctx.args.model
  if (current && ids.has(current)) return current
  return pickDefault(models, [/claude.*sonnet/i, /sonnet/i, /claude/i])!
}

const agent: Agent = {
  packageName: PACKAGE_NAME,
  title: "Claude Code",
  slug: "claude-code",
  requirement:
    "Claude Code yalnızca Anthropic Messages API (/v1/messages) ile çalışır. Şirket gateway'i bunu sunmuyorsa (yalnız chat/completions varsa) Claude Code bağlanamaz.",
  readKey: async () => str(readSettings().env?.ANTHROPIC_AUTH_TOKEN),

  async configure(ctx) {
    const file = settingsFile()
    await editJSONC(
      file,
      [
        { path: ["env", "ANTHROPIC_BASE_URL"], value: gatewayRoot(ctx.settings.baseURL) },
        // Bearer token: onay sorusu çıkmaz (ANTHROPIC_API_KEY'in aksine).
        { path: ["env", "ANTHROPIC_AUTH_TOKEN"], value: ctx.key },
        // Anthropic'e telemetri, hata raporu, otomatik güncelleme vb. istekleri kapatır.
        { path: ["env", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"], value: "1" },
      ],
      0o600,
    )
    ui.ok(`Gateway ve anahtar yazıldı: ${file} ${"(izin 600)"}`)
    ui.ok(`Dış istekler kapatıldı (CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1)`)
  },

  async installHook(_ctx, cmd) {
    const file = settingsFile()
    const cfg = parseJSONC(await readText(file)) ?? {}
    const list: any[] = Array.isArray(cfg.hooks?.SessionStart) ? cfg.hooks.SessionStart : []
    const command = `${cmd} sync --quiet`
    const idx = list.findIndex((e) => e?.hooks?.some?.((h: any) => String(h?.command ?? "").includes(HOOK_MARK)))
    const entry = { matcher: "startup", hooks: [{ type: "command", command, timeout: 15 }] }
    if (idx >= 0 && JSON.stringify(list[idx]) === JSON.stringify(entry)) return "SessionStart hook zaten kurulu."
    await editJSONC(
      file,
      [
        idx >= 0
          ? { path: ["hooks", "SessionStart", idx], value: entry }
          : Array.isArray(cfg.hooks?.SessionStart)
            ? { path: ["hooks", "SessionStart", -1], value: entry, append: true }
            : { path: ["hooks", "SessionStart"], value: [entry] },
      ],
      0o600,
    )
    return `SessionStart hook kuruldu: her Claude Code açılışında model listesi güncellenir.`
  },
  // Hook açılışı yakaladığı için shell'e satır eklemeye gerek yok.
  shell: () => ({}),

  async sync(ctx, models) {
    const file = settingsFile()
    const cfg = parseJSONC(await readText(file)) ?? {}
    const model = chooseModel(ctx, models, cfg.model)
    const picker = {
      options: models.map((m) => ({
        model: m.id,
        label: m.name,
        description: `${ctx.settings.name} · ${Math.round(m.context / 1000)}K context`,
      })),
      // Anthropic'in kendi model listesi (gateway'de olmayabilir) gizlenir.
      replaceBuiltInOptions: true,
    }
    const edits: Array<{ path: (string | number)[]; value: unknown }> = [
      { path: ["modelPicker"], value: picker },
      { path: ["model"], value: model },
    ]
    for (const [k, v] of Object.entries(aliasModels(models, model))) edits.push({ path: ["env", k], value: v })
    const changed = await editJSONC(file, edits, 0o600)
    return { changed, files: [file], note: `Öntanımlı model: ${model}` }
  },

  async extraTest(ctx, models) {
    const model = chooseModel(ctx, models, readSettings().model)
    const url = `${gatewayRoot(ctx.settings.baseURL)}/v1/messages`
    ui.info(`${url} (model ${model})`)
    try {
      const r = await requestJSON(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${ctx.key}`, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model, max_tokens: 16, messages: [{ role: "user", content: "ping" }] }),
        ca: await loadCA(ctx.settings.caFile),
        timeoutMs: 30000,
      })
      if (r?.type !== "message") throw new Error("Anthropic Messages formatında cevap gelmedi")
      ui.ok("Messages API çalışıyor.")
      return true
    } catch (e) {
      ui.fail(`Messages API testi başarısız: ${explainError(e)}`)
      ui.info("Gateway /v1/messages sunmuyorsa Claude Code bu gateway ile çalışamaz.")
      return false
    }
  },

  finish: () => [`Yeni bir terminalde ${bold("claude")} çalıştırın; ${bold("/model")} ile şirket modelleri arasında seçim yapabilirsiniz.`],
}

runCli(agent)
