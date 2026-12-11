# Şirket LLM modelleri: AI kodlama araçları için paketler

Bu repo, şirket LLM gateway'ini (varsayılan `https://llm.sirket.com/v1`) popüler AI kodlama araçlarına bağlayan
npm paketlerini içerir. Her araç için ayrı bir paket var. Her paketin `init` komutu:

1. API anahtarını gizli girişle sorar ve kaydeder,
2. şirket CA sertifikasını sorar (boş geçilebilir),
3. aracın ayar dosyasına gateway'i ekler,
4. gateway'in `/models` listesinden **chat/completions** destekleyen modelleri bulur, aracın ayarına yazar ve listeler.

## Paketler

| Araç | Paket | Model listesi ne zaman güncellenir | Gateway'den beklenen API |
|---|---|---|---|
| opencode 1.x | [`@sirket/opencode-models`](packages/opencode) | Her açılışta (plugin) | `/v1/chat/completions` |
| OpenChamber, opencode 2.x | [`@sirket/openchamber-models`](packages/openchamber) | Her açılışta ve anahtar değişince (plugin) | `/v1/chat/completions` |
| Kilo CLI, Kilo Code (VS Code) | [`@sirket/kilo-models`](packages/kilo) | Her açılışta (plugin) | `/v1/chat/completions` |
| Claude Code | [`@sirket/claude-code-models`](packages/claude-code) | Her açılışta (SessionStart hook) | **`/v1/messages`** (Anthropic) |
| Codex CLI | [`@sirket/codex-models`](packages/codex) | Terminalde her `codex` açılışında (en çok 10 dk'da bir) | **`/v1/responses`** (OpenAI) |
| Cline (VS Code, CLI) | [`@sirket/cline-models`](packages/cline) | Terminal açılışında arka planda (en çok 6 saatte bir) | `/v1/chat/completions` |
| Roo Code (VS Code) | [`@sirket/roo-models`](packages/roo) | Profil her VS Code açılışında içe aktarılır; Roo listeyi `/models`'tan kendisi çeker | `/v1/chat/completions` |
| Continue (VS Code, JetBrains, `cn`) | [`@sirket/continue-models`](packages/continue) | Terminal açılışında arka planda (en çok 6 saatte bir) | `/v1/chat/completions` |
| Zed | [`@sirket/zed-models`](packages/zed) | Terminal açılışında arka planda (en çok 6 saatte bir) | `/v1/chat/completions` |

**Claude Code ve Codex'e dikkat:** Bu iki araç chat/completions konuşmaz. Claude Code yalnızca Anthropic Messages
API'si (`/v1/messages`), Codex yalnızca OpenAI Responses API'si (`/v1/responses`) ile çalışır. Gateway bunları
sunmuyorsa (ör. LiteLLM bu iki API'yi de sunabilir) bu iki paket bağlanamaz. `init` her iki API'yi de test eder ve
çalışmıyorsa söyler.

Plugin'i olan araçlarda (opencode, OpenChamber, Kilo) liste araç her açıldığında gerçekten yeniden çekilir. Diğer
araçların plugin sistemi yoktur. Onlarda paket, ayar dosyasını güncelleyen bir `sync` komutu kurar ve bunu aracın
açılışına (Claude Code hook'u, `codex` komutu) ya da terminal açılışına bağlar. İstediğiniz an elle de
çalıştırabilirsiniz: `npx @sirket/<paket> sync`.

## Kurulum (kullanıcılar için)

İlk kurulumda `~/.npmrc`'de Nexus adresi olmayabilir; bu yüzden `--registry` ile verin:

```bash
npx --registry https://NEXUS_ADRESI/repository/npm-group/ @sirket/opencode-models init
```

Diğer araçlar için paket adını değiştirin (ör. `@sirket/claude-code-models`). Birden fazla aracı kullanıyorsanız her
biri için kendi `init`'ini çalıştırın. Anahtar ve sertifika ortak dosyada tutulduğu için ikinci araçta da sorulur
ama aynı değeri girmeniz yeterlidir.

Kurulumdan sonra **yeni bir terminal açın** (ortam değişkenleri ve senkron satırları shell profiline yazılır).

### Ortak komutlar

| Komut | Ne yapar |
|---|---|
| `npx @sirket/<paket> init` | Kurulum sihirbazı |
| `npx @sirket/<paket> check` | Bağlantıyı test eder, chat modellerini listeler |
| `npx @sirket/<paket> sync` | (Plugin'i olmayan araçlar) Model listesini hemen aracın ayarına yazar |

### Etkileşimsiz kurulum (script, imaj hazırlama)

```bash
npx @sirket/codex-models init --key "$ANAHTAR" --ca /etc/ssl/sirket-ca.pem --yes
```

| Seçenek | Açıklama |
|---|---|
| `--key <anahtar>` | API anahtarı (ya da `COMPANY_LLM_API_KEY` ortam değişkeni) |
| `--ca <dosya>` | Şirket CA sertifikası (PEM). Boş için `--ca ""` |
| `--registry <url>` | Nexus registry (yalnız plugin paketleri: opencode, OpenChamber, Kilo) |
| `--base-url <url>` | Gateway adresi (varsayılan `https://llm.sirket.com/v1`) |
| `--provider-id <id>` | Araçlarda görünecek sağlayıcı kimliği (varsayılan `sirket`) |
| `--model <id>` | Öntanımlı model (plugin'i olmayan araçlar; verilmezse listeden seçilir) |
| `-y`, `--yes` | Opsiyonel soruları sorma |

## Ayarlar

Tüm paketler aynı ayarları aynı öncelik sırasıyla okur:

**ortam değişkeni > araca özel ayar (plugin options) > `~/.config/sirket-ai/config.json` > varsayılan**

| Ayar | Ortam değişkeni | Varsayılan |
|---|---|---|
| `baseURL` | `COMPANY_LLM_BASE_URL` | `https://llm.sirket.com/v1` |
| `providerId` | `COMPANY_LLM_PROVIDER_ID` | `sirket` |
| `name` | `COMPANY_LLM_NAME` | `Şirket LLM` |
| `include` (regex, yalnız eşleşen modeller) | `COMPANY_LLM_INCLUDE` | — |
| `exclude` (regex, eşleşenler çıkarılır) | `COMPANY_LLM_EXCLUDE` | — |
| `caFile` | `COMPANY_LLM_CA_FILE` | — |
| API anahtarı | `COMPANY_LLM_API_KEY` | — |

`~/.config/sirket-ai/config.json` (izin 600) tüm paketlerin ortak dosyasıdır: `init` anahtarı ve verilen ayarları
buraya yazar. Örnek:

```json
{ "apiKey": "…", "baseURL": "https://llm.sirket.com/v1", "caFile": "/etc/ssl/sirket-ca.pem", "exclude": "mini|preview" }
```

### Chat modeli nasıl tespit ediliyor?

1. Gateway model bilgisi veriyorsa (`capabilities`, `supported_endpoints`, `mode`/`type`) ona bakılır. LiteLLM'in
   `/model/info` cevabı da okunur; context ve çıktı limitleri de buradan alınır.
2. Bilgi yoksa model adına bakılır: embedding, rerank, whisper/tts/ses, görsel (dall-e, flux…), moderation ve
   realtime modelleri elenir.
3. `include`/`exclude` ile sonuç ayrıca daraltılabilir.

## Sertifika (CA)

`init` CA dosya yolunu sorar. Verilirse:

- `~/.npmrc`'ye `cafile` olarak eklenir (npm/npx ve opencode/Kilo plugin kurulumu Nexus'a güvenir).
- `NODE_EXTRA_CA_CERTS` kalıcı yapılır: Linux/macOS'ta `~/.profile`, `~/.bashrc`, `~/.zshrc` (shell'e göre),
  fish için `conf.d`; Windows'ta `setx`.
- `~/.config/sirket-ai/config.json`'a `caFile` olarak yazılır; plugin'ler ve `sync` istekleri bu CA'yı kullanır.
- Codex için ayrıca `CODEX_CA_CERTIFICATE` kalıcı yapılır (Codex Rust ile yazılmıştır, Node değişkenini okumaz).
- Continue için config.yaml'daki modellere `requestOptions.caBundlePath` yazılır.

`~/.npmrc`'deki `cafile`, npm'in güvendiği sertifikaların **yerine** geçer. Nexus şirket CA'sıyla imzalıysa sorun
olmaz; npmjs.org'a doğrudan da çıkıyorsanız CA dosyasına genel kök sertifikaları da ekleyin.

**Masaüstü uygulamaları (VS Code, Zed, Cursor):** Masaüstünden açılan uygulamalar shell profilindeki değişkenleri
her zaman görmez (özellikle macOS). En sağlam yol şirket CA'sını işletim sisteminin sertifika deposuna eklemektir;
VS Code ve Zed sistem deposuna güvenir. Kilo Code için ayrıca VS Code ayarı `kilo-code.new.extraCaCerts` vardır.

## Dış istekler

| Araç | Kapatılan | Nasıl |
|---|---|---|
| opencode 1.x / 2.x, OpenChamber | models.dev kataloğu, otomatik güncelleme | `OPENCODE_DISABLE_MODELS_FETCH=1`, `"autoupdate": false` |
| Kilo | models.dev kataloğu, otomatik güncelleme | `KILO_DISABLE_MODELS_FETCH=1`, `"autoupdate": false` |
| Claude Code | telemetri, hata raporu, otomatik güncelleme vb. | `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` (settings.json `env`) |
| Codex | açılışta sürüm kontrolü | `check_for_update_on_startup = false` |

Ayar adları ilgili sürümlerin kaynak kodundan doğrulandı ve internet erişimi olmayan bir ortamda test edildi. Kilo,
opencode'un `OPENCODE_` önekini `KILO_` olarak değiştirmiştir; `OPENCODE_DISABLE_MODELS_FETCH` Kilo'da işe yaramaz.

## Nexus'a yayınlama (geliştiriciler için)

### 1. Nexus tarafı

- **npm-hosted:** Şirket paketleri buraya publish edilir. Paketlerdeki `publishConfig.registry` buraya bakar.
- **npm-proxy:** `https://registry.npmjs.org`'u proxy'ler.
- **npm-group:** hosted ve proxy'yi birleştirir. Kullanıcıların `~/.npmrc`'deki `registry` adresi bu olmalıdır.

opencode ve Kilo açılışta kendi `@opencode-ai/plugin` / `@kilocode/plugin` paketlerini de kurmaya çalışır. Group
reposu npmjs'i proxy'lemiyorsa log'da zararsız bir uyarı çıkar; şirket plugin'i yine çalışır.

### 2. Adresleri doldurun

Her paketin `package.json`'ındaki `publishConfig.registry` alanını (`https://NEXUS_ADRESI/repository/npm-hosted/`)
ve README'lerdeki `NEXUS_ADRESI` yer tutucularını gerçek adresle değiştirin:

```bash
grep -rl NEXUS_ADRESI --include=package.json --include=README.md . | grep -v node_modules | xargs sed -i 's#NEXUS_ADRESI#nexus.sirket.com#g'
```

### 3. Yayınlama

```bash
npm install
```

```bash
npm test
```

```bash
npm login --registry https://NEXUS_ADRESI/repository/npm-hosted/
```

```bash
npm publish --workspaces
```

Tek bir paketi yayınlamak için: `npm publish -w packages/codex`. Sürüm yükseltmek için: `npm version patch -w packages/codex`.

Paketler esbuild ile tek dosyaya derlenir (`dist/`); ortak kod (`packages/core`) ve üçüncü taraf kütüphaneler
gömülüdür. Yayınlanan paketlerin çalışma zamanı bağımlılığı yoktur; `packages/core` yayınlanmaz.

### 4. Yeni sürümü kullanıcılara dağıtma

- **Plugin paketleri (opencode, OpenChamber, Kilo):** Araç plugin'i ilk açılışta kendi önbelleğine kurar
  (`~/.cache/opencode/packages/`, `~/.cache/opencode/npm/`, `~/.cache/kilo/packages/`) ve sonraki açılışlarda
  her zaman yeniden indirmez. Kullanıcı ilgili `@sirket/...` klasörünü silerse yeni sürüm kurulur. Ya da ayar
  dosyasında sürüm sabitlenir (`"@sirket/opencode-models@1.2.0"`); sürüm değişince yeni sürüm kurulur.
- **Diğer paketler:** `init`, `sync` komutunu `~/.local/share/sirket-ai/<araç>/cli.mjs` altına kopyalar. Yeni sürüm
  için kullanıcı `npx @sirket/<paket>@latest init`'i tekrar çalıştırır (ayarlar korunur, tekrar çalıştırmak güvenlidir).

### Geliştirme

```bash
npm install
```

```bash
npm test
```

| Klasör | İçerik |
|---|---|
| `packages/core/src` | Ortak kod: ayarlar, CA destekli HTTP, model filtresi, önbellek, init/check/sync komut çatısı, dosya düzenleme |
| `packages/core/src/opencode-v1.ts` | opencode 1.x ve Kilo için ortak plugin |
| `packages/<araç>/src/cli.ts` | Araca özel yapılandırma (`Agent` tanımı) |
| `packages/<araç>/src/plugin.ts` | Plugin (yalnızca opencode, OpenChamber, Kilo) |
| `scripts/build.mjs` | esbuild ile paket derleme |
| `test/` | Birim testleri |

Plugin dosyaları **yalnızca default export** içermelidir: opencode ve Kilo named export'ları eski tip plugin sanıp
çağırır.

Dosya düzenlemeleri kullanıcının ayarlarını korur: JSON/JSONC dosyalarındaki yorumlar ve biçim (jsonc-parser),
YAML yorumları (Continue) ve TOML yorumları/tabloları (Codex) olduğu gibi kalır. Okunamayan (bozuk) bir dosyaya
hiç dokunulmaz, hata verilir.

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| `init` paketi bulamıyor (404) | İlk kurulumda `npx --registry https://NEXUS_ADRESI/repository/npm-group/ …` kullanın. |
| `TLS sertifika hatası` / `UNABLE_TO_VERIFY_LEAF_SIGNATURE` | `init`'i `--ca` ile tekrar çalıştırın; yeni terminal açın. Masaüstü uygulamaları için CA'yı sistem deposuna ekleyin. |
| `API anahtarı reddedildi (HTTP 401)` | Anahtarı kontrol edip `init`'i tekrar çalıştırın. |
| opencode/Kilo açılışında "API anahtarı bulunamadı" uyarısı | `npx @sirket/<paket> init` ya da `opencode auth login` / `kilo auth login` → "Şirket LLM". |
| Modeller görünmüyor | `npx @sirket/<paket> check` ile listeyi kontrol edin; `include`/`exclude` ayarlarına bakın. |
| Liste eski | Plugin'siz araçlarda `npx @sirket/<paket> sync`. Plugin'li araçlarda aracı yeniden başlatın. |
| Sunucuya ulaşılamıyor | Plugin'ler ve `sync` son başarılı listeyi (`~/.cache/sirket-ai/`) kullanır; opencode/Kilo ekranda uyarı gösterir. |
| Claude Code: "doesn't recognize the model" uyarısı | Bilgi amaçlıdır: Claude Code, Anthropic dışı model adlarının context boyutunu bilmez. Gerekirse `CLAUDE_CODE_MAX_CONTEXT_TOKENS` ayarlayın. |
| Claude Code/Codex: Messages/Responses testi başarısız | Gateway bu API'yi sunmuyor demektir; bu araçlar o gateway ile çalışamaz. |
| `… geçerli JSON/TOML/YAML değil; dokunulmadı` | Belirtilen ayar dosyasını düzeltip `init`'i tekrar çalıştırın. |
| Windows | `setx` ile yazılan değişkenler yeni açılan terminallerde geçerli olur. Terminal açılışında senkron Windows'ta kurulmaz; `sync`'i elle ya da Görev Zamanlayıcı ile çalıştırın. |
