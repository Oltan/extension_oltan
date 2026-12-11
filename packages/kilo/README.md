# @sirket/kilo-models

Kilo CLI ve Kilo Code (VS Code) için şirket LLM gateway'i. Kilo, opencode'un fork'udur ve aynı plugin API'sini kullanır. Kilo Code VS Code eklentisinin yeni sürümleri arka planda Kilo CLI'yi çalıştırır; bu yüzden aynı plugin ikisinde de çalışır.

Tüm paketlerin ortak kurulum, ayar, sertifika, Nexus ve sorun giderme bilgileri için [ana README](../../README.md)'ye bakın.

## Kurulum

```bash
npx --registry https://NEXUS_ADRESI/repository/npm-group/ @sirket/kilo-models init
```

Sonra yeni bir terminal açın. Bağlantıyı ve modelleri kontrol etmek için:

```bash
npx @sirket/kilo-models check
```

## init ne yazar?

- `~/.local/share/kilo/auth.json`: `"sirket"` anahtarı (izin 600)
- `~/.config/kilo/kilo.json` (ya da mevcut `kilo.jsonc`/`opencode.json`): `"plugin"` listesine paket, `"autoupdate": false`
- Kalıcı ortam: `KILO_DISABLE_MODELS_FETCH=1` (Kilo'da `OPENCODE_` öneki `KILO_` olmuştur), CA verilirse `NODE_EXTRA_CA_CERTS`
- `~/.npmrc`: Nexus `registry` ve `cafile`

Anahtar ve ayarlar ayrıca ortak dosyaya (`~/.config/sirket-ai/config.json`, izin 600) yazılır. `init`'i tekrar
çalıştırmak güvenlidir: dosyalar yeniden oluşturulmaz, yalnızca ilgili alanlar güncellenir.

## Notlar

Kilo Code (VS Code) için CA: VS Code ayarı `kilo-code.new.extraCaCerts` alanına CA dosyasının yolunu yazın.

Test: Kilo CLI 7.8.40, `kilo models sirket` ve `kilo run -m sirket/<model>`. VS Code eklentisi ayrıca denenmedi.
