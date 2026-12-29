$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$source = Join-Path $here 'VoxWakeHost.cs'
$dll = Join-Path $here 'VoxWakeHost.dll'
$grammarPath = Join-Path $here 'wake.grxml'

try {
  if (-not (Test-Path $source)) { throw "Missing VoxWakeHost.cs" }
  if (-not (Test-Path $grammarPath)) { throw "Missing wake.grxml" }
  $needBuild = -not (Test-Path $dll) -or ((Get-Item $source).LastWriteTimeUtc -gt (Get-Item $dll).LastWriteTimeUtc)
  if ($needBuild) {
    $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    if (-not (Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
    if (-not (Test-Path $csc)) { throw "C# compiler missing" }
    $speech = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\WPF\System.Speech.dll'
    if (-not (Test-Path $speech)) { $speech = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\WPF\System.Speech.dll' }
    if (-not (Test-Path $speech)) { throw "System.Speech missing" }
    & $csc /nologo /target:library /optimize+ /r:$speech /out:$dll $source
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $dll)) { throw "Wake host compile failed" }
  }
  Add-Type -AssemblyName System.Speech
  Add-Type -Path $dll
  [VoxWakeHost]::Run($grammarPath)
} catch {
  [Console]::Out.WriteLine("ERROR`t$($_.Exception.Message)")
  [Console]::Out.Flush()
  exit 1
}
