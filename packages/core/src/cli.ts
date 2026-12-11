/**
 * Tüm paketlerin ortak komut satırı: init / check / sync / help.
 * Her paket bir `Agent` tanımı verir; ortak adımlar (anahtar, CA, registry, ortam değişkenleri,
 * bağlantı testi) burada, agent'a özel yapılandırma Agent içindedir.
 */
import { existsSync, readFileSync, statSync, utimesSync, writeFileSync, mkdirSync } from "node:fs"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import * as readline from "node:readline"
import { persistEnv, updateNpmrc, type ShellExtra } from "./env.js"
import { copy } from "./fsutil.js"
import { explainError } from "./http.js"
import { loadModels, type ModelInfo } from "./models.js"
import {
  DEFAULT_BASE_URL,
  DEFAULT_PROVIDER_ID,
  expandHome,
  resolveSettings,
  sharedApiKey,
  str,
  updateSharedConfig,
  xdgCache,
  xdgData,
  type Settings,
} from "./settings.js"

// --------------------------------------------------------------------------- çıktı

const tty = process.stdout.isTTY && !process.env.NO_COLOR
const c = (code: string) => (s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s)
export const bold = c("1"),
  cyan = c("36"),
  green = c("32"),
  yellow = c("33"),
  red = c("31"),
  dim = c("2")

export const ui = {
  step: (n: number, total: number, msg: string) => console.log(`\n${cyan(`[${n}/${total}]`)} ${bold(msg)}`),
  ok: (msg: string) => console.log(`  ${green("✓")} ${msg}`),
  warn: (msg: string) => console.log(`  ${yellow("!")} ${msg}`),
  fail: (msg: string) => console.log(`  ${red("✗")} ${msg}`),
  info: (msg: string) => console.log(`  ${dim(msg)}`),
}

// --------------------------------------------------------------------------- girdi

let lineIter: AsyncIterator<string> | undefined
async function nextLine(): Promise<string> {
  lineIter ??= readline.createInterface({ input: process.stdin, terminal: false })[Symbol.asyncIterator]()
  const r = await lineIter.next()
  return r.done ? "" : r.value
}

export async function ask(question: string): Promise<string> {
  process.stdout.write(question)
  if (!process.stdin.isTTY) {
    const v = await nextLine()
    process.stdout.write("\n")
    return v.trim()
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise((res) =>
    rl.question("", (a) => {
      rl.close()
      res(a.trim())
    }),
  )
}

/** Yazılanı ekranda göstermeden (yıldızla) okur. */
export async function askHidden(question: string): Promise<string> {
  process.stdout.write(question)
  if (!process.stdin.isTTY) {
    const v = await nextLine()
    process.stdout.write("\n")
    return v.trim()
  }
  const stdin = process.stdin
  return new Promise((res) => {
    let value = ""
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding("utf8")
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false)
          stdin.pause()
          stdin.off("data", onData)
          process.stdout.write("\n")
          return res(value.trim())
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false)
          process.stdout.write("\n")
          process.exit(130)
        }
        if (ch === "\u007f" || ch === "\b") {
          if (value.length) {
            value = value.slice(0, -1)
            process.stdout.write("\b \b")
          }
          continue
        }
        if (ch >= " ") {
          value += ch
          process.stdout.write("*")
        }
      }
    }
    stdin.on("data", onData)
  })
}

// --------------------------------------------------------------------------- argümanlar

export type Args = {
  command?: string
  key?: string
  ca?: string
  registry?: string
  baseURL?: string
  providerId?: string
  model?: string
  maxAge?: string
  yes: boolean
  quiet: boolean
  help: boolean
}

export function parseArgs(argv: string[]): Args {
  const a: Args = { yes: false, quiet: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const eq = arg.startsWith("--") ? arg.indexOf("=") : -1
    const [flag, inline] = eq > 0 ? [arg.slice(0, eq), arg.slice(eq + 1)] : [arg, undefined]
    const val = () => {
      const v = inline ?? argv[++i]
      if (v === undefined) throw new Error(`${flag} bir değer bekliyor`)
      return v
    }
    switch (flag) {
      case "--key": a.key = val(); break
      case "--ca": a.ca = val(); break
      case "--registry": a.registry = val(); break
      case "--base-url": a.baseURL = val(); break
      case "--provider-id": a.providerId = val(); break
      case "--model": a.model = val(); break
      case "--max-age": a.maxAge = val(); break
      case "-y": case "--yes": a.yes = true; break
      case "-q": case "--quiet": a.quiet = true; break
      case "-h": case "--help": a.help = true; break
      default:
        if (!a.command && !flag.startsWith("-")) a.command = flag
        else throw new Error(`Bilinmeyen argüman: ${arg}`)
    }
  }
  return a
}

/** "6h", "30m", "90s", "1d" → ms */
export function parseDuration(v: string): number {
  const m = /^(\d+)\s*(ms|s|m|h|d)?$/.exec(v.trim())
  if (!m) throw new Error(`Geçersiz süre: ${v} (ör. 30m, 6h)`)
  const n = Number(m[1])
  return n * { ms: 1, s: 1e3, m: 6e4, h: 36e5, d: 864e5 }[(m[2] ?? "s") as "s"]
}

// --------------------------------------------------------------------------- agent tanımı

export type Ctx = {
  args: Args
  settings: Settings
  /** Agent ayar dosyasına yazılacak, kullanıcının bayraklarla verdiği değerler. */
  overrides: Partial<Settings>
  key: string
  interactive: boolean
}

export type SyncResult = { changed: boolean; files: string[]; note?: string }

export interface Agent {
  packageName: string
  /** Ekranda görünen ad: "Claude Code" */
  title: string
  /** Dosya adlarında kullanılan kısa ad: "claude-code" */
  slug: string
  /** Kalıcı yazılacak ortam değişkenleri (CA hariç; o ortak adımda eklenir). */
  env?: Record<string, string>
  /** CA dosyasının yolunun da yazılacağı ek ortam değişkenleri (Node dışı agent'lar, ör. CODEX_CA_CERTIFICATE). */
  caEnv?: string[]
  /** Nexus registry sorulsun mu? (yalnız opencode/kilo gibi plugin'i npm'den kuran agent'lar) */
  askRegistry?: boolean
  /** init'in başında gösterilecek uyarı (ör. gateway gereksinimi). */
  requirement?: string
  /** Agent'ın kendi anahtar deposundan okuma (check/sync için). */
  readKey?(settings: Settings): Promise<string | undefined>
  /** Anahtarı agent'ın kendi deposuna da yazar; yazdığı yeri döndürür. */
  saveKey?(ctx: Ctx): Promise<string | undefined>
  /** Agent'ın kendi ayarlarındaki (plugin options vb.) değerler. */
  readOptions?(): Record<string, unknown>
  /** init 2. adım: agent yapılandırması. */
  configure(ctx: Ctx): Promise<void>
  /** Model listesini agent'ın ayarlarına yazar (plugin'i olmayan agent'lar). */
  sync?(ctx: Ctx, models: ModelInfo[]): Promise<SyncResult>
  /**
   * Açılışta senkron için shell'e eklenecek satırlar. `cmd`: kopyalanmış CLI'yi çalıştıran komut.
   * Tanımlı değilse ve sync varsa varsayılan: interaktif shell açılışında arka planda, en çok 6 saatte bir.
   */
  shell?(cmd: string): ShellExtra
  /** Senkronu agent'ın kendi açılış kancasına bağlar (Claude Code SessionStart hook). */
  installHook?(ctx: Ctx, cmd: string): Promise<string | undefined>
  /** Bağlantı testinden sonra ek test (ör. Claude Code için /v1/messages). */
  extraTest?(ctx: Ctx, models: ModelInfo[]): Promise<boolean>
  /** init bittikten sonra gösterilecek son satırlar. */
  finish?(ctx: Ctx, models: ModelInfo[]): string[]
}

// --------------------------------------------------------------------------- yardımcılar

function absPath(p: string) {
  const e = expandHome(p)
  return isAbsolute(e) ? e : resolve(process.cwd(), e)
}

function validateCA(path: string): string | undefined {
  if (!existsSync(path)) return `Dosya bulunamadı: ${path}`
  try {
    if (!readFileSync(path, "utf8").includes("-----BEGIN CERTIFICATE-----")) return `PEM sertifikası değil: ${path}`
  } catch (e) {
    return `Okunamadı: ${path} (${(e as Error).message})`
  }
  return undefined
}

/** Senkron için CLI'nin kalıcı kopyası: npx önbelleği silinse de hook/profil çalışmaya devam eder. */
export const installedCli = (slug: string) => join(xdgData(), "sirket-ai", slug, "cli.mjs")
const stampFile = (slug: string) => join(xdgCache(), "sirket-ai", `${slug}.synced`)

function nodeCommand(file: string) {
  const q = (s: string) => (/[\s"'$`\\]/.test(s) ? `"${s.replace(/(["$`\\])/g, "\\$1")}"` : s)
  return `${q(process.execPath)} ${q(file)}`
}

/** Öncelik: COMPANY_LLM_API_KEY > agent'ın kendi deposu (ör. opencode auth login) > ortak dosya */
async function resolveKey(agent: Agent, settings: Settings) {
  return str(process.env.COMPANY_LLM_API_KEY) ?? (await agent.readKey?.(settings)) ?? sharedApiKey()
}

function listModels(settings: Settings, models: ModelInfo[]) {
  for (const m of models)
    console.log(`    • ${settings.providerId}/${m.id}  ${dim(`(context ${m.context}, output ${m.output})`)}`)
}

// --------------------------------------------------------------------------- komutlar

async function init(agent: Agent, a: Args): Promise<number> {
  const hasSync = !!agent.sync
  const TOTAL = agent.askRegistry ? 5 : 4
  const interactive = !a.yes
  const overrides: Partial<Settings> = {}
  if (a.baseURL) overrides.baseURL = a.baseURL.replace(/\/+$/, "")
  if (a.providerId) overrides.providerId = a.providerId
  const persisted: Record<string, string> = { ...agent.env }
  const npmrc: Record<string, string> = {}
  let n = 0

  console.log(bold(`\n${agent.packageName} kurulumu (${agent.title})`))
  if (agent.requirement) console.log(`${yellow("Not:")} ${agent.requirement}`)

  // 1) API anahtarı
  ui.step(++n, TOTAL, "API anahtarı")
  let key = a.key ?? process.env.COMPANY_LLM_API_KEY ?? ""
  while (!key) {
    key = await askHidden("  Şirket API anahtarınız: ")
    if (!key && !process.stdin.isTTY) throw new Error("API anahtarı gerekli (--key ile verin).")
  }
  const sharedFile = await updateSharedConfig({ apiKey: key, ...overrides })
  ui.ok(`Kaydedildi: ${sharedFile} ${dim("(ortak dosya, izin 600)")}`)
  const ctx: Ctx = { args: a, overrides, key, interactive, settings: resolveSettings({ ...agent.readOptions?.(), ...overrides }) }
  const own = await agent.saveKey?.(ctx)
  if (own) ui.ok(`Kaydedildi: ${own}`)

  // 2) CA sertifikası (agent yapılandırmasından önce: ayar dosyalarına CA yolu da yazılabilsin)
  ui.step(++n, TOTAL, "Şirket CA sertifikası")
  let ca = a.ca
  if (ca === undefined && interactive) ca = await ask("  CA sertifikası dosya yolu (.sirket.com için, boş geçilebilir): ")
  while (ca) {
    const p = absPath(ca)
    const err = validateCA(p)
    if (!err) {
      ca = p
      break
    }
    ui.warn(err)
    ca = interactive && process.stdin.isTTY ? await ask("  Tekrar girin (boş = atla): ") : ""
  }
  if (ca) {
    npmrc.cafile = ca
    persisted.NODE_EXTRA_CA_CERTS = ca
    for (const k of agent.caEnv ?? []) persisted[k] = ca
    await updateSharedConfig({ caFile: ca })
    ctx.settings = { ...ctx.settings, caFile: ca }
    ui.ok(`Sertifika: ${ca}`)
  } else ui.info("Atlandı.")

  // 3) Nexus registry
  if (agent.askRegistry) {
    ui.step(++n, TOTAL, "Nexus npm registry")
    let registry = a.registry
    if (registry === undefined && interactive) registry = await ask("  Nexus npm registry URL'i (boş geçilebilir): ")
    if (registry) {
      if (!/^https?:\/\//.test(registry)) ui.warn(`"${registry}" http(s):// ile başlamıyor; yine de yazılıyor.`)
      npmrc.registry = registry.endsWith("/") ? registry : `${registry}/`
    } else ui.info("Atlandı.")
  }
  if (Object.keys(npmrc).length) ui.ok(`~/.npmrc güncellendi (${Object.keys(npmrc).join(", ")}): ${await updateNpmrc(npmrc)}`)

  // 4) Agent yapılandırması + kalıcı ortam
  ui.step(++n, TOTAL, `${agent.title} yapılandırması`)
  await agent.configure(ctx)

  let shellExtra: ShellExtra = {}
  if (hasSync) {
    const self = fileURLToPath(import.meta.url)
    const dest = installedCli(agent.slug)
    if (resolve(self) !== resolve(dest)) await copy(self, dest, 0o755)
    const cmd = nodeCommand(dest)
    ui.ok(`Senkron komutu kuruldu: ${dest}`)
    const hook = await agent.installHook?.(ctx, cmd)
    if (hook) ui.ok(hook)
    shellExtra = agent.shell?.(cmd) ?? {
      sh: `case $- in *i*) ( ${cmd} sync --quiet --max-age 6h >/dev/null 2>&1 & ) ;; esac`,
      fish: `status is-interactive; and begin; ${cmd} sync --quiet --max-age 6h >/dev/null 2>&1 &; disown; end`,
    }
  }
  if (Object.keys(persisted).length || shellExtra.sh || shellExtra.fish) {
    try {
      const files = await persistEnv(agent.packageName, persisted, shellExtra)
      const what = [...Object.keys(persisted), ...(shellExtra.sh ? ["açılışta model senkronu"] : [])]
      ui.ok(`Kalıcı ayarlar (${what.join(", ")}):`)
      for (const f of files) ui.info(`  ${f}`)
      ui.info("Etkili olması için yeni bir terminal açın.")
    } catch (e) {
      ui.warn(`Ortam değişkenleri kalıcı yazılamadı: ${(e as Error).message}`)
    }
  }

  // 5) Bağlantı testi (+ senkron)
  ui.step(++n, TOTAL, "Bağlantı testi")
  const { ok, models } = await testAndSync(agent, ctx, true)
  const extraOk = ok && agent.extraTest ? await agent.extraTest(ctx, models) : true

  const success = ok && extraOk
  console.log(
    success
      ? `\n${green("Kurulum tamamlandı.")}`
      : `\n${yellow("Kurulum tamamlandı ancak bağlantı testi başarısız.")} Sorun giderme için README'ye bakın.`,
  )
  for (const line of agent.finish?.(ctx, models) ?? []) console.log(line)
  console.log()
  return success ? 0 : 1
}

async function testAndSync(agent: Agent, ctx: Ctx, verbose: boolean): Promise<{ ok: boolean; models: ModelInfo[] }> {
  const s = ctx.settings
  if (verbose) ui.info(`${s.baseURL}/models`)
  const r = await loadModels(s, ctx.key)
  if (r.error) {
    if (verbose) {
      ui.fail(explainError(r.error))
      if (r.cachedAt) ui.info(`${r.cachedAt} tarihli önbellek kullanılıyor (${r.models.length} model).`)
    }
  } else if (verbose) {
    ui.ok(`Bağlantı başarılı: ${r.total} model bulundu, ${r.models.length} tanesi chat/completions destekliyor.`)
    listModels(s, r.models)
    if (!r.models.length) ui.warn("Hiç chat modeli bulunamadı. include/exclude ayarlarını kontrol edin.")
  }

  if (agent.sync && r.models.length) {
    const res = await agent.sync(ctx, r.models)
    if (verbose) {
      ui.ok(`${agent.title} model listesi ${res.changed ? "güncellendi" : "zaten güncel"}: ${res.files.join(", ")}`)
      if (res.note) ui.info(res.note)
    }
    if (!r.error) touchStamp(agent.slug)
  }
  return { ok: !r.error, models: r.models }
}

function touchStamp(slug: string) {
  try {
    const f = stampFile(slug)
    mkdirSync(dirname(f), { recursive: true })
    writeFileSync(f, new Date().toISOString())
    utimesSync(f, new Date(), new Date())
  } catch {}
}

async function check(agent: Agent): Promise<number> {
  const settings = resolveSettings(agent.readOptions?.() ?? {})
  const key = await resolveKey(agent, settings)
  if (!key) {
    console.log(`${red("✗")} API anahtarı yok. Önce: npx ${agent.packageName} init`)
    return 1
  }
  const r = await loadModels(settings, key)
  if (r.error) {
    ui.fail(explainError(r.error))
    return 1
  }
  ui.ok(`${r.total} model bulundu, ${r.models.length} tanesi chat/completions destekliyor (${settings.baseURL}).`)
  listModels(settings, r.models)
  return 0
}

async function sync(agent: Agent, a: Args): Promise<number> {
  if (!agent.sync) {
    console.log(`${agent.title} modelleri her açılışta plugin tarafından güncellenir; sync gerekmez.`)
    return 0
  }
  if (a.maxAge) {
    try {
      const age = Date.now() - statSync(stampFile(agent.slug)).mtimeMs
      if (age < parseDuration(a.maxAge)) return 0
    } catch {}
  }
  const settings = resolveSettings(agent.readOptions?.() ?? {})
  const key = await resolveKey(agent, settings)
  if (!key) {
    if (!a.quiet) console.log(`${red("✗")} API anahtarı yok. Önce: npx ${agent.packageName} init`)
    return 1
  }
  const ctx: Ctx = { args: a, overrides: {}, key, settings, interactive: false }
  const run = testAndSync(agent, ctx, !a.quiet).then((r) => (r.ok ? 0 : 1))
  if (!a.quiet) return run
  // Sessiz mod agent açılışında çalışır: sunucu yavaşsa açılışı en çok 6 sn bekletir.
  const timer = new Promise<number>((res) => setTimeout(() => res(1), 6000).unref())
  return Promise.race([run, timer])
}

function help(agent: Agent) {
  const p = agent.packageName
  return `${bold(p)} — ${agent.title} için şirket LLM modelleri

Kullanım:
  npx ${p} init     Kurulum sihirbazı
  npx ${p} check    Bağlantıyı test et ve chat modellerini listele${
    agent.sync ? `\n  npx ${p} sync     Model listesini ${agent.title} ayarlarına şimdi yaz` : ""
  }

init seçenekleri (verilmeyenler sorulur):
  --key <anahtar>        Şirket API anahtarı (veya COMPANY_LLM_API_KEY)
  --ca <dosya>           Şirket CA sertifikası (PEM). Boş bırakmak için --ca ""${
    agent.askRegistry ? `\n  --registry <url>       Nexus npm registry adresi. Boş bırakmak için --registry ""` : ""
  }
  --base-url <url>       API adresi (varsayılan ${DEFAULT_BASE_URL})
  --provider-id <id>     Provider id'si (varsayılan ${DEFAULT_PROVIDER_ID})
  --model <id>           Öntanımlı model (verilmezse listeden seçilir)
  -y, --yes              Opsiyonel soruları sorma (verilmeyenler boş geçilir)
${agent.sync ? `\nsync seçenekleri:\n  --max-age <süre>       Son senkron bu süreden yeniyse hiçbir şey yapma (ör. 6h)\n  -q, --quiet            Çıktı verme\n` : ""}`
}

export function runCli(agent: Agent) {
  const main = async () => {
    const a = parseArgs(process.argv.slice(2))
    if (a.help || !a.command || a.command === "help") {
      console.log(help(agent))
      return a.command || a.help ? 0 : 1
    }
    if (a.command === "init") return init(agent, a)
    if (a.command === "check") return check(agent)
    if (a.command === "sync") return sync(agent, a)
    console.error(`Bilinmeyen komut: ${a.command}\n`)
    console.log(help(agent))
    return 1
  }
  main().then(
    (code) => process.exit(code),
    (e) => {
      if (!process.argv.includes("--quiet") && !process.argv.includes("-q"))
        console.error(`${red("Hata:")} ${(e as Error).message}`)
      process.exit(1)
    },
  )
}
