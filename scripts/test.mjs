#!/usr/bin/env node
// Birim testlerini (test/*.test.ts) esbuild ile derleyip node:test ile çalıştırır.
import { build } from "esbuild"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const root = new URL("..", import.meta.url).pathname
const out = mkdtempSync(join(tmpdir(), "sirket-test-"))
const entries = readdirSync(join(root, "test")).filter((f) => f.endsWith(".test.ts")).map((f) => join(root, "test", f))
await build({
  entryPoints: entries,
  outdir: out,
  bundle: true,
  platform: "node",
  format: "esm",
  mainFields: ["module", "main"],
  packages: "bundle",
  external: ["node:*"],
  logLevel: "warning",
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
})
const files = readdirSync(out).map((f) => join(out, f))
const r = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" })
process.exit(r.status ?? 1)
