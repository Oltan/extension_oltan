/** Dosya yardımcıları. Yazmalar yerinde yapılır (symlink'li dotfile'lar korunur). */
import { chmod, copyFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import * as jsonc from "jsonc-parser"

export async function readText(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, "utf8")
  } catch (e: any) {
    if (e?.code === "ENOENT") return undefined
    throw e
  }
}

export async function writeText(file: string, content: string, mode?: number) {
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, content, mode ? { mode } : undefined)
  if (mode) await chmod(file, mode).catch(() => {})
}

export async function copy(src: string, dest: string, mode?: number) {
  await mkdir(dirname(dest), { recursive: true })
  await copyFile(src, dest)
  if (mode) await chmod(dest, mode).catch(() => {})
}

/** Saf JSON okur. Dosya yoksa undefined; okunamıyorsa dosyaya dokunmamak için hata verir. */
export async function readJSON(file: string): Promise<any> {
  const text = await readText(file)
  if (!text?.trim()) return undefined
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`${file} geçerli JSON değil; bozmamak için dokunulmadı. Dosyayı düzeltip tekrar deneyin.`)
  }
}

export async function writeJSON(file: string, value: unknown, mode?: number) {
  await writeText(file, JSON.stringify(value, null, 2) + "\n", mode)
}

/**
 * Yorum ve sondaki virgül içerebilen JSON (VS Code / Zed settings.json). Değişiklikler metin üzerinde
 * yapılır; kullanıcının yorumları ve biçimi korunur. Dosya hiç ayrıştırılamıyorsa hata verir.
 */
export async function editJSONC(
  file: string,
  edits: Array<{ path: jsonc.JSONPath; value: unknown; append?: boolean }>,
  mode?: number,
): Promise<boolean> {
  let text = (await readText(file)) ?? ""
  if (!text.trim()) text = "{}\n"
  const errors: jsonc.ParseError[] = []
  jsonc.parse(text, errors, { allowTrailingComma: true })
  if (errors.length) throw new Error(`${file} okunamadı (JSON hatası); bozmamak için dokunulmadı.`)
  const before = text
  for (const e of edits) {
    const indent = /\n(\t| +)"/.exec(text)?.[1]
    text = jsonc.applyEdits(
      text,
      jsonc.modify(text, e.path, e.value, {
        isArrayInsertion: e.append,
        formattingOptions: { insertSpaces: indent !== "\t", tabSize: indent && indent !== "\t" ? indent.length : 2 },
      }),
    )
  }
  if (text === before) return false
  await writeText(file, text, mode)
  return true
}

export function parseJSONC(text: string | undefined): any {
  return text ? jsonc.parse(text, [], { allowTrailingComma: true }) : undefined
}
