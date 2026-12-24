@echo off
title GenericBot
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies...
  npm install
)
node index.js
pause
