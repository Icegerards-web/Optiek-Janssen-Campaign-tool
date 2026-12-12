#!/bin/bash
# Starts the Optiek Janssen MCP server. Double-click this file (first time: right-click → Open).
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js is not installed. Get the LTS version from https://nodejs.org"; read -r; exit 1; }
[ -d node_modules ] || npm install --omit=dev || { read -r; exit 1; }
if [ ! -f config.json ]; then
  echo "Which shared folder do you use in the tool? (drag the folder into this window and press Enter)"
  read -r OJFOLDER; OJFOLDER="${OJFOLDER//\\ / }"; OJFOLDER="${OJFOLDER%% }"; OJFOLDER="${OJFOLDER%\'}"; OJFOLDER="${OJFOLDER#\'}"
  node server.js --folder "$OJFOLDER"
else
  node server.js
fi
