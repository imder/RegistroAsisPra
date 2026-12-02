# Servidor local de la consulta (sin internet). Sirve esta carpeta en el puerto 8000.
$ErrorActionPreference = 'Stop'
$port = 8000
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$all = @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' })
$gw = @(Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -ne $null } | ForEach-Object { $_.IPv4Address.IPAddress })
$ips = @($all | Where-Object { $gw -contains $_.IPAddress } | ForEach-Object { $_.IPAddress })
if ($ips.Count -eq 0) { $ips = @($all | ForEach-Object { $_.IPAddress }) }
$mime = @{ '.html'='text/html; charset=utf-8'; '.js'='application/javascript; charset=utf-8'; '.json'='application/json; charset=utf-8'; '.png'='image/png'; '.ico'='image/x-icon' }
$l = New-Object System.Net.HttpListener
$l.Prefixes.Add("http://+:$port/")
try { $l.Start() } catch { Write-Host "No se pudo iniciar. Ejecuta 'iniciar-consulta.bat' (pide permisos de administrador)." -ForegroundColor Red; Read-Host 'Enter para salir'; exit 1 }
Write-Host ''
Write-Host 'CONSULTA ACTIVA. Los estudiantes deben abrir en su celular:' -ForegroundColor Green
foreach ($ip in $ips) { Write-Host "    http://${ip}:$port/" -ForegroundColor Yellow }
Write-Host ''
Write-Host 'Prueba primero en esta PC: http://localhost:8000/'
Write-Host 'Deja esta ventana abierta. Para terminar, ciérrala.'
while ($l.IsListening) {
  $ctx = $l.GetContext()
  try {
    $p = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
    if ($p -eq '') { $p = 'consulta-local.html' }
    $file = Join-Path $root $p
    $full = [System.IO.Path]::GetFullPath($file)
    if ($full.StartsWith($root) -and (Test-Path $full -PathType Leaf)) {
      $bytes = [System.IO.File]::ReadAllBytes($full)
      $ext = [System.IO.Path]::GetExtension($full).ToLower()
      $ctx.Response.ContentType = $(if ($mime[$ext]) { $mime[$ext] } else { 'application/octet-stream' })
      $ctx.Response.Headers.Add('Cache-Control', 'no-store')
      $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else { $ctx.Response.StatusCode = 404 }
  } catch { $ctx.Response.StatusCode = 500 }
  $ctx.Response.Close()
}
