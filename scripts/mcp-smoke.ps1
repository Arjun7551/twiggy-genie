$ErrorActionPreference = "Stop"

$email = Read-Host "Disposable Supabase test-account email (cart must be empty)"
$securePassword = Read-Host "Supabase test-user password" -AsSecureString
$allowOrderTest = (Read-Host "To place and then cancel a real test order, type exactly PLACE AND CANCEL TEST ORDER; otherwise press Enter") -ceq "PLACE AND CANCEL TEST ORDER"
$credential = [System.Net.NetworkCredential]::new("", $securePassword)
$password = $credential.Password

try {
  $payload = @{ email = $email; password = $password; allowOrderTest = $allowOrderTest } | ConvertTo-Json -Compress
  $payload | node scripts/mcp-smoke.mjs
  if ($LASTEXITCODE -ne 0) { throw "MCP smoke test failed." }
} finally {
  $password = $null
  $payload = $null
  $securePassword.Dispose()
}
