param(
  [string]$RepoRoot = (Split-Path -Parent $PSScriptRoot),
  [int]$RetentionDays = 30,
  [string]$LocalMongoUri = "mongodb://127.0.0.1:27017",
  [string]$LocalDatabase = "dailyflow",
  [switch]$SkipNas,
  [switch]$SkipLocal
)

$ErrorActionPreference = "Stop"

function Write-Log {
  param([string]$Message, [string]$Level = "INFO")
  $line = "{0} [{1}] {2}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Level, $Message
  Write-Output $line
  $logDir = "D:\backups"
  if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
  Add-Content -Path (Join-Path $logDir "dailyflow-backup.log") -Value $line -Encoding UTF8
}

function Get-RenderMongoUri {
  $cliFile = Join-Path $env:USERPROFILE ".render\cli.yaml"
  if (-not (Test-Path $cliFile)) { return $null }
  $key = $null
  $inApi = $false
  foreach ($line in Get-Content $cliFile) {
    if ($line -match "^api:") { $inApi = $true; continue }
    if ($inApi -and $line -match "^\S") { $inApi = $false }
    if ($inApi -and $line -match "^\s+key:\s*(.+)$") {
      $key = $matches[1].Trim().Trim("'").Trim('"')
    }
  }
  if (-not $key) { return $null }
  try {
    $headers = @{ Authorization = "Bearer $key"; Accept = "application/json" }
    $response = Invoke-RestMethod -Uri "https://api.render.com/v1/services/srv-dcpkt84ipgvc73b4ugmg/env-vars?limit=100" -Headers $headers -TimeoutSec 30
    $items = if ($response -is [array]) { $response } else { $response.envVars + $response.items }
    foreach ($item in $items) {
      $k = if ($item.envVar) { $item.envVar.key } else { $item.key }
      $v = if ($item.envVar) { $item.envVar.value } else { $item.value }
      if ($k -eq "MONGODB_URI" -and $v) { return $v }
    }
  } catch {
    Write-Log "Could not read MongoDB URI from Render API." "WARN"
  }
  return $null
}

function Get-MongoUri {
  if ($env:DAILYFLOW_MONGODB_URI) { return $env:DAILYFLOW_MONGODB_URI }
  $uri = Get-RenderMongoUri
  if ($uri) { return $uri }
  $envFile = Join-Path $RepoRoot "backend\.env"
  if (Test-Path $envFile) {
    foreach ($line in Get-Content $envFile) {
      if ($line -match "^MONGODB_URI=(.+)$") { return $matches[1].Trim().Trim('"') }
    }
  }
  return $null
}

try {
  $uri = Get-MongoUri
  if (-not $uri) { throw "No MongoDB URI available." }

  $mongodump = "D:\MongoDB\Tools\100\bin\mongodump.exe"
  $mongorestore = "D:\MongoDB\Tools\100\bin\mongorestore.exe"
  $mongosh = "D:\MongoDB\Server\9.0\bin\mongosh.exe"
  if (-not (Test-Path $mongodump)) { throw "mongodump.exe not found at $mongodump" }
  if (-not $SkipLocal -and -not (Test-Path $mongorestore)) { throw "mongorestore.exe not found at $mongorestore" }

  $pcDir = "D:\backups"
  $nasDir = "V:\DailyFlow\Backups"
  if (-not (Test-Path $pcDir)) { New-Item -ItemType Directory -Path $pcDir -Force | Out-Null }

  $stamp = Get-Date -Format "yyyy-MM-dd"
  $fileName = "dailyflow-$stamp.archive.gz"
  $pcFile = Join-Path $pcDir $fileName
  $tempFile = Join-Path $pcDir "$fileName.tmp"

  if (Test-Path $tempFile) { Remove-Item $tempFile -Force }
  & $mongodump --uri="$uri" --archive="$tempFile" --gzip --quiet 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "mongodump failed with exit code $LASTEXITCODE." }
  if (-not (Test-Path $tempFile) -or (Get-Item $tempFile).Length -le 0) {
    throw "mongodump produced an empty archive."
  }
  Move-Item -Path $tempFile -Destination $pcFile -Force
  $size = (Get-Item $pcFile).Length
  Write-Log "PC backup created: $pcFile ($size bytes)"

  if (-not $SkipLocal) {
    Write-Log "Restoring backup into local MongoDB database $LocalDatabase..."
    & $mongorestore --uri="$LocalMongoUri" --archive="$pcFile" --gzip --drop --nsInclude="$LocalDatabase.*" --quiet 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "mongorestore to local MongoDB failed with exit code $LASTEXITCODE." }
    if (Test-Path $mongosh) {
      $counts = & $mongosh --quiet $LocalMongoUri --eval "const d=db.getSiblingDB('$LocalDatabase'); print(['users='+d.getCollection('users').countDocuments({}),'tasks='+d.getCollection('tasks').countDocuments({}),'projects='+d.getCollection('projects').countDocuments({})].join(', '))" 2>$null
      Write-Log "Local MongoDB backup restored: $LocalMongoUri/$LocalDatabase ($counts)"
    } else {
      Write-Log "Local MongoDB backup restored: $LocalMongoUri/$LocalDatabase"
    }
  }

  if (-not $SkipNas) {
    if (-not (Test-Path "V:\")) {
      try { net use V: "\\BSSCo_NAS\DGSPL_Staff_Common" /persistent:yes | Out-Null } catch {}
    }
    if (Test-Path $nasDir) {
      $nasFile = Join-Path $nasDir $fileName
      Copy-Item -Path $pcFile -Destination $nasFile -Force
      if ((Get-Item $nasFile).Length -ne $size) { throw "NAS backup size mismatch." }
      Write-Log "NAS backup created: $nasFile ($size bytes)"
    } else {
      Write-Log "NAS path unavailable: $nasDir" "WARN"
    }
  }

  $cutoff = (Get-Date).AddDays(-$RetentionDays)
  foreach ($dir in @($pcDir, $nasDir)) {
    if (Test-Path $dir) {
      Get-ChildItem -Path $dir -Filter "dailyflow-*.archive.gz" -File |
        Where-Object { $_.LastWriteTime -lt $cutoff } |
        ForEach-Object {
          Remove-Item $_.FullName -Force
          Write-Log "Removed old backup: $($_.Name)"
        }
    }
  }
  exit 0
} catch {
  Write-Log $_.Exception.Message "ERROR"
  exit 1
}
