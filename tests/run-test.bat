@echo off
chcp 65001 >nul
pushd "%~dp0\.."
node tests\test-suite.js
set EXIT_CODE=%ERRORLEVEL%
popd
exit /b %EXIT_CODE%
