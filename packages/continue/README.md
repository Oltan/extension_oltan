# @sirket/continue-models

Continue (VS Code, JetBrains ve `cn` CLI) için şirket LLM gateway'i. `~/.continue/config.yaml`'daki `models` listesine şirket modellerini ekler.

Tüm paketlerin ortak kurulum, ayar, sertifika, Nexus ve sorun giderme bilgileri için [ana README](../../README.md)'ye bakın.

## Kurulum

```bash
npx --registry https://NEXUS_ADRESI/repository/npm-group/ @sirket/continue-models init
```

Sonra yeni bir terminal açın. Bağlantıyı ve modelleri kontrol etmek için:

```bash
npx @sirket/continue-models check
```

## init ne yazar?

- `~/.continue/.env` (izin 600): `SIRKET_API_KEY`; config'te `${{ secrets.SIRKET_API_KEY }}` olarak kullanılır, anahtar config'e açık yazılmaz
- `config.yaml`: her chat modeli için `provider: openai`, `apiBase`, `roles: [chat, edit, apply]`, limitler, CA verilirse `requestOptions.caBundlePath`. Kullanıcının kendi modelleri ve yorumları korunur; yalnızca bu paketin eklediği modeller (aynı `apiBase`) yenilenir
- Shell profili: terminal açılışında arka planda `sync` (en çok 6 saatte bir); Continue config değişikliğini kendiliğinden yükler

Anahtar ve ayarlar ayrıca ortak dosyaya (`~/.config/sirket-ai/config.json`, izin 600) yazılır. `init`'i tekrar
çalıştırmak güvenlidir: dosyalar yeniden oluşturulmaz, yalnızca ilgili alanlar güncellenir.

## Notlar

`CONTINUE_GLOBAL_DIR` ortam değişkenine uyulur.

Test: Continue CLI (`cn`) 1.5.47, `cn -p "selam" --config ~/.continue/config.yaml`.
