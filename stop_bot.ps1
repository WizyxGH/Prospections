# Arrête toutes les instances du bot Telegram lancées depuis ce dossier.
$bots = Get-CimInstance Win32_Process -Filter "Name like 'python%'" |
    Where-Object { $_.CommandLine -like "*telegram_bot.py*" }

foreach ($bot in $bots) {
    Stop-Process -Id $bot.ProcessId -Force -ErrorAction SilentlyContinue
    Write-Output "Instance arrêtée (PID $($bot.ProcessId))"
}
