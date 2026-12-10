import assert from "node:assert/strict"
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { isChatModel, resolveSettings } from "../dist/core.js"
import plugin from "../dist/index.js"
import * as indexModule from "../dist/index.js"
import { replaceBlock, saveApiKey, setIniKey, updateOpencodeConfig } from "../dist/setup.js"

const tmp = () => mkdtemp(join(tmpdir(), "ocm-"))

test("index yalnızca default { id, server } export eder", () => {
  assert.deepEqual(Object.keys(indexModule), ["default"])
  assert.equal(plugin.id, "@sirket/opencode-models")
  assert.equal(typeof plugin.server, "function")
})

test("ayar önceliği: env > options > varsayılan", () => {
  assert.equal(resolveSettings({}, {}).baseURL, "https://llm.sirket.com/v1")
  assert.equal(resolveSettings({ baseURL: "https://a/v1/" }, {}).baseURL, "https://a/v1")
  assert.equal(resolveSettings({ baseURL: "https://a/v1" }, { COMPANY_LLM_BASE_URL: "https://b/v1" }).baseURL, "https://b/v1")
  const s = resolveSettings({ providerId: "x", name: "X", include: "gpt", exclude: "mini", caFile: "/ca.pem" }, {})
  assert.deepEqual(s, { baseURL: "https://llm.sirket.com/v1", providerId: "x", name: "X", include: "gpt", exclude: "mini", caFile: "/ca.pem" })
})

test("chat modeli filtresi", () => {
  const s = {}
  assert.equal(isChatModel({ id: "gpt-4o" }, s), true)
  assert.equal(isChatModel({ id: "text-embedding-3-large" }, s), false)
  assert.equal(isChatModel({ id: "whisper-1" }, s), false)
  assert.equal(isChatModel({ id: "custom", mode: "embedding" }, s), false)
  assert.equal(isChatModel({ id: "custom", mode: "chat" }, s), true)
  assert.equal(isChatModel({ id: "x", supported_endpoints: ["/v1/chat/completions"] }, s), true)
  assert.equal(isChatModel({ id: "x", capabilities: { chat_completions: false } }, s), false)
  assert.equal(isChatModel({ id: "gpt-4o-mini" }, { exclude: "mini" }), false)
  assert.equal(isChatModel({ id: "llama" }, { include: "^gpt" }), false)
})

test("auth.json: diğer kayıtlar korunur, izin 600", async () => {
  const dir = await tmp()
  const file = join(dir, "auth.json")
  await writeFile(file, JSON.stringify({ anthropic: { type: "api", key: "a" } }))
  await saveApiKey("sirket", "k1", file)
  await saveApiKey("sirket", "k2", file)
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), {
    anthropic: { type: "api", key: "a" },
    sirket: { type: "api", key: "k2" },
  })
  if (process.platform !== "win32") assert.equal((await stat(file)).mode & 0o777, 0o600)
})

test("auth.json bozuksa dokunulmaz", async () => {
  const dir = await tmp()
  const file = join(dir, "auth.json")
  await writeFile(file, "{bozuk")
  await assert.rejects(saveApiKey("sirket", "k", file))
  assert.equal(await readFile(file, "utf8"), "{bozuk")
})

test("opencode.json: yoksa oluşturur, plugin varsa dokunmaz, diğer ayarları korur", async () => {
  const dir = await tmp()
  let r = await updateOpencodeConfig({}, dir)
  assert.equal(r.pluginAdded, true)
  let cfg = JSON.parse(await readFile(r.file, "utf8"))
  assert.deepEqual(cfg.plugin, ["@sirket/opencode-models"])
  assert.equal(cfg.autoupdate, false)

  await writeFile(r.file, JSON.stringify({ theme: "x", plugin: ["other", ["@sirket/opencode-models@1.2.0", { baseURL: "u" }]] }))
  r = await updateOpencodeConfig({ caFile: "/ca" }, dir)
  assert.equal(r.pluginAdded, false)
  cfg = JSON.parse(await readFile(r.file, "utf8"))
  assert.deepEqual(cfg.plugin, ["other", ["@sirket/opencode-models@1.2.0", { baseURL: "u" }]])
  assert.equal(cfg.theme, "x")
  assert.equal(cfg.autoupdate, false)

  await writeFile(r.file, JSON.stringify({ plugin: ["other"] }))
  await updateOpencodeConfig({ caFile: "/ca" }, dir)
  cfg = JSON.parse(await readFile(r.file, "utf8"))
  assert.deepEqual(cfg.plugin, ["other", ["@sirket/opencode-models", { caFile: "/ca" }]])
})

test("opencode.json yorum içeriyorsa dokunulmaz", async () => {
  const dir = await tmp()
  const file = join(dir, "opencode.json")
  const original = '{\n  // yorum\n  "theme": "x"\n}\n'
  await writeFile(file, original)
  await assert.rejects(updateOpencodeConfig({}, dir))
  assert.equal(await readFile(file, "utf8"), original)
})

test(".npmrc anahtarları güncellenir, diğer satırlar korunur", () => {
  const before = "//nexus/:_auth=abc\nregistry=https://old/\nstrict-ssl=true\n"
  const after = setIniKey(setIniKey(before, "registry", "https://new/"), "cafile", "/ca.pem")
  assert.equal(after, "//nexus/:_auth=abc\nregistry=https://new/\nstrict-ssl=true\ncafile=/ca.pem\n")
  assert.equal(setIniKey("", "registry", "r"), "registry=r\n")
})

test("profil bloğu idempotent", () => {
  const once = replaceBlock("alias ll='ls -l'\n", "export A='1'")
  const twice = replaceBlock(once, "export A='2'")
  assert.equal(twice.match(/>>> @sirket/g).length, 1)
  assert.ok(twice.startsWith("alias ll='ls -l'\n"))
  assert.ok(twice.includes("export A='2'") && !twice.includes("export A='1'"))
  assert.equal(replaceBlock(twice, "export A='2'"), twice)
})
