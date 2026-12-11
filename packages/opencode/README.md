# @sirket/opencode-models

opencode 1.x için şirket LLM gateway'i. opencode'a şirket LLM gateway'ini plugin olarak ekler. Plugin her açılışta gateway'den chat modellerini çeker ve `sirket/<model>` olarak model seçiciye koyar.

Tüm paketlerin ortak kurulum, ayar, sertifika, Nexus ve sorun giderme bilgileri için [ana README](../../README.md)'ye bakın.

## Kurulum

```bash
npx --registry https://NEXUS_ADRESI/repository/npm-group/ @sirket/opencode-models init
```

Sonra yeni bir terminal açın. Bağlantıyı ve modelleri kontrol etmek için:

```bash
npx @sirket/opencode-models check
```

## init ne yazar?

- `~/.local/share/opencode/auth.json`: `"sirket"` anahtarı (izin 600, diğer kayıtlar korunur)
- `~/.config/opencode/opencode.json` (ya da `.jsonc`): `"plugin"` listesine paket, `"autoupdate": false` (yorumlar korunur)
- Kalıcı ortam: `OPENCODE_DISABLE_MODELS_FETCH=1` (models.dev'e istek atılmaz), CA verilirse `NODE_EXTRA_CA_CERTS`
- `~/.npmrc`: Nexus `registry` ve `cafile` (opencode plugin'i npm'den bu ayarlarla kurar)

Anahtar ve ayarlar ayrıca ortak dosyaya (`~/.config/sirket-ai/config.json`, izin 600) yazılır. `init`'i tekrar
çalıştırmak güvenlidir: dosyalar yeniden oluşturulmaz, yalnızca ilgili alanlar güncellenir.

## Notlar

```jsonc
"plugin": [["@sirket/opencode-models", { "baseURL": "https://llm.sirket.com/v1", "exclude": "mini" }]]
```

Anahtar yoksa opencode açılışında uyarı (toast) çıkar. Anahtar `opencode auth login` → "Şirket LLM" ile de girilebilir.

Test: opencode 1.19.6, internet erişimi olmayan ortamda (models.dev kapalı) `opencode models sirket` ve `opencode run -m sirket/<model>`.
