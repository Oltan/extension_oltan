import assert from "node:assert/strict"
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { replaceBlock, setIniKey } from "../packages/core/src/env.js"
import { editJSONC, parseJSONC } from "../packages/core/src/fsutil.js"
import { isChatModel, toModelInfo } from "../packages/core/src/models.js"
import { saveV1Key, updateV1Config, type V1App } from "../packages/core/src/opencode-v1.js"
import { resolveSettings, updateSharedConfig } from "../packages/core/src/settings.js"
import { parseToml, replaceTable, setRootKeys } from "../packages/codex/src/toml.js"
import opencodePlugin from "../packages/opencode/src/plugin.js"
import * as opencodeModule from "../packages/opencode/src/plugin.js"
import kiloPlugin from "../packages/kilo/src/plugin.js"
import * as kiloModule from "../packages/kilo/src/plugin.js"
import chamberPlugin from "../packages/openchamber/src/plugin.js"
import * as chamberModule from "../packages/openchamber/src/plugin.js"

const tmp = () => mkdtemp(join(tmpdir(), "sirket-"))
const APP: V1App = { app: "opencode", packageName: "@sirket/opencode-models", bin: "opencode", configFiles: ["opencode.json"] }

test("plugin modülleri yalnızca default export eder", () => {
  for (const [m, p, id] of [
    [opencodeModule, opencodePlugin, "@sirket/opencode-models"],
    [kiloModule, kiloPlugin, "@sirket/kilo-models"],
    [chamberModule, chamberPlugin, "@sirket/openchamber-models"],
  ] as const) {
    assert.deepEqual(Object.keys(m), ["default"])
    assert.equal(p.id, id)
  }
  assert.equal(typeof opencodePlugin.server, "function")
  assert.equal(typeof kiloPlugin.server, "function")
  assert.equal(typeof chamberPlugin.setup, "function")
})

test("ayar önceliği: env > options > ortak dosya > varsayılan", async () => {
  const env = { XDG_CONFIG_HOME: await tmp() }
  assert.equal(resolveSettings({}, env).baseURL, "https://llm.sirket.com/v1")
  await updateSharedConfig({ baseURL: "https://ortak/v1", apiKey: "k" }, env)
  assert.equal(resolveSettings({}, env).baseURL, "https://ortak/v1")
  assert.equal(resolveSettings({ baseURL: "https://a/v1/" }, env).baseURL, "https://a/v1")
  assert.equal(resolveSettings({ baseURL: "https://a/v1" }, { ...env, COMPANY_LLM_BASE_URL: "https://b/v1" }).baseURL, "https://b/v1")
  const f = join(env.XDG_CONFIG_HOME, "sirket-ai", "config.json")
  if (process.platform !== "win32") assert.equal((await stat(f)).mode & 0o777, 0o600)
  await updateSharedConfig({ baseURL: undefined }, env)
  assert.deepEqual(JSON.parse(await readFile(f, "utf8")), { apiKey: "k" })
})

test("chat modeli filtresi ve limitler", () => {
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
  const m = toModelInfo({ id: "x", max_input_tokens: 32000, max_output_tokens: 64000 })
  assert.equal(m.context, 32000)
  assert.equal(m.output, 32000)
})

test("auth.json: diğer kayıtlar korunur, izin 600, bozuk dosyaya dokunulmaz", async () => {
  const file = join(await tmp(), "auth.json")
  await writeFile(file, JSON.stringify({ anthropic: { type: "api", key: "a" } }))
  await saveV1Key(APP, "sirket", "k1", file)
  await saveV1Key(APP, "sirket", "k2", file)
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), { anthropic: { type: "api", key: "a" }, sirket: { type: "api", key: "k2" } })
  if (process.platform !== "win32") assert.equal((await stat(file)).mode & 0o777, 0o600)
  await writeFile(file, "{bozuk")
  await assert.rejects(saveV1Key(APP, "sirket", "k", file))
  assert.equal(await readFile(file, "utf8"), "{bozuk")
})

test("opencode config: plugin eklenir, yorumlar korunur, tekrar çalıştırmak değiştirmez", async () => {
  const file = join(await tmp(), "opencode.jsonc")
  await writeFile(file, '{\n  // yorum\n  "plugin": ["baska"],\n  "theme": "x",\n}\n')
  const r1 = await updateV1Config(APP, {}, file)
  assert.equal(r1.pluginAdded, true)
  const text = await readFile(file, "utf8")
  assert.match(text, /\/\/ yorum/)
  assert.deepEqual(parseJSONC(text), { plugin: ["baska", "@sirket/opencode-models"], theme: "x", autoupdate: false })
  const r2 = await updateV1Config(APP, {}, file)
  assert.equal(r2.changed, false)
  await updateV1Config(APP, { baseURL: "https://a/v1" }, file)
  assert.deepEqual(parseJSONC(await readFile(file, "utf8")).plugin[1], ["@sirket/opencode-models", { baseURL: "https://a/v1" }])
})

test("JSONC: bozuk dosyaya dokunulmaz", async () => {
  const file = join(await tmp(), "settings.json")
  await writeFile(file, '{ "a": ')
  await assert.rejects(editJSONC(file, [{ path: ["b"], value: 1 }]))
  assert.equal(await readFile(file, "utf8"), '{ "a": ')
})

test(".npmrc ve profil bloğu idempotent", () => {
  assert.equal(setIniKey("a=1\nregistry=x\n", "registry", "y"), "a=1\nregistry=y\n")
  assert.equal(setIniKey("", "cafile", "/ca.pem"), "cafile=/ca.pem\n")
  const once = replaceBlock("# benim\n", "export A=1", "@sirket/x")
  assert.equal(replaceBlock(once, "export A=1", "@sirket/x"), once)
  const two = replaceBlock(once, "export B=2", "@sirket/y")
  assert.match(two, /export A=1/)
  assert.match(replaceBlock(two, "export A=3", "@sirket/x"), /export A=3[\s\S]*export B=2/)
})

test("Codex config.toml: yorumlar ve diğer tablolar korunur", () => {
  const src = '# yorum\nmodel = "gpt-5.5"\n\n[projects."/x"]\ntrust_level = "trusted"\n\n[model_providers.sirket]\nname = "eski"\nbase_url = "https://eski"\n\n[mcp_servers.a]\ncommand = "a"\n'
  let t = setRootKeys(src, { model_provider: "sirket", model: "gpt-4o" })
  t = replaceTable(t, "model_providers.sirket", { name: "Şirket", base_url: "https://yeni/v1", wire_api: "responses" })
  const c = JSON.parse(JSON.stringify(parseToml(t, "config.toml")))
  assert.equal(c.model, "gpt-4o")
  assert.equal(c.model_provider, "sirket")
  assert.deepEqual(c.model_providers.sirket, { name: "Şirket", base_url: "https://yeni/v1", wire_api: "responses" })
  assert.equal(c.projects["/x"].trust_level, "trusted")
  assert.equal(c.mcp_servers.a.command, "a")
  assert.match(t, /^# yorum/)
  assert.equal(replaceTable(t, "model_providers.sirket", { name: "Şirket", base_url: "https://yeni/v1", wire_api: "responses" }), t)
  const fresh = replaceTable(setRootKeys("", { model_provider: "sirket" }), "model_providers.sirket", { name: "x" })
  assert.deepEqual(JSON.parse(JSON.stringify(parseToml(fresh, "f"))), { model_provider: "sirket", model_providers: { sirket: { name: "x" } } })
})


