@echo off
rem Starts the Optiek Janssen MCP server. Double-click this file.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org and try again. & pause & exit /b 1)
if not exist node_modules (echo First time: installing... & call npm install --omit=dev || (pause & exit /b 1))
if not exist config.json (
  echo.
  echo Which shared folder do you use in the tool? ^(the OneDrive folder from "Share between computers"^)
  set /p OJFOLDER=Paste the full path and press Enter: 
)
if defined OJFOLDER (node server.js --folder "%OJFOLDER%") else (node server.js)
pause
