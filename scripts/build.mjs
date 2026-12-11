#!/usr/bin/env node
// Paketi esbuild ile tek dosyalara derler: ortak çekirdek (packages/core) ve
// üçüncü taraf yardımcılar pakete gömülür, yayınlanan paketin bağımlılığı olmaz.
// Kullanım (paket klasöründe): node ../../scripts/build.mjs
import { build } from "esbuild"
import { chmodSync, existsSync, rmSync } from "node:fs"
import { join } from "node:path"

const cwd = process.cwd()
rmSync(join(cwd, "dist"), { recursive: true, force: true })

const common = {
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node18",
  legalComments: "none",
  mainFields: ["module", "main"],
  logLevel: "warning",
  // CommonJS bağımlılıkları (yaml vb.) ESM paket içinde require kullanabilsin.
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
}

if (existsSync(join(cwd, "src/plugin.ts")))
  await build({ ...common, entryPoints: [join(cwd, "src/plugin.ts")], outfile: join(cwd, "dist/index.js") })

await build({
  ...common,
  entryPoints: [join(cwd, "src/cli.ts")],
  outfile: join(cwd, "dist/cli.js"),
  banner: { js: "#!/usr/bin/env node\n" + common.banner.js },
})
chmodSync(join(cwd, "dist/cli.js"), 0o755)
