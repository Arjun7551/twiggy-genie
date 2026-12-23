$ErrorActionPreference = "Stop"

Write-Host "Enter two distinct existing Supabase test accounts. No account will be created."
$emailA = Read-Host "User A email"
$secureA = Read-Host "User A password" -AsSecureString
$emailB = Read-Host "User B email"
$secureB = Read-Host "User B password" -AsSecureString
$previewId = Read-Host "Optional existing User A preview UUID (press Enter to mark this test NOT TESTED)"
$orderId = Read-Host "Optional existing User A order UUID (press Enter to mark order checks NOT TESTED)"
$passwordA = [System.Net.NetworkCredential]::new("", $secureA).Password
$passwordB = [System.Net.NetworkCredential]::new("", $secureB).Password

try {
  $payload = @{ userA = @{ email = $emailA; password = $passwordA }; userB = @{ email = $emailB; password = $passwordB }; previewId = $previewId; orderId = $orderId } | ConvertTo-Json -Compress -Depth 4
  $payload | node scripts/mcp-cross-user-audit.mjs
  if ($LASTEXITCODE -ne 0) { throw "Cross-user MCP audit failed." }
} finally {
  $passwordA = $null
  $passwordB = $null
  $payload = $null
  $secureA.Dispose()
  $secureB.Dispose()
}
