# Khởi chạy đồng thời Backend NestJS (3000) và Frontend React Vite (5173)
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location 'D:\WS học\QLDA\backend'; npm run start:dev"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location 'D:\WS học\QLDA\frontend'; npm run dev"
Write-Host "Đang mở Backend tại http://localhost:3000/api/docs và Web tại http://localhost:5173 ..."
