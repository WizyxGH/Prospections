# Lance le bot Telegram en arrière-plan (sans fenêtre), logs dans bot.log / bot.err.log.
# Le token est lu dans .env (TELEGRAM_BOT_TOKEN=...).
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Test-Path ".env")) {
    throw "Fichier .env manquant : crée-le avec la ligne TELEGRAM_BOT_TOKEN=ton_token"
}

# Une seule instance à la fois (sinon Telegram renvoie une erreur 409)
& "$PSScriptRoot\stop_bot.ps1"

$env:PYTHONUNBUFFERED = "1"
$env:PYTHONIOENCODING = "utf-8"
$process = Start-Process -FilePath "$PSScriptRoot\.venv\Scripts\python.exe" `
    -ArgumentList "telegram_bot.py" `
    -WorkingDirectory $PSScriptRoot `
    -WindowStyle Hidden `
    -RedirectStandardOutput "$PSScriptRoot\bot.log" `
    -RedirectStandardError "$PSScriptRoot\bot.err.log" `
    -PassThru

Write-Output "Bot démarré (PID $($process.Id)). Logs : bot.log, bot.err.log"
