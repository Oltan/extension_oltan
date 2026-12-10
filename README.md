# opencode şirket model eklentisi

opencode için bir plugin. Şunları yapar:

- `opencode auth login` listesine **"Şirket LLM"** provider'ını ekler ve şirket API anahtarını sorar.
- opencode **her açıldığında** şirket gateway'inin `GET /v1/models` adresinden güncel modelleri çeker.
- Sadece **chat/completions** destekleyen modelleri seçer (embedding, whisper/tts, görsel, rerank, moderation vb. elenir).
- Bu modelleri `@ai-sdk/openai-compatible` provider'ı olarak opencode config'ine ekler. Modeller `sirket/<model-id>` adıyla görünür.
- Gateway'e ulaşılamazsa son başarılı listeyi önbellekten kullanır ve TUI'de uyarı gösterir.

## Kurulum

Kurulumdan önce `plugin/company-models.ts` dosyasının başındaki `DEFAULTS` içinde
`baseURL` değerini şirketin gateway adresiyle değiştirin. Aynı adresi `install.sh` ve `install.ps1` içinde de güncelleyin.

**Linux / macOS**

```bash
./install.sh
```

**Windows (PowerShell)**

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Kurulum script'i sırasıyla şunları yapar:

1. opencode kurulu değilse kurar.
2. Plugin'i `~/.config/opencode/plugin/` altına kopyalar.
3. API anahtarını sorar, `/models` adresinde doğrular.
4. Anahtarı opencode'un `~/.local/share/opencode/auth.json` dosyasına yazar.

Anahtarı sonradan değiştirmek için `opencode auth login` komutunu çalıştırıp "Şirket LLM" seçin.

## Ayarlar (ortam değişkenleri)

| Değişken | Açıklama | Varsayılan |
|---|---|---|
| `COMPANY_LLM_BASE_URL` | OpenAI uyumlu API adresi | `https://llm.sirket.com/v1` |
| `COMPANY_LLM_API_KEY` | API anahtarı (auth.json'dan önce gelir) | – |
| `COMPANY_LLM_PROVIDER_ID` | opencode provider id'si | `sirket` |
| `COMPANY_LLM_NAME` | Görünen ad | `Şirket LLM` |
| `COMPANY_LLM_INCLUDE` | Sadece bu regex'e uyan modeller | – |
| `COMPANY_LLM_EXCLUDE` | Bu regex'e uyan modelleri çıkar | – |

## Chat modeli nasıl tespit ediliyor?

Her model için sırasıyla şunlara bakılır:

1. Gateway metadata veriyorsa onu kullanır: `capabilities`, `supported_endpoints`, `mode`/`type`.
   LiteLLM kullanılıyorsa `/model/info` adresinden `mode: "chat"` bilgisi ile limitler de otomatik okunur.
2. Metadata yoksa model id'sine bakılır. `embed`, `whisper`, `tts`, `dall-e`, `image`, `rerank`, `moderation` vb. içerenler elenir.
3. Bunların üstüne `COMPANY_LLM_INCLUDE` ve `COMPANY_LLM_EXCLUDE` uygulanır.

## Elle ayar ezme

`opencode.json` içinde aynı provider altında yazdığınız model ayarları, otomatik gelen ayarların üstüne yazılır:

```json
{
  "provider": {
    "sirket": {
      "models": {
        "gpt-4o": { "limit": { "context": 128000, "output": 16384 }, "attachment": true }
      }
    }
  }
}
```

Önbellek dosyası: `~/.cache/opencode/sirket-models.json`
