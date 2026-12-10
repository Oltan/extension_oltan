# Şirket opencode kurulumu (Windows / PowerShell)
#  - opencode yoksa npm ile kurar
#  - company-models plugin'ini %USERPROFILE%\.config\opencode\plugin\ altına kopyalar
#  - şirket API anahtarını sorar, doğrular ve opencode'un auth.json dosyasına kaydeder
#
# Kullanım:  powershell -ExecutionPolicy Bypass -File .\install.ps1
$ErrorActionPreference = "Stop"

$ProviderId = if ($env:COMPANY_LLM_PROVIDER_ID) { $env:COMPANY_LLM_PROVIDER_ID } else { "sirket" }
$BaseUrl    = if ($env:COMPANY_LLM_BASE_URL)    { $env:COMPANY_LLM_BASE_URL }    else { "https://llm.sirket.com/v1" }
$BaseUrl    = $BaseUrl.TrimEnd("/")

$ConfigDir = if ($env:XDG_CONFIG_HOME) { Join-Path $env:XDG_CONFIG_HOME "opencode" } else { Join-Path $HOME ".config\opencode" }
$DataDir   = if ($env:XDG_DATA_HOME)   { Join-Path $env:XDG_DATA_HOME "opencode" }   else { Join-Path $HOME ".local\share\opencode" }
$AuthFile  = Join-Path $DataDir "auth.json"

# 1) opencode
if (-not (Get-Command opencode -ErrorAction SilentlyContinue)) {
    Write-Host "==> opencode bulunamadı, npm ile kuruluyor..."
    npm install -g opencode-ai
}

# 2) plugin
$PluginDir = Join-Path $ConfigDir "plugin"
New-Item -ItemType Directory -Force -Path $PluginDir | Out-Null
Copy-Item (Join-Path $PSScriptRoot "plugin\company-models.ts") (Join-Path $PluginDir "company-models.ts") -Force
Write-Host "==> Plugin kuruldu: $PluginDir\company-models.ts"

# 3) API anahtarı
$ApiKey = $env:COMPANY_LLM_API_KEY
while (-not $ApiKey) {
    $secure = Read-Host "Şirket API anahtarınız" -AsSecureString
    $ApiKey = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
}

Write-Host "==> Anahtar doğrulanıyor ($BaseUrl/models)..."
try {
    Invoke-RestMethod -Uri "$BaseUrl/models" -Headers @{ Authorization = "Bearer $ApiKey" } -TimeoutSec 15 | Out-Null
    Write-Host "==> Anahtar geçerli."
} catch {
    $code = $_.Exception.Response.StatusCode.value__
    if ($code -eq 401 -or $code -eq 403) { throw "Anahtar reddedildi (HTTP $code)." }
    Write-Warning "$BaseUrl adresine ulaşılamadı. Anahtar yine de kaydediliyor."
}

# 4) auth.json'a yaz (diğer provider kayıtları korunur)
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
$auth = @{}
if (Test-Path $AuthFile) {
    $obj = Get-Content $AuthFile -Raw | ConvertFrom-Json
    foreach ($p in $obj.PSObject.Properties) { $auth[$p.Name] = $p.Value }
}
$auth[$ProviderId] = @{ type = "api"; key = $ApiKey }
# BOM'suz UTF-8 yaz (Windows PowerShell 5'in UTF8'i BOM ekler, JSON okumayı bozar)
[IO.File]::WriteAllText($AuthFile, ($auth | ConvertTo-Json -Depth 10), (New-Object Text.UTF8Encoding $false))

Write-Host "==> Kurulum tamam. 'opencode' açıldığında şirket modelleri otomatik yüklenecek."
Write-Host "==> Modelleri görmek için: opencode models $ProviderId"
