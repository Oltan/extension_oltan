/**
 * init komutunun dosya düzenleme yardımcıları. Hepsi idempotent: tekrar çalıştırmak
 * aynı sonucu verir ve kullanıcının diğer ayarlarına dokunmaz.
 */
import { execFileSync } from "node:child_process"
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, join } from "node:path"
import { PACKAGE_NAME, authFile, configDir } from "./core.js"

async function readText(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, "utf8")
  } catch (e: any) {
    if (e?.code === "ENOENT") return undefined
    throw e
  }
}

/** Dosyayı yerinde yazar (symlink'li dotfile'lar korunur). `mode` verilirse izni de ayarlar. */
async function writeText(file: string, content: string, mode?: number) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, content, mode ? { mode } : undefined)
  if (mode) await chmod(file, mode).catch(() => {})
}

// --------------------------------------------------------------------------- auth.json

export async function saveApiKey(providerId: string, key: string, file = authFile()) {
  const text = await readText(file)
  let data: Record<string, unknown> = {}
  if (text?.trim()) {
    try {
      data = JSON.parse(text)
    } catch {
      throw new Error(`${file} geçerli JSON değil; bozmamak için dokunulmadı. Dosyayı düzeltip tekrar deneyin.`)
    }
  }
  data[providerId] = { type: "api", key }
  await writeText(file, JSON.stringify(data, null, 2) + "\n", 0o600)
  return file
}

// --------------------------------------------------------------------------- opencode.json

export type OpencodeConfigResult = { file: string; pluginAdded: boolean; autoupdateChanged: boolean }

function pluginSpecName(entry: unknown): string | undefined {
  const spec = Array.isArray(entry) ? entry[0] : entry
  return typeof spec === "string" ? spec : undefined
}

function isOurPlugin(spec: string) {
  return spec === PACKAGE_NAME || spec.startsWith(`${PACKAGE_NAME}@`)
}

/**
 * ~/.config/opencode/opencode.json:
 *  - plugin listesinde paket yoksa ekler (varsa dokunmaz)
 *  - "autoupdate": false yapar
 * Dosya JSON olarak okunamıyorsa (ör. yorum satırları) hiçbir şey yazmaz, hata verir.
 */
export async function updateOpencodeConfig(
  pluginOptions: Record<string, string>,
  dir = configDir(),
): Promise<OpencodeConfigResult> {
  const file = join(dir, "opencode.json")
  const text = await readText(file)
  let cfg: Record<string, any> = { $schema: "https://opencode.ai/config.json" }
  if (text?.trim()) {
    try {
      cfg = JSON.parse(text)
    } catch {
      throw new Error(
        `${file} saf JSON olarak okunamadı (yorum satırı olabilir); bozmamak için dokunulmadı.\n` +
          `  Elle ekleyin:  "plugin": ["${PACKAGE_NAME}"],  "autoupdate": false`,
      )
    }
  }

  const plugins: unknown[] = Array.isArray(cfg.plugin) ? cfg.plugin : []
  const pluginAdded = !plugins.some((p) => {
    const name = pluginSpecName(p)
    return name !== undefined && isOurPlugin(name)
  })
  if (pluginAdded) {
    plugins.push(Object.keys(pluginOptions).length ? [PACKAGE_NAME, pluginOptions] : PACKAGE_NAME)
    cfg.plugin = plugins
  }

  const autoupdateChanged = cfg.autoupdate !== false
  cfg.autoupdate = false

  if (pluginAdded || autoupdateChanged) await writeText(file, JSON.stringify(cfg, null, 2) + "\n")
  return { file, pluginAdded, autoupdateChanged }
}

/** opencode.json'daki bu paketin plugin satırını verilen options ile tuple'a çevirir. */
export async function setPluginOptions(options: Record<string, string>, dir = configDir()) {
  const file = join(dir, "opencode.json")
  const cfg = JSON.parse((await readText(file)) ?? "{}")
  const plugins: unknown[] = Array.isArray(cfg.plugin) ? cfg.plugin : []
  const idx = plugins.findIndex((p) => {
    const name = pluginSpecName(p)
    return name !== undefined && isOurPlugin(name)
  })
  if (idx < 0) return false
  const entry = plugins[idx]
  const spec = Array.isArray(entry) ? entry[0] : entry
  const prev = Array.isArray(entry) && entry[1] && typeof entry[1] === "object" ? entry[1] : {}
  plugins[idx] = [spec, { ...prev, ...options }]
  await writeText(file, JSON.stringify(cfg, null, 2) + "\n")
  return true
}

// --------------------------------------------------------------------------- .npmrc

/** `key=value` satırını değiştirir ya da sona ekler; diğer satırlar aynen kalır. */
export function setIniKey(content: string, key: string, value: string): string {
  const lines = content.split(/\r?\n/)
  const re = new RegExp(`^\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=`)
  const idx = lines.findIndex((l) => re.test(l))
  const line = `${key}=${value}`
  if (idx >= 0) lines[idx] = line
  else {
    while (lines.length && lines[lines.length - 1] === "") lines.pop()
    lines.push(line)
  }
  return lines.join("\n") + "\n"
}

export async function updateNpmrc(values: Record<string, string>, file = join(homedir(), ".npmrc")) {
  let content = (await readText(file)) ?? ""
  for (const [k, v] of Object.entries(values)) content = setIniKey(content, k, v)
  await writeText(file, content)
  return file
}

// --------------------------------------------------------------------------- kalıcı ortam değişkenleri

const BEGIN = `# >>> ${PACKAGE_NAME} >>>`
const END = `# <<< ${PACKAGE_NAME} <<<`

function shQuote(v: string) {
  return `'${v.replace(/'/g, `'\\''`)}'`
}

/** Dosyadaki işaretli bloğu yenisiyle değiştirir (yoksa sona ekler). */
export function replaceBlock(content: string, body: string): string {
  const block = `${BEGIN}\n${body}\n${END}\n`
  const start = content.indexOf(BEGIN)
  const end = content.indexOf(END)
  if (start >= 0 && end > start) return content.slice(0, start) + block + content.slice(end + END.length).replace(/^\n/, "")
  if (!content) return block
  return content.replace(/\n*$/, "\n\n") + block
}

/** Ortam değişkenleri hangi profil dosyalarına yazılacak? */
export function profileFiles(env = process.env, platform = process.platform): string[] {
  const home = homedir()
  const shell = basename(env.SHELL ?? "")
  const files = [join(home, ".profile")]
  if (shell === "zsh" || platform === "darwin") files.push(join(home, ".zshrc"))
  if (shell === "bash" || shell === "") files.push(join(home, ".bashrc"))
  if (shell === "bash" && platform === "darwin") files.push(join(home, ".bash_profile"))
  return [...new Set(files)]
}

export async function persistEnv(vars: Record<string, string>, env = process.env, platform = process.platform) {
  if (platform === "win32") {
    for (const [k, v] of Object.entries(vars)) execFileSync("setx", [k, v], { stdio: "ignore" })
    return ["Windows kullanıcı ortam değişkenleri (setx)"]
  }

  const written: string[] = []
  const sh = Object.entries(vars)
    .map(([k, v]) => `export ${k}=${shQuote(v)}`)
    .join("\n")
  for (const file of profileFiles(env, platform)) {
    await writeText(file, replaceBlock((await readText(file)) ?? "", sh))
    written.push(file)
  }

  if (basename(env.SHELL ?? "") === "fish") {
    const fish = join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "fish", "conf.d", "sirket-opencode-models.fish")
    const body = Object.entries(vars)
      .map(([k, v]) => `set -gx ${k} ${shQuote(v)}`)
      .join("\n")
    await writeText(fish, `${BEGIN}\n${body}\n${END}\n`)
    written.push(fish)
  }
  return written
}
