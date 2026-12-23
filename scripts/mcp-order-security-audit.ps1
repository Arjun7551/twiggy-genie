$ErrorActionPreference = "Stop"

Write-Host "Use two distinct existing test accounts. The audit creates one test order and cancels it."
$emailA = Read-Host "User A email (User A cart must be empty)"
$secureA = Read-Host "User A password" -AsSecureString
$emailB = Read-Host "User B email"
$secureB = Read-Host "User B password" -AsSecureString
$passwordA = [System.Net.NetworkCredential]::new("", $secureA).Password
$passwordB = [System.Net.NetworkCredential]::new("", $secureB).Password

try {
  $payload = @{
    userA = @{ email = $emailA; password = $passwordA }
    userB = @{ email = $emailB; password = $passwordB }
  } | ConvertTo-Json -Compress -Depth 4
  $payload | node scripts/mcp-order-security-audit.mjs
  if ($LASTEXITCODE -ne 0) { throw "MCP order security audit failed." }
} finally {
  $passwordA = $null
  $passwordB = $null
  $payload = $null
  $secureA.Dispose()
  $secureB.Dispose()
}
