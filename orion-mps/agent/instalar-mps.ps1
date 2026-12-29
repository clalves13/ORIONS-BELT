# Instala o Orion MPS Agent. Rodar como Administrador, na pasta do mps-agent.js.
$ErrorActionPreference = 'Stop'
$adm = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $adm) { throw 'Abra o PowerShell como Administrador.' }
$node = 'C:\Program Files\nodejs\node.exe'
if (-not (Test-Path $node)) { throw 'Node.js nao encontrado. Instale o Node LTS e rode de novo.' }
$dest = 'C:\OrionMps'
New-Item -ItemType Directory -Force $dest | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'mps-agent.js') $dest -Force

$chave = (Read-Host 'Cole a chave de monitoramento do cliente').Trim()
if ($chave -notmatch '^[0-9a-f]{48}$') { throw 'Chave invalida (esperado: 48 caracteres).' }
$cfg = @{ serverUrl = 'https://orions-belt-bcpq.onrender.com'; clientKey = $chave } | ConvertTo-Json
[IO.File]::WriteAllText("$dest\config.json", $cfg, (New-Object Text.UTF8Encoding($false)))
# So SYSTEM e Administradores acessam a pasta (contem a chave)
icacls $dest /inheritance:r /grant '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null

Push-Location $dest
& 'C:\Program Files\nodejs\npm.cmd' install axios
if ($LASTEXITCODE -ne 0) { Pop-Location; throw 'Falha ao instalar o axios.' }
Pop-Location

# O log de impressao vem desativado por padrao no Windows
wevtutil sl Microsoft-Windows-PrintService/Operational /e:true

$acao = New-ScheduledTaskAction -Execute $node -Argument "`"$dest\mps-agent.js`"" -WorkingDirectory $dest
$gatilho = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)
$quem = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName 'OrionMps' -Action $acao -Trigger $gatilho -Principal $quem -Force | Out-Null
Start-ScheduledTask -TaskName 'OrionMps'
Start-Sleep -Seconds 20
Get-Content "$dest\mps-agent.log" -Tail 6
