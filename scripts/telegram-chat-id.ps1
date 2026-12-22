$ErrorActionPreference = 'Stop'
$token = Read-Host 'Bot token' -AsSecureString
try {
    $value = [System.Net.NetworkCredential]::new('', $token).Password.Trim()
    if ($value -notmatch '^[0-9]+:[A-Za-z0-9_-]+$') { throw 'Invalid token' }
    $nonce = [guid]::NewGuid().ToString('N').Substring(0, 10)
    Read-Host "Send /start $nonce to your bot in a private chat, then press Enter" | Out-Null
    $result = Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$value/getUpdates" -TimeoutSec 15
    $chat = $result.result.message | Where-Object {
        $_.chat.type -eq 'private' -and $_.text -ceq "/start $nonce"
    } | Select-Object -First 1
    if ($chat) {
        Write-Output "TELEGRAM_CHAT_ID = $($chat.chat.id)"
    } else {
        Write-Warning 'No matching private message. Run again and send the new code to the correct bot.'
    }
} catch {
    Write-Warning 'Could not read updates. Check your token and connection. Use a dedicated bot without a webhook.'
} finally {
    $value = $null
    $token.Dispose()
}
