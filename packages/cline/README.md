# @sirket/cline-models

Cline (VS Code eklentisi ve CLI) için şirket LLM gateway'i. Cline 4.x, ayarlarını `~/.cline/data/settings` altında tutar; VS Code eklentisi ve `cline` CLI aynı dosyaları kullanır.

Tüm paketlerin ortak kurulum, ayar, sertifika, Nexus ve sorun giderme bilgileri için [ana README](../../README.md)'ye bakın.

## Kurulum

```bash
npx --registry https://NEXUS_ADRESI/repository/npm-group/ @sirket/cline-models init
```

Sonra yeni bir terminal açın. Bağlantıyı ve modelleri kontrol etmek için:

```bash
npx @sirket/cline-models check
```

## init ne yazar?

- `providers.json` (izin 600): `sirket` sağlayıcısı (anahtar, adres, seçili model), `lastUsedProvider: "sirket"`
- `models.json`: sağlayıcı bilgisi (`openai-chat` protokolü, `openai-compatible` istemci) ve model listesi (context/çıktı limitleri, araç/görsel desteği)
- Shell profili: terminal açılışında arka planda `sync` (en çok 6 saatte bir)

Anahtar ve ayarlar ayrıca ortak dosyaya (`~/.config/sirket-ai/config.json`, izin 600) yazılır. `init`'i tekrar
çalıştırmak güvenlidir: dosyalar yeniden oluşturulmaz, yalnızca ilgili alanlar güncellenir.

## Notlar

`CLINE_DIR`, `CLINE_DATA_DIR` ve `CLINE_PROVIDER_SETTINGS_PATH` ortam değişkenlerine uyulur.

Test: `cline` CLI 3.0.76; seçili sağlayıcı ve model ile istekler gateway'e gitti. VS Code eklentisi ayrıca denenmedi.
