# @sirket/openchamber-models

OpenChamber ve opencode 2.x için şirket LLM gateway'i. OpenChamber, opencode 2.x sunucusunu kullanır; bu paket opencode 2.x plugin'idir. Açılışta gateway'den chat modellerini çeker; OpenChamber'da ya da `opencode2 auth login sirket` ile anahtar girilince/değişince listeyi yeniden yükler.

Tüm paketlerin ortak kurulum, ayar, sertifika, Nexus ve sorun giderme bilgileri için [ana README](../../README.md)'ye bakın.

## Kurulum

```bash
npx --registry https://NEXUS_ADRESI/repository/npm-group/ @sirket/openchamber-models init
```

Sonra yeni bir terminal açın. Bağlantıyı ve modelleri kontrol etmek için:

```bash
npx @sirket/openchamber-models check
```

## init ne yazar?

- `~/.config/opencode/opencode.json`: `"plugins"` listesine paket (2.x'in anahtarı `plugins`'dir; 1.x'in `plugin` anahtarıyla aynı dosyada sorunsuz birlikte durur), `"autoupdate": false`
- Kalıcı ortam: `OPENCODE_DISABLE_MODELS_FETCH=1`, CA verilirse `NODE_EXTRA_CA_CERTS`
- `~/.npmrc`: Nexus `registry` ve `cafile`
- Anahtar ortak dosyada (`~/.config/sirket-ai/config.json`) tutulur; OpenChamber'da sağlayıcıya ayrıca anahtar girilirse o kullanılır

Anahtar ve ayarlar ayrıca ortak dosyaya (`~/.config/sirket-ai/config.json`, izin 600) yazılır. `init`'i tekrar
çalıştırmak güvenlidir: dosyalar yeniden oluşturulmaz, yalnızca ilgili alanlar güncellenir.

## Notlar

```jsonc
"plugins": [{ "package": "@sirket/openchamber-models", "options": { "baseURL": "https://llm.sirket.com/v1" } }]
```

Sağlayıcı, opencode 2.x'e gömülü `@opencode/ai/providers/openai-compatible` ile tanımlanır; npm'den ek paket indirilmez.

Test: opencode 2.5.1 (`@opencode/cli`, OpenChamber 2.9.1'in gerektirdiği sürüm), `opencode2 models` ve `opencode2 run -m sirket/<model>`. OpenChamber arayüzü ayrıca açılıp denenmedi (Node 24 gerektirir); aynı sunucu ve aynı ayar dosyası kullanılır.
