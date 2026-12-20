@echo off
setlocal DisableDelayedExpansion
set "OMNI_NODE="
for %%I in (node.exe) do set "OMNI_NODE=%%~$PATH:I"
if not defined OMNI_NODE goto need_node
"%OMNI_NODE%" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 26 ? 0 : 1)"
if errorlevel 1 goto need_node
if not exist "%~dp008-orchestrator\serve-isolated-preview.mjs" goto need_folder
"%OMNI_NODE%" "%~dp008-orchestrator\serve-isolated-preview.mjs" --launch
if errorlevel 1 goto failed
exit /b 0

:need_node
echo OmniMuse needs Node.js 26. Install it from https://nodejs.org/en/download
echo Then close this window and double-click Start-OmniMuse.cmd again.
goto failed

:need_folder
echo Extract the entire ZIP before launching. Keep this file next to 08-orchestrator.
:failed
echo.
echo Demo could not start. Press any key to close.
pause >nul
exit /b 1
