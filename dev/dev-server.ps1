# Öffi Live – lokaler Testserver (nur zum Entwickeln, nicht für den Betrieb)
# Liefert den Ordner "docs" aus und leitet /api wie der Cloudflare Worker an die ÖBB weiter.
# Start:  powershell -ExecutionPolicy Bypass -File dev\dev-server.ps1
# Danach: http://localhost:8787

param([int]$Port = 8787)

Add-Type -AssemblyName System.Net.Http
$root = Join-Path (Split-Path $PSScriptRoot -Parent) 'docs'
$endpoint = 'https://fahrplan.oebb.at/bin/mgate.exe'
$allowed = @('LocMatch', 'LocGeoPos', 'StationBoard', 'TripSearch', 'JourneyDetails')
$http = New-Object System.Net.Http.HttpClient
$http.Timeout = [TimeSpan]::FromSeconds(25)

$mime = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'
  '.webmanifest' = 'application/manifest+json'; '.svg' = 'image/svg+xml'; '.png' = 'image/png'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Öffi Live Testserver läuft auf http://localhost:$Port  (Strg+C beendet)"

function Send-Bytes($ctx, [int]$status, [string]$type, [byte[]]$bytes) {
  $ctx.Response.StatusCode = $status
  $ctx.Response.ContentType = $type
  $ctx.Response.Headers.Add('Cache-Control', 'no-store')
  $ctx.Response.ContentLength64 = $bytes.Length
  $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  $ctx.Response.OutputStream.Close()
}
function Send-Json($ctx, [int]$status, [string]$text) {
  Send-Bytes $ctx $status 'application/json; charset=utf-8' ([Text.Encoding]::UTF8.GetBytes($text))
}

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $path = $ctx.Request.Url.AbsolutePath
    if ($path -eq '/api' -and $ctx.Request.HttpMethod -eq 'POST') {
      $reader = New-Object System.IO.StreamReader($ctx.Request.InputStream, [Text.Encoding]::UTF8)
      $payload = $reader.ReadToEnd() | ConvertFrom-Json
      $ok = $payload.svcReqL -and @($payload.svcReqL).Count -le 8
      foreach ($r in @($payload.svcReqL)) { if ($allowed -notcontains $r.meth) { $ok = $false } }
      if (-not $ok) { Send-Json $ctx 400 '{"err":"BAD_REQUEST"}'; continue }
      $body = [ordered]@{
        lang = 'de'; svcReqL = @($payload.svcReqL)
        client = @{ id = 'OEBB'; v = '6030600'; type = 'IPH'; name = 'oebbPROD-ADHOC' }
        ext = 'OEBB.1'; ver = '1.45'; auth = @{ type = 'AID'; aid = 'OWDL4fE4ixNiPBBm' }
      } | ConvertTo-Json -Depth 30 -Compress
      $content = New-Object System.Net.Http.StringContent($body, [Text.Encoding]::UTF8, 'application/json')
      $resp = $http.PostAsync($endpoint, $content).Result
      $bytes = $resp.Content.ReadAsByteArrayAsync().Result
      Write-Host ("{0:HH:mm:ss} /api {1} -> {2}" -f (Get-Date), ((@($payload.svcReqL) | ForEach-Object { $_.meth }) -join ','), [int]$resp.StatusCode)
      Send-Bytes $ctx ([int]$resp.StatusCode) 'application/json; charset=utf-8' $bytes
      continue
    }
    if ($path -eq '/') { $path = '/index.html' }
    $file = [IO.Path]::GetFullPath((Join-Path $root ($path.TrimStart('/') -replace '/', '\')))
    if ($file.StartsWith($root) -and (Test-Path $file -PathType Leaf)) {
      $ext = [IO.Path]::GetExtension($file).ToLower()
      $type = if ($mime[$ext]) { $mime[$ext] } else { 'application/octet-stream' }
      Send-Bytes $ctx 200 $type ([IO.File]::ReadAllBytes($file))
    } else {
      Send-Bytes $ctx 404 'text/plain' ([Text.Encoding]::UTF8.GetBytes('Nicht gefunden'))
    }
  } catch {
    Write-Host "Fehler: $_"
    try { Send-Json $ctx 500 '{"err":"DEV_SERVER_ERROR"}' } catch {}
  }
}
