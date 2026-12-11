/** ~/.npmrc ve kalıcı ortam değişkenleri (shell profilleri, fish, Windows setx). Hepsi idempotent. */
import { execFileSync } from "node:child_process"
import { homedir } from "node:os"
import { basename, join } from "node:path"
import { readText, writeText } from "./fsutil.js"
import { xdgConfig, type Env } from "./settings.js"

// --------------------------------------------------------------------------- .npmrc

/** `key=value` satırını değiştirir ya da sona ekler; diğer satırlar aynen kalır. */
export function setIniKey(content: string, key: string, value: string): string {
  const lines = content.split(/\r?\n/)
  const re = new RegExp(`^\\s*${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*=`)
  const idx = lines.findIndex((l) => re.test(l))
  const line = `${key}=${value}`
  if (idx >= 0) lines[idx] = line
  while (lines.length && lines[lines.length - 1] === "") lines.pop()
  if (idx < 0) lines.push(line)
  return lines.join("\n") + "\n"
}

export async function updateNpmrc(values: Record<string, string>, file = join(homedir(), ".npmrc")) {
  let content = (await readText(file)) ?? ""
  for (const [k, v] of Object.entries(values)) content = setIniKey(content, k, v)
  await writeText(file, content)
  return file
}

// --------------------------------------------------------------------------- profil blokları

export const markers = (id: string) => ({ begin: `# >>> ${id} >>>`, end: `# <<< ${id} <<<` })

/** Dosyadaki işaretli bloğu yenisiyle değiştirir (yoksa sona ekler). body boşsa bloğu siler. */
export function replaceBlock(content: string, body: string, id: string): string {
  const { begin, end } = markers(id)
  const block = body ? `${begin}\n${body}\n${end}\n` : ""
  const start = content.indexOf(begin)
  const stop = content.indexOf(end)
  if (start >= 0 && stop > start) return content.slice(0, start) + block + content.slice(stop + end.length).replace(/^\n/, "")
  if (!block) return content
  if (!content) return block
  return content.replace(/\n*$/, "\n\n") + block
}

export const shQuote = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`

/** Ortam değişkenleri hangi profil dosyalarına yazılacak? */
export function profileFiles(env: Env = process.env, platform = process.platform): string[] {
  const home = homedir()
  const shell = basename(env.SHELL ?? "")
  const files = [join(home, ".profile")]
  if (shell === "zsh" || platform === "darwin") files.push(join(home, ".zshrc"))
  if (shell === "bash" || shell === "") files.push(join(home, ".bashrc"))
  if (shell === "bash" && platform === "darwin") files.push(join(home, ".bash_profile"))
  return [...new Set(files)]
}

export type ShellExtra = { sh?: string; fish?: string }

/**
 * Değişkenleri kalıcı yapar. `id` bloğun işaretidir (her paketin kendi bloğu olur, birbirini ezmez).
 * `extra` interaktif shell'e eklenecek satırlardır (ör. açılışta model senkronu).
 */
export async function persistEnv(
  id: string,
  vars: Record<string, string>,
  extra: ShellExtra = {},
  env: Env = process.env,
  platform = process.platform,
): Promise<string[]> {
  if (platform === "win32") {
    for (const [k, v] of Object.entries(vars)) execFileSync("setx", [k, v], { stdio: "ignore" })
    return Object.keys(vars).length ? ["Windows kullanıcı ortam değişkenleri (setx)"] : []
  }

  const written: string[] = []
  const sh = [...Object.entries(vars).map(([k, v]) => `export ${k}=${shQuote(v)}`), ...(extra.sh ? [extra.sh] : [])].join("\n")
  for (const file of profileFiles(env, platform)) {
    // ~/.profile yalnız login shell'de okunur; interaktif satırlar (extra) rc dosyalarına yeter ama zararı yok.
    await writeText(file, replaceBlock((await readText(file)) ?? "", sh, id))
    written.push(file)
  }

  if (basename(env.SHELL ?? "") === "fish") {
    const slug = id.replace(/^@/, "").replace(/[^a-z0-9]+/gi, "-")
    const fish = join(xdgConfig(env), "fish", "conf.d", `${slug}.fish`)
    const body = [
      ...Object.entries(vars).map(([k, v]) => `set -gx ${k} ${shQuote(v)}`),
      ...(extra.fish ? [extra.fish] : []),
    ].join("\n")
    const { begin, end } = markers(id)
    await writeText(fish, `${begin}\n${body}\n${end}\n`)
    written.push(fish)
  }
  return written
}
