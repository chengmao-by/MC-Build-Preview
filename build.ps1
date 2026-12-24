# 构建 MC 建筑预览器，输出到 dist\McBuildPreview.exe
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
dotnet publish "$root\src\McBuildPreview.csproj" -c Release -o "$root\dist" --nologo
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Get-ChildItem "$root\dist" | Select-Object Name, @{ n = 'KB'; e = { [math]::Round($_.Length / 1KB) } }
