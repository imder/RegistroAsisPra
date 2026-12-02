@echo off
chcp 65001 >nul
rem Pide permisos de administrador (necesarios para atender a otros equipos de la red)
net session >nul 2>&1
if %errorlevel% neq 0 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
rem Abre el puerto 8000 en el firewall (solo redes privadas)
netsh advfirewall firewall delete rule name="Consulta escolar" >nul 2>&1
netsh advfirewall firewall add rule name="Consulta escolar" dir=in action=allow protocol=TCP localport=8000 profile=private,domain >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0iniciar-consulta.ps1"
pause
