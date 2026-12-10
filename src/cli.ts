#!/usr/bin/env node
/**
 * npx @sirket/opencode-models init   → kurulum sihirbazı
 * npx @sirket/opencode-models check  → bağlantıyı test et, chat modellerini listele
 */
import { existsSync, readFileSync } from "node:fs"
import { isAbsolute, join, resolve } from "node:path"
import * as readline from "node:readline"
import {
  DEFAULT_BASE_URL,
  DEFAULT_PROVIDER_ID,
  HttpError,
  PACKAGE_NAME,
  configDir,
  expandHome,
  fetchChatModels,
  loadCA,
  readStoredKey,
  resolveSettings,
} from "./core.js"
import { persistEnv, saveApiKey, setPluginOptions, updateNpmrc, updateOpencodeConfig } from "./setup.js"

// --------------------------------------------------------------------------- çıktı

const tty = process.stdout.isTTY && !process.env.NO_COLOR
const c = (code: string) => (s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s)
const bold = c("1"),
  cyan = c("36"),
  green = c("32"),
  yellow = c("33"),
  red = c("31"),
  dim = c("2")
const step = (n: number, total: number, msg: string) => console.log(`\n${cyan(`[${n}/${total}]`)} ${bold(msg)}`)
const ok = (msg: string) => console.log(`  ${green("✓")} ${msg}`)
const warn = (msg: string) => console.log(`  ${yellow("!")} ${msg}`)
const info = (msg: string) => console.log(`  ${dim(msg)}`)

// --------------------------------------------------------------------------- girdi

let lineIter: AsyncIterator<string> | undefined
/** stdin TTY değilse (pipe / otomasyon) satır satır okur. */
async function nextLine(): Promise<string> {
  lineIter ??= readline.createInterface({ input: process.stdin, terminal: false })[Symbol.asyncIterator]()
  const r = await lineIter.next()
  return r.done ? "" : r.value
}

async function ask(question: string): Promise<string> {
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

/** Yazılanı ekranda göstermeden okur. */
async function askHidden(question: string): Promise<string> {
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

type Args = {
  command?: string
  key?: string
  ca?: string
  registry?: string
  baseURL?: string
  providerId?: string
  yes: boolean
  help: boolean
}

function parseArgs(argv: string[]): Args {
  const a: Args = { yes: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const [flag, inline] = arg.startsWith("--") && arg.includes("=") ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)] : [arg, undefined]
    const val = () => inline ?? argv[++i]
    switch (flag) {
      case "--key": a.key = val(); break
      case "--ca": a.ca = val(); break
      case "--registry": a.registry = val(); break
      case "--base-url": a.baseURL = val(); break
      case "--provider-id": a.providerId = val(); break
      case "-y": case "--yes": a.yes = true; break
      case "-h": case "--help": a.help = true; break
      default:
        if (!a.command && !flag.startsWith("-")) a.command = flag
        else throw new Error(`Bilinmeyen argüman: ${arg}`)
    }
  }
  return a
}

const HELP = `${bold(PACKAGE_NAME)} — opencode için şirket LLM modelleri

Kullanım:
  npx ${PACKAGE_NAME} init     Kurulum sihirbazı (API anahtarı, plugin, sertifika, registry)
  npx ${PACKAGE_NAME} check    Bağlantıyı test et ve chat modellerini listele

init seçenekleri (verilmeyenler sorulur):
  --key <anahtar>        Şirket API anahtarı (veya COMPANY_LLM_API_KEY)
  --ca <dosya>           Şirket CA sertifikası (PEM). Boş bırakmak için --ca ""
  --registry <url>       Nexus npm registry adresi. Boş bırakmak için --registry ""
  --base-url <url>       API adresi (varsayılan ${DEFAULT_BASE_URL})
  --provider-id <id>     opencode provider id'si (varsayılan ${DEFAULT_PROVIDER_ID})
  -y, --yes              Opsiyonel soruları sorma (verilmeyenler boş geçilir)
`

// --------------------------------------------------------------------------- adımlar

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

async function testConnection(settings: ReturnType<typeof resolveSettings>, key: string): Promise<boolean> {
  info(`${settings.baseURL}/models`)
  try {
    const ca = await loadCA(settings.caFile)
    const { total, models } = await fetchChatModels(settings, key, ca)
    const ids = Object.keys(models).sort()
    ok(`Bağlantı başarılı: ${total} model bulundu, ${ids.length} tanesi chat/completions destekliyor.`)
    for (const id of ids) {
      const m = models[id]
      console.log(`    • ${settings.providerId}/${id}  ${dim(`(context ${m.limit.context}, output ${m.limit.output})`)}`)
    }
    if (!ids.length) warn("Hiç chat modeli bulunamadı. include/exclude ayarlarını kontrol edin.")
    return true
  } catch (e) {
    const err = e as Error & { code?: string }
    if (e instanceof HttpError && (e.status === 401 || e.status === 403))
      console.log(`  ${red("✗")} API anahtarı reddedildi (HTTP ${e.status}). Anahtarı kontrol edip init'i tekrar çalıştırın.`)
    else if (/certificate|self[- ]signed|UNABLE_TO_GET_ISSUER|CERT_/i.test(`${err.code} ${err.message}`))
      console.log(`  ${red("✗")} TLS sertifika hatası: ${err.message}\n    Şirket CA sertifikasını --ca ile verin.`)
    else console.log(`  ${red("✗")} Bağlantı kurulamadı: ${err.message}`)
    return false
  }
}

async function init(a: Args) {
  const TOTAL = 5
  const providerId = a.providerId ?? DEFAULT_PROVIDER_ID
  const interactive = !a.yes
  const persisted: Record<string, string> = { OPENCODE_DISABLE_MODELS_FETCH: "1" }
  const npmrc: Record<string, string> = {}
  const pluginOptions: Record<string, string> = {}
  if (a.baseURL) pluginOptions.baseURL = a.baseURL.replace(/\/+$/, "")
  if (a.providerId) pluginOptions.providerId = a.providerId

  console.log(bold(`\n${PACKAGE_NAME} kurulumu`))

  // 1) API anahtarı
  step(1, TOTAL, "API anahtarı")
  let key = a.key ?? process.env.COMPANY_LLM_API_KEY ?? ""
  while (!key) {
    key = await askHidden("  Şirket API anahtarınız: ")
    if (!key && !process.stdin.isTTY) throw new Error("API anahtarı gerekli (--key ile verin).")
  }
  ok(`Kaydedildi: ${await saveApiKey(providerId, key)} ${dim(`("${providerId}", izin 600)`)}`)

  // 2) opencode.json
  step(2, TOTAL, "opencode yapılandırması")
  let pluginAdded = false
  try {
    const r = await updateOpencodeConfig(pluginOptions)
    pluginAdded = r.pluginAdded
    if (r.pluginAdded) ok(`Plugin eklendi: ${r.file}`)
    else ok(`Plugin zaten ekli, dokunulmadı: ${r.file}`)
    ok(`"autoupdate": false ${r.autoupdateChanged ? "ayarlandı" : "zaten ayarlı"}`)
  } catch (e) {
    warn((e as Error).message)
  }

  // 3) CA sertifikası
  step(3, TOTAL, "Şirket CA sertifikası")
  let ca = a.ca
  if (ca === undefined && interactive) ca = await ask("  CA sertifikası dosya yolu (.sirket.com için, boş geçilebilir): ")
  while (ca) {
    const p = absPath(ca)
    const err = validateCA(p)
    if (!err) {
      ca = p
      break
    }
    warn(err)
    ca = interactive && process.stdin.isTTY ? await ask("  Tekrar girin (boş = atla): ") : ""
  }
  if (ca) {
    npmrc.cafile = ca
    persisted.NODE_EXTRA_CA_CERTS = ca
    pluginOptions.caFile = ca
    ok(`Sertifika: ${ca}`)
    // Plugin satırını bu çalıştırmada biz eklediysek caFile'ı da ona yaz; önceden varsa dokunma.
    if (pluginAdded) {
      await setPluginOptions(pluginOptions)
      ok(`opencode.json plugin options'a caFile eklendi.`)
    }
  } else info("Atlandı.")

  // 4) Nexus registry
  step(4, TOTAL, "Nexus npm registry")
  let registry = a.registry
  if (registry === undefined && interactive) registry = await ask("  Nexus npm registry URL'i (boş geçilebilir): ")
  if (registry) {
    if (!/^https?:\/\//.test(registry)) warn(`"${registry}" http(s):// ile başlamıyor; yine de yazılıyor.`)
    npmrc.registry = registry.endsWith("/") ? registry : `${registry}/`
  } else info("Atlandı.")

  if (Object.keys(npmrc).length) ok(`~/.npmrc güncellendi (${Object.keys(npmrc).join(", ")}): ${await updateNpmrc(npmrc)}`)

  try {
    const files = await persistEnv(persisted)
    ok(`Kalıcı ortam değişkenleri (${Object.keys(persisted).join(", ")}):`)
    for (const f of files) info(`  ${f}`)
    info("Etkili olması için yeni bir terminal açın.")
  } catch (e) {
    warn(`Ortam değişkenleri kalıcı yazılamadı: ${(e as Error).message}`)
  }

  // 5) Bağlantı testi
  step(5, TOTAL, "Bağlantı testi")
  const settings = resolveSettings(pluginOptions)
  const success = await testConnection(settings, key)

  console.log(
    success
      ? `\n${green("Kurulum tamamlandı.")} Yeni bir terminalde ${bold("opencode")} çalıştırın; modeller ${bold(`${settings.providerId}/…`)} olarak görünecek.\n`
      : `\n${yellow("Kurulum tamamlandı ancak bağlantı testi başarısız.")} Sorun giderme için README'ye bakın.\n`,
  )
  return success ? 0 : 1
}

async function check() {
  const settings = resolveSettings(readPluginOptions())
  const key = await readStoredKey(settings.providerId)
  if (!key) {
    console.log(`${red("✗")} API anahtarı yok. Önce: npx ${PACKAGE_NAME} init`)
    return 1
  }
  return (await testConnection(settings, key)) ? 0 : 1
}

/** check komutu için opencode.json'daki plugin options'ı okur. */
function readPluginOptions(): Record<string, unknown> {
  try {
    const cfg = JSON.parse(readFileSync(join(configDir(), "opencode.json"), "utf8"))
    for (const p of cfg.plugin ?? []) if (Array.isArray(p) && String(p[0]).startsWith(PACKAGE_NAME)) return p[1] ?? {}
  } catch {}
  return {}
}

// --------------------------------------------------------------------------- main

async function main() {
  const a = parseArgs(process.argv.slice(2))
  if (a.help || !a.command || a.command === "help") {
    console.log(HELP)
    return a.command || a.help ? 0 : 1
  }
  if (a.command === "init") return init(a)
  if (a.command === "check") return check()
  console.error(`Bilinmeyen komut: ${a.command}\n`)
  console.log(HELP)
  return 1
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(`${red("Hata:")} ${(e as Error).message}`)
    process.exit(1)
  },
)
