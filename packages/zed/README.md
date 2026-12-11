# @sirket/zed-models

Zed için şirket LLM gateway'i. Zed `settings.json`'da `language_models.openai_compatible.sirket` altına gateway adresini ve model listesini yazar.

Tüm paketlerin ortak kurulum, ayar, sertifika, Nexus ve sorun giderme bilgileri için [ana README](../../README.md)'ye bakın.

## Kurulum

```bash
npx --registry https://NEXUS_ADRESI/repository/npm-group/ @sirket/zed-models init
```

Sonra yeni bir terminal açın. Bağlantıyı ve modelleri kontrol etmek için:

```bash
npx @sirket/zed-models check
```

## init ne yazar?

- Zed `settings.json` (Linux/macOS `~/.config/zed`, Windows `%APPDATA%\Zed`; yorumlar korunur): `api_url`, `available_models` (limitler, araç/görsel desteği)
- `~/.config/sirket-ai/sirket.key` (izin 600): anahtar. Shell profili `SIRKET_API_KEY`'i bu dosyadan okur (profilde anahtar açık durmaz); Zed açılışta login shell ortamını yükler. Windows'ta `setx`
- Shell profili: terminal açılışında arka planda `sync` (en çok 6 saatte bir); Zed ayar değişikliğini kendiliğinden yükler

Anahtar ve ayarlar ayrıca ortak dosyaya (`~/.config/sirket-ai/config.json`, izin 600) yazılır. `init`'i tekrar
çalıştırmak güvenlidir: dosyalar yeniden oluşturulmaz, yalnızca ilgili alanlar güncellenir.

## Notlar

Alternatif olarak anahtarı Zed'in Agent paneli ayarlarından "sirket" sağlayıcısına girebilirsiniz (Zed sistem anahtarlığına kaydeder). Zed Rust ile yazılmıştır; şirket CA'sını işletim sisteminin sertifika deposuna ekleyin.

Test: Üretilen ayarlar Zed kaynak kodundaki tanımlara göre kuruldu; Zed (masaüstü uygulaması) ayrıca çalıştırılıp denenmedi.
