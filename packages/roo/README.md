# @sirket/roo-models

Roo Code (VS Code eklentisi) için şirket LLM gateway'i. Roo Code, VS Code ayarındaki `roo-cline.autoImportSettingsPath` dosyasını her eklenti açılışında içe aktarır. Roo, OpenAI uyumlu sağlayıcıda model listesini gateway'in `/models` adresinden kendisi çeker.

Tüm paketlerin ortak kurulum, ayar, sertifika, Nexus ve sorun giderme bilgileri için [ana README](../../README.md)'ye bakın.

## Kurulum

```bash
npx --registry https://NEXUS_ADRESI/repository/npm-group/ @sirket/roo-models init
```

Sonra yeni bir terminal açın. Bağlantıyı ve modelleri kontrol etmek için:

```bash
npx @sirket/roo-models check
```

## init ne yazar?

- `~/.config/sirket-ai/roo-code-settings.json` (izin 600): "Şirket LLM" profili (`apiProvider: openai`, adres, anahtar, öntanımlı model ve limitleri)
- VS Code kullanıcı ayarları (`Code`, `Code - Insiders`, `VSCodium`, `Cursor`, `Windsurf`; hangisi kuruluysa): `roo-cline.autoImportSettingsPath` (yorumlar korunur)
- Shell profili: terminal açılışında arka planda `sync` (öntanımlı modelin limitlerini günceller)

Anahtar ve ayarlar ayrıca ortak dosyaya (`~/.config/sirket-ai/config.json`, izin 600) yazılır. `init`'i tekrar
çalıştırmak güvenlidir: dosyalar yeniden oluşturulmaz, yalnızca ilgili alanlar güncellenir.

## Notlar

Profil her VS Code açılışında yeniden içe aktarılır ve seçili profil yapılır; Roo'da bu profilde yaptığınız değişiklikler bir sonraki açılışta dosyadakiyle değişir. İstemiyorsanız VS Code ayarlarından `roo-cline.autoImportSettingsPath` satırını silin.

Test: Üretilen dosya Roo'nun kendi şemasıyla (`@roo-code/types`) doğrulandı. VS Code eklentisi ayrıca denenmedi.
