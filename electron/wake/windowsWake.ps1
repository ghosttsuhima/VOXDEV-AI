$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$source = Join-Path $here 'VoxWakeHost.cs'
$grammarPath = Join-Path $here 'wake.grxml'

try {
  if (-not (Test-Path $source)) { throw "Missing VoxWakeHost.cs" }
  if (-not (Test-Path $grammarPath)) { throw "Missing wake.grxml" }
  Add-Type -AssemblyName System.Speech
  Add-Type -TypeDefinition (Get-Content -Raw -Path $source) -ReferencedAssemblies System.Speech
  [VoxWakeHost]::Run($grammarPath)
} catch {
  [Console]::Out.WriteLine("ERROR`t$($_.Exception.Message)")
  [Console]::Out.Flush()
  exit 1
}
