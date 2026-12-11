# @sirket/codex-models

OpenAI Codex CLI için şirket LLM gateway'i. Codex CLI'yi şirket gateway'ine bağlar. **Gateway'in OpenAI Responses API'sini (`/v1/responses`) sunması gerekir**; Codex'in güncel sürümleri chat/completions desteğini kaldırmıştır (`wire_api = "chat"` artık kabul edilmez). `init` bunu test eder.

Tüm paketlerin ortak kurulum, ayar, sertifika, Nexus ve sorun giderme bilgileri için [ana README](../../README.md)'ye bakın.

## Kurulum

```bash
npx --registry https://NEXUS_ADRESI/repository/npm-group/ @sirket/codex-models init
```

Sonra yeni bir terminal açın. Bağlantıyı ve modelleri kontrol etmek için:

```bash
npx @sirket/codex-models check
```

## init ne yazar?

- `~/.codex/config.toml` (izin 600; yorumlar ve diğer tablolar korunur): `model_provider = "sirket"`, `[model_providers.sirket]` (`base_url`, `wire_api = "responses"`, `experimental_bearer_token`), `model_catalog_json`, `check_for_update_on_startup = false`
- `~/.codex/sirket-models.json`: Codex model kataloğu. Codex her model için 40'tan fazla alan ister; şablon olarak kurulu Codex'in kendi kataloğundaki genel model kullanılır (`codex debug models --bundled`), bu yüzden `sync` için `codex` komutu PATH'te olmalıdır
- Kalıcı ortam: CA verilirse `CODEX_CA_CERTIFICATE` (Codex Rust ile yazılmıştır, `NODE_EXTRA_CA_CERTS`'i okumaz) ve `NODE_EXTRA_CA_CERTS`
- Shell profili: `codex` komutu bir fonksiyonla sarılır; her açılışta (en çok 10 dakikada bir, en fazla 6 sn bekleterek) model listesi güncellenir

Anahtar ve ayarlar ayrıca ortak dosyaya (`~/.config/sirket-ai/config.json`, izin 600) yazılır. `init`'i tekrar
çalıştırmak güvenlidir: dosyalar yeniden oluşturulmaz, yalnızca ilgili alanlar güncellenir.

## Notlar

Codex'in hook'ları kullanıcı onayı (trust) gerektirdiği için açılış senkronu hook yerine shell fonksiyonuyla yapılır. Windows'ta bu sarmalayıcı kurulmaz; `npx @sirket/codex-models sync` çalıştırın.

Test: Codex 0.177.1, `codex exec "selam"`; sarmalayıcı listeyi güncelledi, istek `/v1/responses`'a gitti.
