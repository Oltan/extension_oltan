# @sirket/opencode-models

[opencode](https://opencode.ai) için şirket içi plugin. opencode her açıldığında şirket LLM gateway'indeki
(`https://llm.sirket.com/v1`) güncel modelleri çeker. Yalnızca **chat/completions** destekleyenleri opencode'a
`sirket/<model>` adıyla ekler.

- Kurulumu tek komut yapar: `npx @sirket/opencode-models init`
- API anahtarı `opencode auth login` ekranında da **Şirket LLM** adıyla girilebilir.
- Embedding, whisper/tts, görsel, rerank ve moderation modelleri elenir.
- Gateway'e ulaşılamazsa son başarılı model listesi önbellekten kullanılır ve opencode ekranında uyarı çıkar.
- Dış internete istek atmaz (aşağıda [Dış istekler](#dış-istekler) bölümüne bakın).

Test edilen sürüm: **opencode 1.19.6**.

---

## Kurulum (kullanıcılar için)

Gereken: Node.js 18+ (npx için) ve opencode.

```bash
npx --registry https://NEXUS_ADRESI/repository/npm-group/ @sirket/opencode-models init
```

`--registry` sadece ilk kurulumda gerekir, çünkü bu adımda `~/.npmrc`'de henüz Nexus adresi yoktur. Init, Nexus
adresini `~/.npmrc`'ye yazar ve sonraki komutlar oradan okur. Şirket CA sertifikası olmadan Nexus'a TLS ile
bağlanılamıyorsa komutu şöyle verin:

```bash
NODE_EXTRA_CA_CERTS=/yol/sirket-ca.pem npx --registry https://NEXUS_ADRESI/repository/npm-group/ @sirket/opencode-models init
```

### init ne yapar?

| Adım | Ne yapar | Nereye yazar |
|---|---|---|
| 1. API anahtarı | Anahtarı gizli girişle sorar (ekranda `*` görünür). | `~/.local/share/opencode/auth.json` → `"sirket": {"type":"api","key":…}`. Dosya izni 600 olur, diğer provider kayıtlarına dokunulmaz. |
| 2. opencode ayarı | Plugin satırını ekler ve `"autoupdate": false` yapar. Plugin satırı zaten varsa ona dokunmaz. | `~/.config/opencode/opencode.json` |
| 3. CA sertifikası (opsiyonel) | Şirket CA dosyasının yolunu sorar, boş geçilebilir. | `~/.npmrc` → `cafile=…`. Ayrıca `NODE_EXTRA_CA_CERTS` kalıcı olur ve plugin ayarlarına `caFile` eklenir. |
| 4. Nexus registry (opsiyonel) | Registry adresini sorar, boş geçilebilir. | `~/.npmrc` → `registry=…` |
| 5. Bağlantı testi | `/models` adresine istek atar ve bulunan chat modellerini listeler. | — |

Kalıcı ortam değişkenleri (`OPENCODE_DISABLE_MODELS_FETCH=1`, CA verildiyse `NODE_EXTRA_CA_CERTS`) şuralara yazılır:

- **Linux / macOS:** `~/.profile` ile birlikte kullanılan kabuğa göre `~/.bashrc`, `~/.zshrc` veya `~/.bash_profile`.
  fish kullanıyorsanız `~/.config/fish/conf.d/sirket-opencode-models.fish`. Değişkenler
  `# >>> @sirket/opencode-models >>>` ile başlayan bir blok içinde durur. init tekrar çalıştırılırsa blok güncellenir,
  dosyadaki diğer satırlara dokunulmaz.
- **Windows:** `setx` ile kullanıcı ortam değişkeni olarak yazılır.

Değişikliklerin geçerli olması için **yeni bir terminal açın**, ardından `opencode` çalıştırın.

### Etkileşimsiz kullanım (script, imaj hazırlama)

```bash
npx @sirket/opencode-models init --key "$SIRKET_KEY" --ca /etc/ssl/sirket-ca.pem --registry https://NEXUS_ADRESI/repository/npm-group/
```

| Seçenek | Açıklama |
|---|---|
| `--key <anahtar>` | API anahtarı. Bunun yerine `COMPANY_LLM_API_KEY` ortam değişkeni de kullanılabilir. |
| `--ca <dosya>` | CA sertifikası (PEM). `--ca ""` verilirse bu adım atlanır. |
| `--registry <url>` | Nexus adresi. `--registry ""` verilirse bu adım atlanır. |
| `--base-url <url>` | API adresi. Verilirse opencode.json'daki plugin ayarlarına yazılır. |
| `--provider-id <id>` | opencode'daki provider adı. Varsayılan: `sirket`. |
| `-y, --yes` | Opsiyonel soruları sormaz. |

Bağlantıyı sonradan test etmek için:

```bash
npx @sirket/opencode-models check
```

API anahtarını değiştirmek için `opencode auth login` çalıştırıp **Şirket LLM**'i seçin ya da init'i tekrar çalıştırın.

---

## Ayarlar

opencode.json'da plugin satırına seçenekler verilebilir:

```json
{
  "plugin": [
    ["@sirket/opencode-models", {
      "baseURL": "https://llm.sirket.com/v1",
      "providerId": "sirket",
      "name": "Şirket LLM",
      "include": "^(gpt|qwen)",
      "exclude": "mini|preview",
      "caFile": "/etc/ssl/sirket-ca.pem"
    }]
  ],
  "autoupdate": false
}
```

Her seçenek bir ortam değişkeniyle de verilebilir. **Öncelik sırası: ortam değişkeni > plugin seçeneği > varsayılan.**

| Seçenek | Ortam değişkeni | Varsayılan | Açıklama |
|---|---|---|---|
| `baseURL` | `COMPANY_LLM_BASE_URL` | `https://llm.sirket.com/v1` | OpenAI uyumlu API adresi |
| `providerId` | `COMPANY_LLM_PROVIDER_ID` | `sirket` | opencode provider id'si (`auth.json` kaydı da bu adla tutulur) |
| `name` | `COMPANY_LLM_NAME` | `Şirket LLM` | Ekranda görünen ad |
| `include` | `COMPANY_LLM_INCLUDE` | – | Sadece bu regex'e uyan model id'leri alınır |
| `exclude` | `COMPANY_LLM_EXCLUDE` | – | Bu regex'e uyan model id'leri çıkarılır |
| `caFile` | `COMPANY_LLM_CA_FILE` | – | API isteklerinde sistem sertifikalarına **ek olarak** güvenilecek CA dosyası |
| – | `COMPANY_LLM_API_KEY` | – | API anahtarı. Verilirse `auth.json`'daki anahtarın yerine kullanılır. |

Bir modelin ayarını elle değiştirmek isterseniz, opencode.json'da aynı provider altına yazdığınız değerler otomatik
gelenlerin üstüne yazılır:

```json
{ "provider": { "sirket": { "models": { "gpt-4o": { "limit": { "context": 128000, "output": 16384 }, "attachment": true } } } } }
```

### Chat modeli nasıl tespit ediliyor?

Her model için sırayla şunlara bakılır:

1. **Gateway metadata veriyorsa** onu kullanır: `capabilities`, `supported_endpoints` ve `mode`/`type` alanları.
   LiteLLM kullanılıyorsa `/model/info` adresinden `mode: "chat"` bilgisi ile context ve output limitleri de okunur.
2. **Metadata yoksa** model id'sine bakılır. `embed`, `whisper`, `tts`, `dall-e`, `image`, `rerank`, `moderation`
   vb. içerenler elenir.
3. Bunların üstüne `include` ve `exclude` uygulanır.

---

## Sertifika (CA)

`.sirket.com` adresleri şirketin kendi CA'sıyla imzalı olduğu için Node, Bun (opencode) ve npm bu CA'yı tanımalıdır.
init 3. adımda CA dosyası verilirse üç yere yazar:

| Ayar | Kim kullanır | Davranış |
|---|---|---|
| `NODE_EXTRA_CA_CERTS` (kalıcı ortam değişkeni) | Node ve Bun: npx, opencode | Sistem sertifikalarına **ek** olarak güvenilir |
| `~/.npmrc` → `cafile` | npm ve opencode'un plugin kurulumu | npm'in güvendiği sertifika listesinin **yerine geçer**: npm sadece bu CA ile imzalı sunuculara bağlanır. Nexus şirket CA'sı ile imzalıysa sorun olmaz. |
| opencode.json → `caFile` | Bu plugin'in API istekleri | Ek olarak güvenilir. Ortam değişkeni yüklenmemiş olsa da çalışır (ör. GUI'den başlatma). |

Sertifika **PEM** formatında olmalıdır (`-----BEGIN CERTIFICATE-----`). Elinizde `.cer`/`.crt` (DER) varsa çevirin:

```bash
openssl x509 -inform der -in sirket-ca.cer -out sirket-ca.pem
```

---

## Dış istekler

opencode varsayılan olarak bazı dış adreslere istek atar. init bunlardan ikisini kapatır. Ayar adları opencode 1.19.6
kaynağından doğrulandı:

| Ayar | Ne kapatır |
|---|---|
| `"autoupdate": false` (opencode.json) | Açılıştaki sürüm kontrolü |
| `OPENCODE_DISABLE_MODELS_FETCH=1` | `models.dev` model kataloğunun indirilmesi (açılışta ve saatte bir) |

Bu ayarlarla, `models.opencode.ai` dahil hiçbir dış adrese erişim olmadan opencode'un açıldığı ve `sirket/...`
modelleriyle mesajlaşılabildiği test edildi.

İhtiyaca göre aşağıdakiler de kapatılabilir. init bunları **ayarlamaz**:

| Ayar | Ne kapatır |
|---|---|
| `"share": "disabled"` (opencode.json) | Oturumları paylaşma |
| `OPENCODE_DISABLE_LSP_DOWNLOAD=1` | Dil sunucularının (LSP) GitHub'dan indirilmesi |

opencode npm paketlerini (bu plugin dahil) `~/.npmrc`'deki registry'den kurar. Bu yüzden Nexus adresinin
`~/.npmrc`'de olması yeterlidir.

---

## Nexus'a yayınlama (geliştiriciler için)

### 1. Nexus tarafı

Önerilen yapı üç repodan oluşur:

- **npm-hosted:** Şirket paketleri buraya publish edilir. `publishConfig.registry` buraya bakar.
- **npm-proxy:** `https://registry.npmjs.org`'u proxy'ler.
- **npm-group:** hosted ve proxy repolarını birleştirir. Kullanıcıların `~/.npmrc`'deki `registry` adresi bu olmalıdır.

opencode açılışta `~/.config/opencode` için `@opencode-ai/plugin` paketini de kurmaya çalışır. group reposu npmjs'i
proxy'lemiyorsa log'da `background dependency install failed` uyarısı çıkar. Bu uyarı zararsızdır, plugin yine çalışır.

### 2. package.json

`package.json` içindeki `publishConfig.registry` alanını hosted reponun adresiyle doldurun:

```json
"publishConfig": { "registry": "https://NEXUS_ADRESI/repository/npm-hosted/" }
```

README'deki `NEXUS_ADRESI` yer tutucularını da gerçek adresle değiştirin.

### 3. Yayınlama

```bash
npm install
npm login --registry https://NEXUS_ADRESI/repository/npm-hosted/   # veya ~/.npmrc'ye _auth / _authToken
npm version patch                                                  # 1.0.0 → 1.0.1
npm publish                                                        # prepublishOnly: build + test
```

Paket yalnızca derlenmiş `dist/` klasörünü ve README'yi içerir; çalışma zamanı bağımlılığı yoktur. Kontrol için
`npm pack --dry-run` çalıştırabilirsiniz.

### 4. Kullanıcılara yeni sürümü dağıtma

opencode plugin'i ilk açılışta `~/.cache/opencode/packages/@sirket/opencode-models@latest/` altına kurar ve
sonraki açılışlarda **yeniden indirmez**. Yeni sürüm için iki seçenek var:

- Kullanıcı bu klasörü silerse opencode bir sonraki açılışta paketi yeniden kurar.
- opencode.json'da sürüm sabitlenirse (`"@sirket/opencode-models@1.0.1"`) sürüm değiştikçe yeni sürüm kurulur.

### Geliştirme

```bash
npm install
npm run build      # src/ → dist/
npm test           # build + birim testleri
```

Proje yapısı:

| Dosya | İçerik |
|---|---|
| `src/index.ts` | opencode plugin'i (`export default { id, server }`) |
| `src/core.ts` | Ortak kod: ayarlar, CA destekli HTTP, model filtresi |
| `src/setup.ts` | init'in dosya düzenleme yardımcıları |
| `src/cli.ts` | `init` ve `check` komutları |

`src/index.ts` **yalnızca default export** içermelidir. opencode named export'ları eski tip plugin fonksiyonu sanıp
çağırır.

---

## Sorun giderme

Plugin'in ne yaptığını görmek için:

```bash
opencode models sirket --print-logs
```

Log'larda `chat modeli yüklendi` veya `model listesi alınamadı (...)` satırlarını arayın. Log dosyaları
`~/.local/share/opencode/log/` altındadır.

| Belirti | Sebep / Çözüm |
|---|---|
| `Provider not found: sirket` / modeller listede yok | Plugin kurulamamış olabilir. Hata mesajını görmek için `opencode plugin @sirket/opencode-models -g` çalıştırın. Çoğu zaman sebep `~/.npmrc`'de Nexus `registry` adresinin olmaması ya da sertifika sorunudur. `404 ... registry.npmjs.org` hatası, Nexus yerine npmjs'e gidildiği anlamına gelir. |
| Ekranda "API anahtarı bulunamadı" uyarısı | `npx @sirket/opencode-models init` veya `opencode auth login` → **Şirket LLM** |
| `HTTP 401/403` | Anahtar geçersiz veya süresi dolmuş. init ile yeni anahtarı girin. |
| `unable to verify the first certificate`, `self-signed certificate`, `UNABLE_TO_GET_ISSUER_CERT` | CA tanınmıyor. init'i `--ca` ile çalıştırın, sonra **yeni terminal** açın. Dosyanın PEM olduğundan emin olun. |
| "önbellek kullanılıyor" uyarısı | Gateway'e ulaşılamadı; son başarılı liste kullanılıyor. Ağ/VPN bağlantısını ve `npx @sirket/opencode-models check` çıktısını kontrol edin. |
| Bir model listede yok / fazladan model var | Gateway metadata vermiyorsa filtre model adına göre çalışır. `include`/`exclude` ile düzeltin. |
| Plugin güncellenmiyor | `~/.cache/opencode/packages/@sirket/` klasörünü silin veya sürümü opencode.json'da sabitleyin. |
| `opencode.json saf JSON olarak okunamadı` | Dosyada yorum satırı var; init bozmamak için dokunmadı. `"plugin": ["@sirket/opencode-models"]` ve `"autoupdate": false` satırlarını elle ekleyin. |
| Ortam değişkenleri geçerli değil | Yeni terminal açın. Windows'ta `setx` sadece yeni açılan pencereleri etkiler. |

Dosya yolları Windows'ta da aynıdır, `~` yerine `%USERPROFILE%` gelir. Örneğin
`%USERPROFILE%\.config\opencode\opencode.json` ve `%USERPROFILE%\.local\share\opencode\auth.json`.
