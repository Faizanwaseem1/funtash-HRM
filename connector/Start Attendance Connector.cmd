@echo off
title HRM Biometric Connector - keep this window open
cd /d "%~dp0"
set HRM_CONFIG=config.prod.json
node index.cjs
pause
