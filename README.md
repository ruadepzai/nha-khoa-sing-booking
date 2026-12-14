# Hệ thống Website Đặt lịch Tái khám — Chuỗi phòng khám Nha khoa Sing

Dự án môn **Quản lý dự án Công nghệ thông tin (26IS60A06 — Nhóm 5, Học viện Ngân hàng)**.
Triển khai trọn bộ **17 chức năng (`FR01–FR17`)**, **21 quy tắc nghiệp vụ (`BR01–BR21`)**, **18 bảng PostgreSQL 16 (3NF + 5 Partial Unique Indexes)** và **6 vai trò RBAC**.

## 1. Kiến trúc & Công nghệ (khớp PTTTKHT & ADR-001 → ADR-008)
- **Frontend:** React 18 (Vite) + TypeScript + Ant Design + Recharts (Web Responsive Desktop & Mobile).
- **Backend:** NestJS 10 (TypeScript, Modular Monolith 7 phân hệ) + JWT Access/Refresh + Swagger OpenAPI (`/api/docs`) + `@nestjs/schedule` Cron Email (`Nodemailer`).
- **Database:** PostgreSQL 16 — chạy ngay lập tức không cần cài đặt qua **PGlite (PostgreSQL 16 nhúng)** lưu tại `backend/data/pgdata`, hoặc kết nối PostgreSQL 16 Server / Docker (`docker-compose.yml`) bằng biến `DATABASE_URL`.

## 2. Hướng dẫn chạy nhanh (chỉ cần Node.js)
Mở 2 cửa sổ terminal:

```powershell
# Terminal 1 — Khởi chạy Backend API (cổng 3000) & Swagger Docs
cd "D:\WS học\QLDA\backend"
npm run start:dev
```

```powershell
# Terminal 2 — Khởi chạy Frontend Web Responsive (cổng 5173)
cd "D:\WS học\QLDA\frontend"
npm run dev
```

- **Trang Web:** `http://localhost:5173`
- **Tài liệu API (Swagger OpenAPI):** `http://localhost:3000/api/docs`

## 3. 6 Tài khoản mẫu (Mật khẩu chung: `Sing@2026`)
| Vai trò | Email đăng nhập | Phạm vi |
|---|---|---|
| Quản trị hệ thống (Admin) | `admin@nhakhoasing.vn` | Toàn chuỗi · Dịch vụ · Audit Log |
| Quản lý chuỗi | `qlchuoi@nhakhoasing.vn` | Dashboard 4 chi nhánh · Quá hạn |
| Quản lý chi nhánh (Cầu Giấy) | `qlcn.caugiay@nhakhoasing.vn` | Quản lý cơ sở Cầu Giấy |
| Bác sĩ (Cầu Giấy) | `bs.minh@nhakhoasing.vn` | Chỉ định tái khám · Hàng chờ · Duyệt muộn |
| Lễ tân (Cầu Giấy) | `letan.caugiay@nhakhoasing.vn` | Check-in · Chuyển cơ sở · Quá hạn |
| Bệnh nhân (Minh Anh) | `benhnhan@nhakhoasing.vn` | Cổng đặt/đổi/hủy lịch trên Web |

## 4. Chạy kiểm thử tự động toàn bộ 17 FR & 21 BR
```powershell
cd "D:\WS học\QLDA\backend"
npx ts-node src/verify-e2e.ts
```
