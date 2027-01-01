param(
  [string]$BackupDir = "D:\Backups\SmartAttendance",
  [int]$RetentionDays = 14,
  [string]$DatabaseUrl = $env:DATABASE_URL
)

if (-not $DatabaseUrl) {
  $DatabaseUrl = "postgresql://postgres:postgres@localhost:5432/smart_attendance"
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$outFile = Join-Path $BackupDir "smart_attendance_$timestamp.sql"

pg_dump $DatabaseUrl -f $outFile
if ($LASTEXITCODE -ne 0) {
  throw "pg_dump failed with exit code $LASTEXITCODE"
}

Get-ChildItem -Path $BackupDir -Filter "*.sql" |
  Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$RetentionDays) } |
  Remove-Item -Force

Write-Host "Backup created: $outFile"
