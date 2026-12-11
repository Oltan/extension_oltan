# @sirket/claude-code-models

Claude Code için şirket LLM gateway'i. Claude Code'u şirket gateway'ine bağlar. **Gateway'in Anthropic Messages API'sini (`/v1/messages`) sunması gerekir**; Claude Code chat/completions konuşmaz. `init` bunu test eder.

Tüm paketlerin ortak kurulum, ayar, sertifika, Nexus ve sorun giderme bilgileri için [ana README](../../README.md)'ye bakın.

## Kurulum

```bash
npx --registry https://NEXUS_ADRESI/repository/npm-group/ @sirket/claude-code-models init
```

Sonra yeni bir terminal açın. Bağlantıyı ve modelleri kontrol etmek için:

```bash
npx @sirket/claude-code-models check
```

## init ne yazar?

- `~/.claude/settings.json` (izin 600, diğer ayarlar korunur): `env.ANTHROPIC_BASE_URL` (gateway kökü, `/v1` olmadan), `env.ANTHROPIC_AUTH_TOKEN`, `env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`
- `modelPicker`: gateway'deki chat modelleri (`replaceBuiltInOptions: true`, Anthropic'in kendi listesi gizlenir); `model`: öntanımlı model
- `env.ANTHROPIC_DEFAULT_SONNET_MODEL` / `_OPUS_MODEL` / `_HAIKU_MODEL`: adında sonnet/opus/haiku geçen model, yoksa öntanımlı model (arka plan işleri haiku takma adını kullanır)
- `hooks.SessionStart`: her Claude Code açılışında `sync` çalışır ve model listesi güncellenir (Claude Code ayar değişikliğini canlı okur)

Anahtar ve ayarlar ayrıca ortak dosyaya (`~/.config/sirket-ai/config.json`, izin 600) yazılır. `init`'i tekrar
çalıştırmak güvenlidir: dosyalar yeniden oluşturulmaz, yalnızca ilgili alanlar güncellenir.

## Notlar

Claude Code, Anthropic dışı model adlarının context boyutunu bilmez ve bunun için bilgi amaçlı bir uyarı yazar. Gerekirse `CLAUDE_CODE_MAX_CONTEXT_TOKENS` ayarlayın.

Test: Claude Code 2.1.341, `claude -p "selam" --model <model>`; hook açılışta listeyi çekti, istek `/v1/messages`'a gitti.
