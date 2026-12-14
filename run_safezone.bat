@echo off
echo Starting SafeZone Backend...
start "SafeZone Backend" powershell -NoExit -Command "cd 'd:\Final Year\SafeZone\backend'; .\venv\Scripts\python.exe manage.py runserver 0.0.0.0:8000"

echo Starting SafeZone Frontend...
start "SafeZone Frontend" powershell -NoExit -Command "cd 'd:\Final Year\SafeZone\frontend'; npm run dev -- --host"

echo SafeZone System Started!
echo Backend API: http://localhost:8000/api/
echo Frontend App: http://localhost:5173/
pause
