import { DatabaseService } from './database.service';
import * as bcrypt from 'bcryptjs';
import { addDays, formatDateISO } from '../common/constants';

export async function seedDatabase(db: DatabaseService, force = false): Promise<boolean> {
  const existing = await db.query<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM roles');
  if (!force && Number(existing.rows[0]?.cnt || 0) > 0) {
    return false;
  }

  const pwdHash = await bcrypt.hash('Sing@2026', 10);

  // 1. 6 Vai trò RBAC chuẩn (BR01)
  const rolesData = [
    ['ADMIN', 'Quản trị hệ thống', 'Toàn quyền quản trị tài khoản, phân quyền, danh mục dịch vụ và Audit Log toàn chuỗi'],
    ['CHAIN_MANAGER', 'Quản lý chuỗi', 'Giám sát Dashboard, báo cáo thống kê và danh sách quá hạn trên toàn bộ 4 chi nhánh'],
    ['BRANCH_MANAGER', 'Quản lý chi nhánh', 'Quản lý thông tin, khung giờ, nhân sự, bác sĩ, lịch làm việc và báo cáo chi nhánh phụ trách'],
    ['DOCTOR', 'Bác sĩ điều trị', 'Tạo/sửa chỉ định tái khám, xem lịch làm việc, duyệt khám muộn >15 phút và quản lý hàng chờ'],
    ['RECEPTIONIST', 'Lễ tân chi nhánh', 'Tiếp nhận check-in, đặt/đổi/hủy lịch thay, chuyển cơ sở, gọi điện nhắc lịch và chốt Không đến'],
    ['PATIENT', 'Bệnh nhân', 'Xem hồ sơ cá nhân, chỉ định tái khám và tự chủ động đặt/đổi/hủy lịch trên Web Responsive'],
  ];
  const roleMap: Record<string, string> = {};
  for (const [code, name, description] of rolesData) {
    const r = await db.query<{ id: string }>(
      `INSERT INTO roles (code, name, description) VALUES ($1, $2, $3)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [code, name, description],
    );
    roleMap[code] = r.rows[0].id;
  }

  // 2. Permissions + Role_Permissions
  const permsData = [
    ['USER', 'READ', 'USER:READ', 'Xem danh sách tài khoản'],
    ['USER', 'CREATE', 'USER:CREATE', 'Tạo tài khoản mới'],
    ['USER', 'UPDATE', 'USER:UPDATE', 'Cập nhật / vô hiệu hóa tài khoản'],
    ['BRANCH', 'READ', 'BRANCH:READ', 'Xem danh sách chi nhánh & khung giờ'],
    ['BRANCH', 'UPDATE', 'BRANCH:UPDATE', 'Quản lý chi nhánh & khung giờ'],
    ['SERVICE', 'READ', 'SERVICE:READ', 'Xem danh mục dịch vụ'],
    ['SERVICE', 'UPDATE', 'SERVICE:UPDATE', 'Quản lý dịch vụ toàn chuỗi (Admin)'],
    ['DOCTOR', 'READ', 'DOCTOR:READ', 'Xem hồ sơ & lịch bác sĩ'],
    ['DOCTOR', 'UPDATE', 'DOCTOR:UPDATE', 'Quản lý hồ sơ & lịch làm việc bác sĩ'],
    ['PATIENT', 'READ', 'PATIENT:READ', 'Tra cứu hồ sơ bệnh nhân'],
    ['PATIENT', 'CREATE', 'PATIENT:CREATE', 'Tạo & cập nhật hồ sơ bệnh nhân'],
    ['REQUEST', 'CREATE', 'REQUEST:CREATE', 'Tạo/sửa yêu cầu tái khám'],
    ['APPOINTMENT', 'CREATE', 'APPOINTMENT:CREATE', 'Đặt/đổi/hủy lịch hẹn tái khám'],
    ['CHECKIN', 'CHECKIN', 'CHECKIN:CHECKIN', 'Tiếp nhận check-in, chuyển cơ sở, chốt Không đến'],
    ['CHECKIN', 'APPROVE', 'CHECKIN:APPROVE', 'Phê duyệt khám muộn >15 phút'],
    ['REPORT', 'READ', 'REPORT:READ', 'Xem Dashboard & báo cáo thống kê'],
    ['REPORT', 'EXPORT', 'REPORT:EXPORT', 'Xuất báo cáo Excel / CSV'],
    ['AUDIT', 'READ', 'AUDIT:READ', 'Tra cứu Nhật ký hệ thống bất biến (Admin)'],
  ];
  const permMap: Record<string, string> = {};
  for (const [mod, act, code, desc] of permsData) {
    const r = await db.query<{ id: string }>(
      `INSERT INTO permissions (module, action, code, description) VALUES ($1, $2, $3, $4)
       ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description RETURNING id`,
      [mod, act, code, desc],
    );
    permMap[code] = r.rows[0].id;
  }

  const rolePerms: Record<string, string[]> = {
    ADMIN: Object.keys(permMap),
    CHAIN_MANAGER: ['USER:READ', 'BRANCH:READ', 'SERVICE:READ', 'DOCTOR:READ', 'PATIENT:READ', 'REPORT:READ', 'REPORT:EXPORT'],
    BRANCH_MANAGER: ['USER:READ', 'USER:CREATE', 'USER:UPDATE', 'BRANCH:READ', 'BRANCH:UPDATE', 'SERVICE:READ', 'DOCTOR:READ', 'DOCTOR:UPDATE', 'PATIENT:READ', 'REPORT:READ', 'REPORT:EXPORT'],
    DOCTOR: ['BRANCH:READ', 'SERVICE:READ', 'DOCTOR:READ', 'PATIENT:READ', 'REQUEST:CREATE', 'APPOINTMENT:CREATE', 'CHECKIN:APPROVE'],
    RECEPTIONIST: ['USER:CREATE', 'BRANCH:READ', 'SERVICE:READ', 'DOCTOR:READ', 'PATIENT:READ', 'PATIENT:CREATE', 'APPOINTMENT:CREATE', 'CHECKIN:CHECKIN'],
    PATIENT: ['BRANCH:READ', 'SERVICE:READ', 'DOCTOR:READ', 'PATIENT:READ', 'APPOINTMENT:CREATE'],
  };
  for (const [rc, codes] of Object.entries(rolePerms)) {
    for (const pc of codes) {
      await db.query(
        `INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [roleMap[rc], permMap[pc]],
      );
    }
  }

  // 3. 4 Chi nhánh Nha khoa Sing tại Hà Nội
  const branchesData = [
    ['HN-CS1', 'Nha khoa Sing — Cơ sở Cầu Giấy', 'Số 128 Trần Duy Hưng, Quận Cầu Giấy, Hà Nội', '02437891101', '08:00', '19:00'],
    ['HN-CS2', 'Nha khoa Sing — Cơ sở Đống Đa', 'Số 65 Thái Hà, Quận Đống Đa, Hà Nội', '02437891102', '08:00', '19:00'],
    ['HN-CS3', 'Nha khoa Sing — Cơ sở Hai Bà Trưng', 'Số 215 Bà Triệu, Quận Hai Bà Trưng, Hà Nội', '02437891103', '08:00', '19:00'],
    ['HN-CS4', 'Nha khoa Sing — Cơ sở Hà Đông', 'Số 88 Quang Trung, Quận Hà Đông, Hà Nội', '02437891104', '08:00', '19:00'],
  ];
  const branchMap: Record<string, string> = {};
  for (const [code, name, address, phone, open, close] of branchesData) {
    const r = await db.query<{ id: string }>(
      `INSERT INTO branches (code, name, address, phone, open_time, close_time)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [code, name, address, phone, open, close],
    );
    branchMap[code] = r.rows[0].id;
  }

  // 4. Khung giờ khám chuẩn (time_slots) cho cả 4 chi nhánh (08:00–11:30 & 13:30–18:30, mỗi slot 30 phút)
  const slotDefs: [string, string, string][] = [
    ['S0800', '08:00', '08:30'],
    ['S0830', '08:30', '09:00'],
    ['S0900', '09:00', '09:30'],
    ['S0930', '09:30', '10:00'],
    ['S1000', '10:00', '10:30'],
    ['S1030', '10:30', '11:00'],
    ['S1100', '11:00', '11:30'],
    ['C1330', '13:30', '14:00'],
    ['C1400', '14:00', '14:30'],
    ['C1430', '14:30', '15:00'],
    ['C1500', '15:00', '15:30'],
    ['C1530', '15:30', '16:00'],
    ['C1600', '16:00', '16:30'],
    ['C1630', '16:30', '17:00'],
    ['C1700', '17:00', '17:30'],
    ['C1730', '17:30', '18:00'],
    ['C1800', '18:00', '18:30'],
  ];
  const slotMap: Record<string, Record<string, string>> = {};
  for (const bCode of Object.keys(branchMap)) {
    slotMap[bCode] = {};
    for (const [sCode, st, et] of slotDefs) {
      const r = await db.query<{ id: string }>(
        `INSERT INTO time_slots (branch_id, slot_code, start_time, end_time)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (branch_id, slot_code) DO UPDATE SET start_time = EXCLUDED.start_time RETURNING id`,
        [branchMap[bCode], sCode, st, et],
      );
      slotMap[bCode][sCode] = r.rows[0].id;
    }
  }

  // 5. Danh mục dịch vụ tái khám dùng chung toàn chuỗi (BR02)
  const servicesData: [string, string, number, string][] = [
    ['DV-NIENG', 'Tái khám chỉnh nha – Niềng răng định kỳ', 30, 'Kiểm tra lực kéo mắc cài/khay trong suốt, thay dây cung và vệ sinh định kỳ'],
    ['DV-IMPLANT', 'Tái khám kiểm tra trụ Implant & phục hình', 45, 'Chụp phim kiểm tra tích hợp xương trụ Implant và kiểm tra khớp cắn'],
    ['DV-SUTHAMMY', 'Tái khám kiểm tra răng sứ thẩm mỹ', 30, 'Đánh giá đường hoàn tất, mô nướu và điều chỉnh khớp cắn răng sứ'],
    ['DV-NOINHA', 'Tái khám điều trị tủy – Nội nha', 45, 'Thay thuốc ống tủy, kiểm tra hết viêm và hoàn tất hàn ống tủy'],
    ['DV-NHAKHOATQ', 'Tái khám kiểm tra nha chu & lấy cao răng', 30, 'Đánh giá tình trạng viêm nướu sau điều trị và vệ sinh mảng bám'],
    ['DV-NHORANG', 'Tái khám cắt chỉ sau nhổ răng khôn', 30, 'Kiểm tra lành thương ổ nhổ răng số 8 và cắt chỉ phẫu thuật'],
    ['DV-TREEM', 'Tái khám nha khoa trẻ em định kỳ', 30, 'Theo dõi quá trình thay răng sữa và kiểm tra dự phòng sâu răng'],
  ];
  const serviceMap: Record<string, string> = {};
  for (const [code, name, dur, desc] of servicesData) {
    const r = await db.query<{ id: string }>(
      `INSERT INTO services (code, name, default_duration_min, description)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [code, name, dur, desc],
    );
    serviceMap[code] = r.rows[0].id;
  }

  // 6. Tài khoản người dùng cho đủ 6 vai trò & 4 chi nhánh
  async function createUser(
    roleCode: string,
    branchCode: string | null,
    fullName: string,
    email: string,
    phone: string,
  ): Promise<string> {
    const r = await db.query<{ id: string }>(
      `INSERT INTO users (role_id, branch_id, full_name, email, phone, password_hash, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')
       ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name RETURNING id`,
      [roleMap[roleCode], branchCode ? branchMap[branchCode] : null, fullName, email, phone, pwdHash],
    );
    return r.rows[0].id;
  }

  const adminId = await createUser('ADMIN', null, 'Phạm Minh Hiếu (Admin)', 'admin@nhakhoasing.vn', '0901000001');
  await createUser('CHAIN_MANAGER', null, 'Đặng Vũ Hải (Quản lý chuỗi)', 'qlchuoi@nhakhoasing.vn', '0901000002');

  // 4 Quản lý chi nhánh
  await createUser('BRANCH_MANAGER', 'HN-CS1', 'Nguyễn Thị Lan Anh (QL Cầu Giấy)', 'qlcn.caugiay@nhakhoasing.vn', '0901000101');
  await createUser('BRANCH_MANAGER', 'HN-CS2', 'Trần Quốc Tuấn (QL Đống Đa)', 'qlcn.dongda@nhakhoasing.vn', '0901000102');
  await createUser('BRANCH_MANAGER', 'HN-CS3', 'Lê Minh Phương (QL Hai Bà Trưng)', 'qlcn.hbt@nhakhoasing.vn', '0901000103');
  await createUser('BRANCH_MANAGER', 'HN-CS4', 'Phạm Văn Dũng (QL Hà Đông)', 'qlcn.hadong@nhakhoasing.vn', '0901000104');

  // 4 Lễ tân chi nhánh
  const recCs1 = await createUser('RECEPTIONIST', 'HN-CS1', 'Nguyễn Ngọc Mai (LT Cầu Giấy)', 'letan.caugiay@nhakhoasing.vn', '0902000101');
  const recCs2 = await createUser('RECEPTIONIST', 'HN-CS2', 'Hoàng Thu Trang (LT Đống Đa)', 'letan.dongda@nhakhoasing.vn', '0902000102');
  await createUser('RECEPTIONIST', 'HN-CS3', 'Vũ Khánh Linh (LT Hai Bà Trưng)', 'letan.hbt@nhakhoasing.vn', '0902000103');
  await createUser('RECEPTIONIST', 'HN-CS4', 'Đỗ Hải Yến (LT Hà Đông)', 'letan.hadong@nhakhoasing.vn', '0902000104');

  // 8 Bác sĩ (2 bác sĩ / chi nhánh — mỗi bác sĩ thuộc đúng 1 chi nhánh theo BR01)
  const doctorsSeed: [string, string, string, string, string, string][] = [
    ['HN-CS1', 'BS.CKI Trần Quang Minh', 'bs.minh@nhakhoasing.vn', '0903000101', 'Chỉnh nha – Niềng răng', 'CCHN-HN-00112'],
    ['HN-CS1', 'BS. Nguyễn Hải Nam', 'bs.nam@nhakhoasing.vn', '0903000102', 'Cấy ghép Implant & Phục hình', 'CCHN-HN-00118'],
    ['HN-CS2', 'BS.CKII Lê Thu Hà', 'bs.ha@nhakhoasing.vn', '0903000201', 'Răng sứ thẩm mỹ & Nội nha', 'CCHN-HN-00205'],
    ['HN-CS2', 'BS. Đặng Hoàng Long', 'bs.long@nhakhoasing.vn', '0903000202', 'Phẫu thuật răng khôn & Nha chu', 'CCHN-HN-00219'],
    ['HN-CS3', 'BS. Phạm Thanh Tùng', 'bs.tung@nhakhoasing.vn', '0903000301', 'Chỉnh nha – Invisalign', 'CCHN-HN-00307'],
    ['HN-CS3', 'BS. Vũ Thị Hương', 'bs.huong@nhakhoasing.vn', '0903000302', 'Nha khoa tổng quát & Trẻ em', 'CCHN-HN-00314'],
    ['HN-CS4', 'BS. Bùi Đức Anh', 'bs.ducanh@nhakhoasing.vn', '0903000401', 'Cấy ghép Implant', 'CCHN-HN-00402'],
    ['HN-CS4', 'BS. Ngô Kim Chi', 'bs.chi@nhakhoasing.vn', '0903000402', 'Chỉnh nha & Phục hình sứ', 'CCHN-HN-00411'],
  ];
  const doctorIds: Record<string, string> = {};
  const doctorUserIds: Record<string, string> = {};
  for (const [bCode, name, email, phone, spec, lic] of doctorsSeed) {
    const uid = await createUser('DOCTOR', bCode, name, email, phone);
    doctorUserIds[email] = uid;
    const dr = await db.query<{ id: string }>(
      `INSERT INTO doctors (user_id, branch_id, specialty, license_number, status)
       VALUES ($1, $2, $3, $4, 'ACTIVE')
       ON CONFLICT (user_id) DO UPDATE SET specialty = EXCLUDED.specialty RETURNING id`,
      [uid, branchMap[bCode], spec, lic],
    );
    doctorIds[email] = dr.rows[0].id;
  }

  // 7. Lịch làm việc bác sĩ cho 15 ngày tới (từ -1 ngày đến +14 ngày)
  const today = new Date();
  for (const [bCode, _name, email] of doctorsSeed) {
    const docId = doctorIds[email];
    for (let offset = -1; offset <= 14; offset++) {
      const workDate = formatDateISO(addDays(today, offset));
      // Cho BS. Nam nghỉ vào ngày +4 để demo BR06 & FR07 ngày nghỉ
      const isDayOff = email === 'bs.nam@nhakhoasing.vn' && offset === 4;
      await db.query(
        `INSERT INTO doctor_schedules (doctor_id, branch_id, work_date, start_time, end_time, is_day_off, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          docId,
          branchMap[bCode],
          workDate,
          isDayOff ? null : '08:00',
          isDayOff ? null : '18:30',
          isDayOff,
          isDayOff ? 'Nghỉ phép hội thảo chuyên môn' : 'Lịch khám toàn thời gian (Sáng & Chiều)',
        ],
      );
    }
  }

  // 8. Hồ sơ bệnh nhân mẫu (10 bệnh nhân phân bổ 4 chi nhánh)
  const patientsSeed: [string, string, string, string, string | null, string, string, string, boolean][] = [
    ['HN-CS1', 'BN-20260901-1001', 'Nguyễn Minh Anh', '0988111001', 'benhnhan@nhakhoasing.vn', '1997-05-14', 'FEMALE', 'Cầu Giấy, Hà Nội', true],
    ['HN-CS1', 'BN-20260902-1002', 'Trần Đức Thắng', '0988111002', 'thang.tran@gmail.com', '1992-11-20', 'MALE', 'Mỹ Đình, Hà Nội', true],
    ['HN-CS1', 'BN-20260903-1003', 'Lê Thị Hồng Nhung', '0988111003', 'nhung.le@gmail.com', '1988-03-08', 'FEMALE', 'Trung Hòa, Cầu Giấy', false],
    ['HN-CS1', 'BN-20260904-1004', 'Phạm Văn Hùng', '0988111004', null, '1975-09-12', 'MALE', 'Nghĩa Tân, Cầu Giấy', false], // Thiếu email -> test cảnh báo BR11
    ['HN-CS2', 'BN-20260905-2001', 'Hoàng Gia Bảo', '0988222001', 'giabao.hoang@gmail.com', '2001-07-22', 'MALE', 'Thái Hà, Đống Đa', true],
    ['HN-CS2', 'BN-20260906-2002', 'Vũ Thị Thanh Huyền', '0988222002', 'huyen.vu@gmail.com', '1995-01-30', 'FEMALE', 'Láng Hạ, Đống Đa', false],
    ['HN-CS3', 'BN-20260907-3001', 'Đỗ Quang Huy', '0988333001', 'huy.do@gmail.com', '1990-08-19', 'MALE', 'Bà Triệu, Hai Bà Trưng', true],
    ['HN-CS3', 'BN-20260908-3002', 'Ngô Phương Thảo', '0988333002', 'thao.ngo@gmail.com', '1999-12-03', 'FEMALE', 'Bạch Mai, Hai Bà Trưng', false],
    ['HN-CS4', 'BN-20260909-4001', 'Bùi Tuấn Kiệt', '0988444001', 'kiet.bui@gmail.com', '1985-04-25', 'MALE', 'Văn Quán, Hà Đông', true],
    ['HN-CS4', 'BN-20260910-4002', 'Dương Thùy Linh', '0988444002', 'linh.duong@gmail.com', '2003-10-15', 'FEMALE', 'Mộ Lao, Hà Đông', false],
  ];
  const patientMap: Record<string, string> = {};
  for (const [bCode, pCode, name, phone, email, dob, gender, addr, hasAccount] of patientsSeed) {
    let uid: string | null = null;
    if (hasAccount && email) {
      uid = await createUser('PATIENT', null, name, email, phone);
    }
    const r = await db.query<{ id: string }>(
      `INSERT INTO patients (branch_id, user_id, patient_code, full_name, phone, email, date_of_birth, gender, address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (patient_code) DO UPDATE SET full_name = EXCLUDED.full_name RETURNING id`,
      [branchMap[bCode], uid, pCode, name, phone, email, dob, gender, addr],
    );
    patientMap[pCode] = r.rows[0].id;
  }

  // 9. Yêu cầu tái khám (followup_requests) + Lịch hẹn (appointments) phong phú đủ mọi kịch bản test!
  const todayStr = formatDateISO(today);
  const plus2Str = formatDateISO(addDays(today, 2));
  const plus3Str = formatDateISO(addDays(today, 3));
  const plus5Str = formatDateISO(addDays(today, 5));
  const minus3Str = formatDateISO(addDays(today, -3));
  const minus5Str = formatDateISO(addDays(today, -5));

  // Req 1: BN Nguyễn Minh Anh (tài khoản demo benhnhan@nhakhoasing.vn) — IN_PROGRESS để BN tự đặt lịch ngay!
  const req1 = (
    await db.query<{ id: string }>(
      `INSERT INTO followup_requests
       (request_code, patient_id, branch_id, doctor_id, service_id, expected_date, allowed_offset_days, clinical_note, status, created_by)
       VALUES ('YC-20261215-1001', $1, $2, $3, $4, $5, 3, 'Tái khám siết dây cung niềng răng tháng thứ 6, kiểm tra răng hàm dưới', 'IN_PROGRESS', $6)
       RETURNING id`,
      [patientMap['BN-20260901-1001'], branchMap['HN-CS1'], doctorIds['bs.minh@nhakhoasing.vn'], serviceMap['DV-NIENG'], plus3Str, doctorUserIds['bs.minh@nhakhoasing.vn']],
    )
  ).rows[0].id;

  // Req 2: BN Nguyễn Minh Anh — đã có lịch hẹn tương lai (+2 ngày) để BN có thể test Đổi lịch / Hủy lịch (BR07 >=24h)
  const req2 = (
    await db.query<{ id: string }>(
      `INSERT INTO followup_requests
       (request_code, patient_id, branch_id, doctor_id, service_id, expected_date, allowed_offset_days, clinical_note, status, created_by)
       VALUES ('YC-20261215-1002', $1, $2, $3, $4, $5, 3, 'Tái khám kiểm tra nha chu và lấy cao răng định kỳ', 'SCHEDULED', $6)
       RETURNING id`,
      [patientMap['BN-20260901-1001'], branchMap['HN-CS1'], doctorIds['bs.nam@nhakhoasing.vn'], serviceMap['DV-NHAKHOATQ'], plus2Str, doctorUserIds['bs.nam@nhakhoasing.vn']],
    )
  ).rows[0].id;

  const appt2 = (
    await db.query<{ id: string }>(
      `INSERT INTO appointments
       (appointment_code, request_id, patient_id, branch_id, doctor_id, time_slot_id, appointment_date, start_time, end_time, status, created_by)
       VALUES ('LH-20261217-1002', $1, $2, $3, $4, $5, $6, '09:00', '09:30', 'CONFIRMED', $7)
       RETURNING id`,
      [req2, patientMap['BN-20260901-1001'], branchMap['HN-CS1'], doctorIds['bs.nam@nhakhoasing.vn'], slotMap['HN-CS1']['S0900'], plus2Str, recCs1],
    )
  ).rows[0].id;

  // Req 3: BN Trần Đức Thắng — Lịch HÔM NAY tại Cầu Giấy (dùng để demo Check-in đúng giờ & Chốt Không đến!)
  const req3 = (
    await db.query<{ id: string }>(
      `INSERT INTO followup_requests
       (request_code, patient_id, branch_id, doctor_id, service_id, expected_date, allowed_offset_days, clinical_note, status, created_by)
       VALUES ('YC-20261215-1003', $1, $2, $3, $4, $5, 2, 'Kiểm tra tích hợp trụ Implant răng 36 sau 4 tuần', 'SCHEDULED', $6)
       RETURNING id`,
      [patientMap['BN-20260902-1002'], branchMap['HN-CS1'], doctorIds['bs.nam@nhakhoasing.vn'], serviceMap['DV-IMPLANT'], todayStr, doctorUserIds['bs.nam@nhakhoasing.vn']],
    )
  ).rows[0].id;

  const appt3 = (
    await db.query<{ id: string }>(
      `INSERT INTO appointments
       (appointment_code, request_id, patient_id, branch_id, doctor_id, time_slot_id, appointment_date, start_time, end_time, status, created_by)
       VALUES ('LH-20261215-1003', $1, $2, $3, $4, $5, $6, '09:30', '10:00', 'CONFIRMED', $7)
       RETURNING id`,
      [req3, patientMap['BN-20260902-1002'], branchMap['HN-CS1'], doctorIds['bs.nam@nhakhoasing.vn'], slotMap['HN-CS1']['S0930'], todayStr, recCs1],
    )
  ).rows[0].id;

  // Req 4: BN Lê Thị Hồng Nhung — Lịch HÔM NAY tại Cầu Giấy NHƯNG CHƯA GÁN BÁC SĨ (doctor_id = NULL) để demo BR16!
  const req4 = (
    await db.query<{ id: string }>(
      `INSERT INTO followup_requests
       (request_code, patient_id, branch_id, doctor_id, service_id, expected_date, allowed_offset_days, clinical_note, status, created_by)
       VALUES ('YC-20261215-1004', $1, $2, $3, $4, $5, 3, 'Cắt chỉ sau tiểu phẫu nhổ răng khôn hàm dưới', 'SCHEDULED', $6)
       RETURNING id`,
      [patientMap['BN-20260903-1003'], branchMap['HN-CS1'], doctorIds['bs.minh@nhakhoasing.vn'], serviceMap['DV-NHORANG'], todayStr, doctorUserIds['bs.minh@nhakhoasing.vn']],
    )
  ).rows[0].id;

  await db.query(
    `INSERT INTO appointments
     (appointment_code, request_id, patient_id, branch_id, doctor_id, time_slot_id, appointment_date, start_time, end_time, status, created_by)
     VALUES ('LH-20261215-1004', $1, $2, $3, NULL, $4, $5, '14:00', '14:30', 'BOOKED', $6)`,
    [req4, patientMap['BN-20260903-1003'], branchMap['HN-CS1'], slotMap['HN-CS1']['C1400'], todayStr, recCs1],
  );

  // Req 5: BN Hoàng Gia Bảo — Lịch HÔM NAY tại Đống Đa (HN-CS2) -> khi Lễ tân Cầu Giấy (HN-CS1) tra cứu SĐT 0988222001 sẽ kích hoạt BR15 (sai chi nhánh ẩn PII) & BR19 (chuyển cơ sở nguyên tử)!
  const req5 = (
    await db.query<{ id: string }>(
      `INSERT INTO followup_requests
       (request_code, patient_id, branch_id, doctor_id, service_id, expected_date, allowed_offset_days, clinical_note, status, created_by)
       VALUES ('YC-20261215-2001', $1, $2, $3, $4, $5, 3, 'Kiểm tra răng sứ thẩm mỹ vùng răng cửa', 'SCHEDULED', $6)
       RETURNING id`,
      [patientMap['BN-20260905-2001'], branchMap['HN-CS2'], doctorIds['bs.ha@nhakhoasing.vn'], serviceMap['DV-SUTHAMMY'], todayStr, doctorUserIds['bs.ha@nhakhoasing.vn']],
    )
  ).rows[0].id;

  await db.query(
    `INSERT INTO appointments
     (appointment_code, request_id, patient_id, branch_id, doctor_id, time_slot_id, appointment_date, start_time, end_time, status, created_by)
     VALUES ('LH-20261215-2001', $1, $2, $3, $4, $5, $6, '10:00', '10:30', 'CONFIRMED', $7)`,
    [req5, patientMap['BN-20260905-2001'], branchMap['HN-CS2'], doctorIds['bs.ha@nhakhoasing.vn'], slotMap['HN-CS2']['S1000'], todayStr, recCs2],
  );

  // Req 6: BN Phạm Văn Hùng (thiếu Email) — QUÁ HẠN 3 ngày (BR10), IN_PROGRESS -> demo FR14, BR18 đặt thay trong ngày & ghi nhận gọi điện!
  const req6 = (
    await db.query<{ id: string }>(
      `INSERT INTO followup_requests
       (request_code, patient_id, branch_id, doctor_id, service_id, expected_date, allowed_offset_days, clinical_note, status, needs_reception_support, created_by)
       VALUES ('YC-20261212-1006', $1, $2, $3, $4, $5, 2, 'Tái khám thay thuốc ống tủy răng 26 (Bệnh nhân lớn tuổi, không dùng Email)', 'IN_PROGRESS', true, $6)
       RETURNING id`,
      [patientMap['BN-20260904-1004'], branchMap['HN-CS1'], doctorIds['bs.minh@nhakhoasing.vn'], serviceMap['DV-NOINHA'], minus3Str, doctorUserIds['bs.minh@nhakhoasing.vn']],
    )
  ).rows[0].id;

  // Req 7: BN Vũ Thị Thanh Huyền (HN-CS2) — QUÁ HẠN 5 ngày (BR10)
  const req7 = (
    await db.query<{ id: string }>(
      `INSERT INTO followup_requests
       (request_code, patient_id, branch_id, doctor_id, service_id, expected_date, allowed_offset_days, clinical_note, status, created_by)
       VALUES ('YC-20261210-2002', $1, $2, $3, $4, $5, 3, 'Tái khám điều trị nha chu lần 2', 'IN_PROGRESS', $6)
       RETURNING id`,
      [patientMap['BN-20260906-2002'], branchMap['HN-CS2'], doctorIds['bs.long@nhakhoasing.vn'], serviceMap['DV-NHAKHOATQ'], minus5Str, doctorUserIds['bs.long@nhakhoasing.vn']],
    )
  ).rows[0].id;

  // Req 8: BN Đỗ Quang Huy (HN-CS3) — Đã hoàn thành tái khám (COMPLETED + CHECKED_IN) để Dashboard có số liệu đẹp
  const req8 = (
    await db.query<{ id: string }>(
      `INSERT INTO followup_requests
       (request_code, patient_id, branch_id, doctor_id, service_id, expected_date, allowed_offset_days, clinical_note, status, created_by)
       VALUES ('YC-20261214-3001', $1, $2, $3, $4, $5, 3, 'Tái khám khay chỉnh nha Invisalign bộ 12', 'COMPLETED', $6)
       RETURNING id`,
      [patientMap['BN-20260907-3001'], branchMap['HN-CS3'], doctorIds['bs.tung@nhakhoasing.vn'], serviceMap['DV-NIENG'], todayStr, doctorUserIds['bs.tung@nhakhoasing.vn']],
    )
  ).rows[0].id;

  await db.query(
    `INSERT INTO appointments
     (appointment_code, request_id, patient_id, branch_id, doctor_id, time_slot_id, appointment_date, start_time, end_time, status, checkin_at, checkin_by, created_by)
     VALUES ('LH-20261214-3001', $1, $2, $3, $4, $5, $6, '08:30', '09:00', 'CHECKED_IN', NOW() - INTERVAL '2 hours', $7, $7)`,
    [req8, patientMap['BN-20260907-3001'], branchMap['HN-CS3'], doctorIds['bs.tung@nhakhoasing.vn'], slotMap['HN-CS3']['S0830'], todayStr, adminId],
  );

  // Req 9: BN Bùi Tuấn Kiệt (HN-CS4) — Đã hoàn thành
  const req9 = (
    await db.query<{ id: string }>(
      `INSERT INTO followup_requests
       (request_code, patient_id, branch_id, doctor_id, service_id, expected_date, allowed_offset_days, clinical_note, status, created_by)
       VALUES ('YC-20261214-4001', $1, $2, $3, $4, $5, 3, 'Tái khám gắn mão sứ trên trụ Implant', 'COMPLETED', $6)
       RETURNING id`,
      [patientMap['BN-20260909-4001'], branchMap['HN-CS4'], doctorIds['bs.ducanh@nhakhoasing.vn'], serviceMap['DV-IMPLANT'], todayStr, doctorUserIds['bs.ducanh@nhakhoasing.vn']],
    )
  ).rows[0].id;

  await db.query(
    `INSERT INTO appointments
     (appointment_code, request_id, patient_id, branch_id, doctor_id, time_slot_id, appointment_date, start_time, end_time, status, checkin_at, checkin_by, created_by)
     VALUES ('LH-20261214-4001', $1, $2, $3, $4, $5, $6, '09:00', '09:30', 'CHECKED_IN', NOW() - INTERVAL '1 hour', $7, $7)`,
    [req9, patientMap['BN-20260909-4001'], branchMap['HN-CS4'], doctorIds['bs.ducanh@nhakhoasing.vn'], slotMap['HN-CS4']['S0900'], todayStr, adminId],
  );

  // Req 10: BN Ngô Phương Thảo (HN-CS3) — Lịch tương lai (+5 ngày)
  const req10 = (
    await db.query<{ id: string }>(
      `INSERT INTO followup_requests
       (request_code, patient_id, branch_id, doctor_id, service_id, expected_date, allowed_offset_days, clinical_note, status, created_by)
       VALUES ('YC-20261215-3002', $1, $2, $3, $4, $5, 3, 'Tái khám kiểm tra răng trẻ em', 'IN_PROGRESS', $6)
       RETURNING id`,
      [patientMap['BN-20260908-3002'], branchMap['HN-CS3'], doctorIds['bs.huong@nhakhoasing.vn'], serviceMap['DV-TREEM'], plus5Str, doctorUserIds['bs.huong@nhakhoasing.vn']],
    )
  ).rows[0].id;

  // 10. Email notifications mẫu (SENT, PENDING, FAILED để lễ tân thấy ngay trên màn hình FR15)
  await db.query(
    `INSERT INTO email_notifications (appointment_id, request_id, recipient_email, notification_type, subject, body_preview, status, retry_count, sent_at)
     VALUES
     ($1, $2, 'benhnhan@nhakhoasing.vn', 'BOOKING_CONFIRMED', '[Nha khoa Sing] Xác nhận lịch hẹn tái khám LH-20261217-1002', 'Kính chào Nguyễn Minh Anh, lịch tái khám của quý khách đã được xác nhận lúc 09:00 tại Cơ sở Cầu Giấy.', 'SENT', 0, NOW() - INTERVAL '4 hours'),
     ($3, $4, 'thang.tran@gmail.com', 'REMINDER_24H', '[Nha khoa Sing] Nhắc lịch hẹn tái khám ngày mai — LH-20261215-1003', 'Nhắc lịch hẹn tái khám Implant lúc 09:30 hôm nay cùng BS. Nguyễn Hải Nam tại Cơ sở Cầu Giấy.', 'SENT', 0, NOW() - INTERVAL '20 hours'),
     (NULL, $5, 'benhnhan@nhakhoasing.vn', 'REMINDER_3D_BEFORE_DUE', '[Nha khoa Sing] Mời đặt lịch tái khám (còn 3 ngày đến hạn)', 'Quý khách có chỉ định tái khám YC-20261215-1001. Vui lòng đăng nhập Website để chọn khung giờ thuận tiện.', 'SENT', 0, NOW() - INTERVAL '2 hours'),
     (NULL, $6, 'huyen.vu@gmail.com', 'OVERDUE_REMINDER', '[Nha khoa Sing] Nhắc lịch tái khám quá hạn — YC-20261210-2002', 'Lịch tái khám dự kiến của quý khách đã quá hạn 5 ngày. Vui lòng đặt lịch lại sớm để đảm bảo hiệu quả điều trị.', 'FAILED', 3, NULL)`,
    [appt2, req2, appt3, req3, req1, req7],
  );
  await db.query(
    `UPDATE email_notifications SET error_message = 'SMTP 550 Mailbox unavailable (Đã thử lại 3/3 lần — chuyển lễ tân gọi điện thủ công)' WHERE status = 'FAILED'`,
  );

  // 11. Nhật ký gọi điện thủ công mẫu (manual_call_logs)
  await db.query(
    `INSERT INTO manual_call_logs (request_id, caller_id, attempt_no, call_result, next_followup_date, note)
     VALUES ($1, $2, 1, 'NO_ANSWER', $3, 'Gọi nhắc bệnh nhân Phạm Văn Hùng (không có Email) lần 1, thuê bao không nhấc máy.')`,
    [req6, recCs1, formatDateISO(addDays(today, 1))],
  );

  // 12. Nhật ký kiểm toán mẫu (audit_logs)
  await db.query(
    `INSERT INTO audit_logs (actor_id, actor_role, branch_id, action, entity_name, entity_id, after_data, ip_address)
     VALUES
     ($1, 'ADMIN', NULL, 'SYSTEM_SEED', 'system', NULL, '{"branches":4,"roles":6,"services":7,"doctors":8,"patients":10}', '127.0.0.1'),
     ($2, 'DOCTOR', $3, 'CREATE_REQUEST', 'followup_requests', $4, '{"request_code":"YC-20261215-1001","status":"IN_PROGRESS"}', '127.0.0.1'),
     ($5, 'RECEPTIONIST', $3, 'BOOK_APPOINTMENT', 'appointments', $6, '{"appointment_code":"LH-20261217-1002","status":"CONFIRMED"}', '127.0.0.1')`,
    [adminId, doctorUserIds['bs.minh@nhakhoasing.vn'], branchMap['HN-CS1'], req1, recCs1, appt2],
  );

  return true;
}
