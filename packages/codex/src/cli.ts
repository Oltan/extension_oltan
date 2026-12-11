/**
 * @sirket/codex-models — OpenAI Codex CLI'yi şirket gateway'ine bağlar.
 *
 * Codex yalnızca Responses API (/v1/responses) konuşur (wire_api = "chat" artık desteklenmiyor);
 * gateway'in bunu sunması gerekir. Model listesi model_catalog_json dosyasına yazılır.
 */
import { execFileSync } from "node:child_process"
import { homedir } from "node:os"
import { join } from "node:path"
import { runCli, ui, bold, type Agent, type Ctx } from "../../core/src/cli.js"
import { readText, writeText } from "../../core/src/fsutil.js"
import { explainError, loadCA, requestJSON } from "../../core/src/http.js"
import { pickDefault, type ModelInfo } from "../../core/src/models.js"
import { str, xdgCache } from "../../core/src/settings.js"
import { parseToml, replaceTable, setRootKeys } from "./toml.js"

const PACKAGE_NAME = "@sirket/codex-models"

const codexHome = () => process.env.CODEX_HOME || join(homedir(), ".codex")
const configFile = () => join(codexHome(), "config.toml")
const catalogFile = (providerId: string) => join(codexHome(), `${providerId}-models.json`)
const templateCache = () => join(xdgCache(), "sirket-ai", "codex-model-template.json")

async function readConfig() {
  const file = configFile()
  const text = (await readText(file)) ?? ""
  return { file, text, cfg: parseToml(text, file) }
}

/**
 * Codex model kataloğundaki her model, uzun sistem talimatları dahil 40'tan fazla alan ister. Şablon olarak
 * kurulu Codex'in kendi kataloğundaki genel amaçlı model kullanılır (`codex debug models --bundled`).
 */
async function modelTemplate(): Promise<any> {
  try {
    const out = execFileSync("codex", ["debug", "models", "--bundled"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 15000,
      shell: process.platform === "win32",
    })
    const list: any[] = JSON.parse(out).models ?? []
    const t = list.find((m) => m.visibility === "list" && !/codex|review/i.test(m.slug)) ?? list.find((m) => m.visibility === "list")
    if (t) {
      await writeText(templateCache(), JSON.stringify(t))
      return t
    }
  } catch {}
  const cached = await readText(templateCache())
  if (cached) return JSON.parse(cached)
  throw new Error(`"codex" komutu bulunamadı. Önce Codex CLI'yi kurun (npm i -g @openai/codex), sonra tekrar deneyin.`)
}

function toCatalogEntry(t: any, m: ModelInfo, i: number, providerName: string) {
  const reasoning = m.reasoning
  return {
    ...t,
    slug: m.id,
    display_name: m.name,
    description: `${providerName} · ${Math.round(m.context / 1000)}K context`,
    visibility: "list",
    supported_in_api: true,
    priority: i + 1,
    availability_nux: null,
    upgrade: null,
    additional_speed_tiers: [],
    service_tiers: [],
    context_window: m.context,
    max_context_window: m.context,
    input_modalities: m.vision ? ["text", "image"] : ["text"],
    supports_image_detail_original: false,
    // OpenAI'ye özgü araçlar (web araması, freeform apply_patch) gateway'den geçmeyebilir; null: düz fonksiyon aracı.
    supports_search_tool: false,
    apply_patch_tool_type: null,
    supported_reasoning_levels: reasoning ? t.supported_reasoning_levels : [],
    default_reasoning_level: reasoning ? t.default_reasoning_level : null,
    supports_reasoning_effort_updates: reasoning ? t.supports_reasoning_effort_updates : false,
    default_reasoning_summary: "none",
    support_verbosity: false,
    use_responses_lite: false,
  }
}

function chooseModel(ctx: Ctx, models: ModelInfo[], current?: string) {
  const ids = new Set(models.map((m) => m.id))
  if (ctx.args.model && ids.has(ctx.args.model)) return ctx.args.model
  if (current && ids.has(current)) return current
  return pickDefault(models, [/codex/i, /gpt/i, /coder/i])!
}

const agent: Agent = {
  packageName: PACKAGE_NAME,
  title: "Codex",
  slug: "codex",
  // Codex Rust ile yazılmıştır; NODE_EXTRA_CA_CERTS'i değil bunu okur.
  caEnv: ["CODEX_CA_CERTIFICATE"],
  requirement:
    "Codex CLI yalnızca OpenAI Responses API (/v1/responses) ile çalışır. Şirket gateway'i bunu sunmuyorsa (yalnız chat/completions varsa) Codex bağlanamaz.",
  readKey: async (s) => {
    try {
      return str((await readConfig()).cfg?.model_providers?.[s.providerId]?.experimental_bearer_token)
    } catch {
      return undefined
    }
  },

  async configure(ctx) {
    const s = ctx.settings
    const { file, text } = await readConfig()
    let next = setRootKeys(text, {
      model_provider: s.providerId,
      model_catalog_json: catalogFile(s.providerId),
      // GitHub'a sürüm kontrolü yapılmasın.
      check_for_update_on_startup: false,
    })
    next = replaceTable(next, `model_providers.${s.providerId}`, {
      name: s.name,
      base_url: s.baseURL,
      wire_api: "responses",
      // Anahtar config.toml'da durur; dosya izni 600 yapılır.
      experimental_bearer_token: ctx.key,
    })
    parseToml(next, file)
    await writeText(file, next.endsWith("\n") ? next : next + "\n", 0o600)
    ui.ok(`Provider "${s.providerId}" yazıldı ve öntanımlı yapıldı: ${file} (izin 600)`)
  },

  // Codex'in açılış kancası yok (hook'lar kullanıcı onayı ister). Bunun yerine shell'deki `codex`
  // komutu sarmalanır: her açılışta (en çok 10 dakikada bir) önce model listesi güncellenir.
  shell: (cmd) => ({
    sh: `codex() { ${cmd} sync --quiet --max-age 10m >/dev/null 2>&1; command codex "$@"; }`,
    fish: `function codex --wraps codex; ${cmd} sync --quiet --max-age 10m >/dev/null 2>&1; command codex $argv; end`,
  }),

  async sync(ctx, models) {
    const s = ctx.settings
    const t = await modelTemplate()
    const catalog = { models: models.map((m, i) => toCatalogEntry(t, m, i, s.name)) }
    const cat = catalogFile(s.providerId)
    const before = await readText(cat)
    const json = JSON.stringify(catalog, null, 2) + "\n"
    if (before !== json) await writeText(cat, json)

    const { file, text, cfg } = await readConfig()
    const files = [cat]
    let note: string | undefined
    // Yalnızca öntanımlı provider bizimkiyse öntanımlı modele dokun.
    if (cfg.model_provider === s.providerId) {
      const model = chooseModel(ctx, models, cfg.model)
      if (cfg.model !== model) {
        await writeText(file, setRootKeys(text, { model }), 0o600)
        files.push(file)
      }
      note = `Öntanımlı model: ${model}`
    }
    return { changed: before !== json || files.length > 1, files, note }
  },

  async extraTest(ctx, models) {
    const model = chooseModel(ctx, models, (await readConfig()).cfg.model)
    const url = `${ctx.settings.baseURL}/responses`
    ui.info(`${url} (model ${model})`)
    try {
      const r = await requestJSON(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${ctx.key}` },
        body: JSON.stringify({ model, input: "ping", max_output_tokens: 16, stream: false }),
        ca: await loadCA(ctx.settings.caFile),
        timeoutMs: 30000,
      })
      if (r?.object !== "response") throw new Error("Responses API formatında cevap gelmedi")
      ui.ok("Responses API çalışıyor.")
      return true
    } catch (e) {
      ui.fail(`Responses API testi başarısız: ${explainError(e)}`)
      ui.info("Gateway /v1/responses sunmuyorsa Codex bu gateway ile çalışamaz.")
      return false
    }
  },

  finish: () => [
    `Yeni bir terminalde ${bold("codex")} çalıştırın; ${bold("/model")} ile şirket modelleri arasında seçim yapabilirsiniz.`,
  ],
}

runCli(agent)
