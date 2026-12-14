@echo off
title SafeZone AI - Master System Runner for Final Year Project Review
color 0B
cls
echo =========================================================================
echo    SAFEZONE: AI-POWERED CITIZEN SAFETY EMERGENCY NETWORK & 112 CAD
echo                   FINAL YEAR B.TECH COMPUTER SCIENCE ^& DESIGN
echo =========================================================================
echo.
echo [1/4] Detecting Active Local Network IP Configuration...
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notmatch 'Loopback' -and $_.IPAddress -notmatch '^169\.254' -and $_.AddressState -eq 'Preferred' } | Select-Object -First 1 -ExpandProperty IPAddress)"`) do set LOCAL_IP=%%i
if "%LOCAL_IP%"=="" set LOCAL_IP=127.0.0.1
echo       Detected Active LAN IP: %LOCAL_IP%
echo.

echo [2/4] Starting Django REST Backend API with AI Risk & Biometric Engine...
start "SafeZone Backend (Django 112 CAD Gateway)" powershell -NoExit -Command "cd 'd:\Final Year\SafeZone\backend'; .\venv\Scripts\python.exe manage.py runserver 0.0.0.0:8000"

echo [3/4] Starting Police Command CAD Web Portal (React 19 + Vite 5)...
start "SafeZone Police Command Portal" powershell -NoExit -Command "cd 'd:\Final Year\SafeZone\frontend'; npx vite --host 0.0.0.0 --port 5173"

echo [4/4] Starting Expo Mobile Application Server (Citizen Emergency SOS)...
start "SafeZone Citizen Mobile App (Expo)" powershell -NoExit -Command "cd 'd:\Final Year\SafeZone\safezone-mobile'; npx expo start --lan"

timeout /t 3 >nul
start http://localhost:5173

echo.
echo =========================================================================
echo                     ALL SYSTEMS ONLINE AND OPERATIONAL!
echo =========================================================================
echo  1. Police Web CAD:   http://localhost:5173/ (Opened in Browser)
echo  2. Backend REST API: http://localhost:8000/api/ (LAN: http://%LOCAL_IP%:8000/api/)
echo  3. AI Risk Engine:   http://localhost:8000/api/predict-risk/
echo  4. Citizen Mobile:   Set Server IP in App Settings to %LOCAL_IP% if changed
echo.
echo -------------------------------------------------------------------------
echo              VERIFIED CREDENTIALS FOR LIVE DEMONSTRATION:
echo -------------------------------------------------------------------------
echo  Option A: LIVE BIOMETRIC FACE RECOGNITION
echo    1. Open "Biometric Officer Enrollment Station" from Login Screen
echo    2. Capture live camera snapshot & save your face profile
echo    3. Return to Login and click "SCAN FACE & AUTO-AUTHENTICATE"
echo.
echo  Option B: BADGE ID & PASSCODE LOGIN
echo    - Pune District (Default): Badge: MH-PUN-019 (Atharva Kesare) | Pass: police123
echo    - Nashik District:         Badge: MH-NSK-101 (Sachin Gaikwad) | Pass: police123
echo    - Pune PCMC Officer:       Badge: MH-PUN-201 (Vikram Deshmukh)| Pass: police123
echo    - State HQ Super Admin:    Badge: MH-STATE-HQ (Shrikant Jadhav)| Pass: admin123
echo =========================================================================
echo.
pause
