/**
 * config.toml'u metin olarak düzenler: kullanıcının yorumları ve diğer tabloları olduğu gibi kalır.
 * Yalnızca kök seviyedeki anahtarlar ve tek bir tablo ([model_providers.sirket]) değiştirilir.
 */
import { parse } from "smol-toml"

export const tomlValue = (v: string | number | boolean) => (typeof v === "string" ? JSON.stringify(v) : String(v))

const isHeader = (l: string) => /^\s*\[/.test(l)
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export function setRootKeys(text: string, values: Record<string, string | number | boolean>): string {
  const lines = text.split(/\r?\n/)
  let rootEnd = lines.findIndex(isHeader)
  if (rootEnd < 0) rootEnd = lines.length
  for (const [k, v] of Object.entries(values)) {
    const line = `${k} = ${tomlValue(v)}`
    const re = new RegExp(`^\\s*${esc(k)}\\s*=`)
    const idx = lines.slice(0, rootEnd).findIndex((l) => re.test(l))
    if (idx >= 0) lines[idx] = line
    else {
      // Kök bölümün sonundaki boş satırların önüne ekle.
      let at = rootEnd
      while (at > 0 && lines[at - 1].trim() === "") at--
      lines.splice(at, 0, line)
      rootEnd++
    }
  }
  return lines.join("\n")
}

/** `[name]` tablosunu (alt tabloları hariç) verilen anahtarlarla değiştirir; yoksa sona ekler. */
export function replaceTable(text: string, name: string, values: Record<string, string | number | boolean>): string {
  const lines = text.split(/\r?\n/)
  const parts = name.split(".")
  const headerRe = new RegExp(`^\\s*\\[\\s*${parts.map((p) => `(?:${esc(p)}|"${esc(p)}")`).join("\\s*\\.\\s*")}\\s*\\]\\s*(#.*)?$`)
  const start = lines.findIndex((l) => headerRe.test(l))
  const block = [`[${name}]`, ...Object.entries(values).map(([k, v]) => `${k} = ${tomlValue(v)}`)]
  if (start >= 0) {
    let end = start + 1
    while (end < lines.length && !isHeader(lines[end])) end++
    while (end > start + 1 && lines[end - 1].trim() === "") end--
    lines.splice(start, end - start, ...block)
    return lines.join("\n")
  }
  while (lines.length && lines[lines.length - 1].trim() === "") lines.pop()
  return [...lines, ...(lines.length ? [""] : []), ...block, ""].join("\n")
}

export function parseToml(text: string, file: string): any {
  try {
    return parse(text)
  } catch (e) {
    throw new Error(`${file} geçerli TOML değil; bozmamak için dokunulmadı (${(e as Error).message.split("\n")[0]}).`)
  }
}
