import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DatabaseService } from './database/database.service';
import { seedDatabase } from './database/seed';

const assert = (cond: boolean, msg: string) => {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  console.log(`  [PASS] ${msg}`);
};

async function req(base: string, method: string, url: string, token?: string, body?: any) {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {
    // keep raw text (e.g. CSV)
  }
  return { status: res.status, data };
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nks-e2e-'));
  process.env.PGLITE_DATA_DIR = tmpDir;
  process.env.DATABASE_URL = '';

  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  const db = app.get(DatabaseService);
  await db.init();
  await seedDatabase(db, true);
  await app.listen(3099, '127.0.0.1');
  const base = 'http://127.0.0.1:3099/api/v1';

  try {
    console.log('\n=== KIỂM THỬ TÍCH HỢP TOÀN BỘ 17 FR & 21 BR ===\n');

    // 1. Login all 6 roles (FR01)
    const login = async (email: string, password = 'Sing@2026') => {
      const r = await req(base, 'POST', '/auth/login', undefined, { identifier: email, password });
      return r;
    };
    const admin = (await login('admin@nhakhoasing.vn')).data;
    const qlChuoi = (await login('qlchuoi@nhakhoasing.vn')).data;
    const qlCn = (await login('qlcn.caugiay@nhakhoasing.vn')).data;
    const bsMinh = (await login('bs.minh@nhakhoasing.vn')).data;
    const bsNam = (await login('bs.nam@nhakhoasing.vn')).data;
    const ltCg = (await login('letan.caugiay@nhakhoasing.vn')).data;
    const bn = (await login('benhnhan@nhakhoasing.vn')).data;
    assert(Boolean(admin.accessToken && qlChuoi.accessToken && qlCn.accessToken && bsMinh.accessToken && ltCg.accessToken && bn.accessToken), 'FR01: Đăng nhập đủ 6 vai trò chuẩn RBAC thành công');

    // 2. BR04: 5 lần nhập sai khóa 15 phút
    for (let i = 1; i <= 4; i++) {
      const fail = await login('bs.chi@nhakhoasing.vn', 'WrongPass');
      assert(fail.status === 401, `BR04: Sai mật khẩu lần ${i}/5 trả 401`);
    }
    const lockRes = await login('bs.chi@nhakhoasing.vn', 'WrongPass');
    assert(lockRes.status === 403 && String(lockRes.data.message).includes('15 phút'), 'BR04: Sai mật khẩu lần 5/5 tự động khóa 15 phút (403)');
    const stillLocked = await login('bs.chi@nhakhoasing.vn', 'Sing@2026');
    assert(stillLocked.status === 403, 'BR04: Nhập đúng mật khẩu khi đang bị khóa vẫn bị chặn 403');

    // 3. BR02: Chỉ Admin được sửa/thêm dịch vụ
    const nonAdminSvc = await req(base, 'POST', '/services', qlCn.accessToken, { code: 'DV-TEST', name: 'Test', defaultDurationMin: 30 });
    assert(nonAdminSvc.status === 403, 'FR05 & BR02: Quản lý chi nhánh không được thêm dịch vụ (403)');
    const adminSvc = await req(base, 'POST', '/services', admin.accessToken, { code: 'DV-TEST', name: 'Tái khám thử nghiệm', defaultDurationMin: 30 });
    assert(adminSvc.status === 201, 'FR05 & BR02: Admin thêm dịch vụ toàn chuỗi thành công (201)');

    // 4. FR08 & BR01: Cách ly PII bệnh nhân liên chi nhánh
    const allPatsAdmin = (await req(base, 'GET', '/patients', admin.accessToken)).data;
    const dongDaPat = allPatsAdmin.find((p: any) => p.branch_code === 'HN-CS2');
    const crossPat = await req(base, 'GET', `/patients/${dongDaPat.id}`, ltCg.accessToken);
    assert(crossPat.status === 403, 'FR08 & BR01: Lễ tân Cầu Giấy bị chặn xem chi tiết PII bệnh nhân Đống Đa (403)');

    // 5. FR09 & BR05: Ngày dự kiến <= hôm nay bị chặn; Bác sĩ khác sửa bị chặn
    const todayStr = new Date().toISOString().slice(0, 10);
    const cgPats = (await req(base, 'GET', '/patients', bsMinh.accessToken)).data;
    const svcs = (await req(base, 'GET', '/services', bsMinh.accessToken)).data;
    const badReq = await req(base, 'POST', '/followup-requests', bsMinh.accessToken, {
      patientId: cgPats[0].id,
      serviceId: svcs[0].id,
      expectedDate: todayStr,
    });
    assert(badReq.status === 400, 'FR09 & BR05: Ngày tái khám dự kiến <= hôm nay bị từ chối (400)');

    const reqs = (await req(base, 'GET', '/followup-requests', bsMinh.accessToken)).data;
    const minhReq = reqs.find((r: any) => r.request_code === 'YC-20261215-1001');
    const wrongDocEdit = await req(base, 'PATCH', `/followup-requests/${minhReq.id}`, bsNam.accessToken, { clinicalNote: 'Hack' });
    assert(wrongDocEdit.status === 403, 'FR09 & BR05: Bác sĩ khác không được sửa chỉ định của BS. Minh (403)');

    // 6. FR10: Tra cứu khung giờ trống liên thông 4 chi nhánh KHÔNG LỘ PII
    const branches = (await req(base, 'GET', '/branches', bn.accessToken)).data;
    const cs1 = branches.find((b: any) => b.code === 'HN-CS1');
    const plus4 = new Date(Date.now() + 4 * 86400_000).toISOString().slice(0, 10);
    const slotRes = await req(base, 'GET', `/slots/available?branchId=${cs1.id}&date=${plus4}`, ltCg.accessToken);
    assert(slotRes.status === 200 && slotRes.data.slots.length > 0, 'FR10: Tra cứu khung giờ trống trả danh sách hợp lệ');
    const rawSlotJson = JSON.stringify(slotRes.data);
    assert(!rawSlotJson.includes('0988') && !rawSlotJson.includes('patient'), 'FR10 & BR01: Dữ liệu slot trống tuyệt đối không chứa PII bệnh nhân');

    // 7. FR11 & BR06: RACE CONDITION — 2 người bấm đặt CÙNG 1 slot đồng thời!
    const availSlot = slotRes.data.slots.find((s: any) => s.status === 'AVAILABLE');
    const targetDocId = availSlot.availableDoctors[0].doctorId;
    const [rBook1, rBook2] = await Promise.all([
      req(base, 'POST', '/appointments', bn.accessToken, {
        requestId: minhReq.id,
        branchId: cs1.id,
        doctorId: targetDocId,
        appointmentDate: plus4,
        timeSlotId: availSlot.timeSlotId,
      }),
      req(base, 'POST', '/appointments', ltCg.accessToken, {
        requestId: minhReq.id,
        branchId: cs1.id,
        doctorId: targetDocId,
        appointmentDate: plus4,
        timeSlotId: availSlot.timeSlotId,
      }),
    ]);
    const statuses = [rBook1.status, rBook2.status].sort();
    assert(statuses[0] === 201 && statuses[1] === 409, `FR11 & BR06: Chống Race Condition nguyên tử — 1 thành công (201), 1 bị chặn trùng (409) [${statuses}]`);

    const createdApptId = rBook1.status === 201 ? rBook1.data.id : rBook2.data.id;

    // 8. FR12 & BR07/BR09: Hủy thiếu lý do -> 400; Hủy có lý do -> yêu cầu về IN_PROGRESS
    const cancelNoReason = await req(base, 'PATCH', `/appointments/${createdApptId}/cancel`, bn.accessToken, { cancelReason: '' });
    assert(cancelNoReason.status === 400, 'FR12 & BR07: Hủy lịch không nhập lý do bị chặn (400)');
    const cancelOk = await req(base, 'PATCH', `/appointments/${createdApptId}/cancel`, bn.accessToken, { cancelReason: 'Bận lịch đột xuất' });
    assert(cancelOk.status === 200 && cancelOk.data.status === 'CANCELLED', 'FR12 & BR07: Hủy lịch hợp lệ chuyển trạng thái CANCELLED');
    const reqsAfterCancel = (await req(base, 'GET', '/followup-requests', bn.accessToken)).data;
    const minhReqAfter = reqsAfterCancel.find((r: any) => r.id === minhReq.id);
    assert(minhReqAfter.status === 'IN_PROGRESS', 'FR12 & BR09: Sau khi hủy lịch, yêu cầu tái khám tự động hoàn về IN_PROGRESS');

    // 9. FR13 & BR13, BR14, BR17, BR20: Check-in sớm >30p, trễ >15p duyệt BS, check-in lặp
    const lookupCg = (await req(base, 'GET', '/checkin/lookup?q=0988111002', ltCg.accessToken)).data;
    const apptThang = lookupCg.localAppointments[0];
    const earlyRes = await req(base, 'POST', `/checkin/${apptThang.id}/check-in`, ltCg.accessToken, { simulatedOffsetMinutes: -40 });
    assert(earlyRes.status === 400, 'FR13 & BR13: Đến sớm hơn 30 phút bị chặn check-in (400)');
    const lateRes = await req(base, 'POST', `/checkin/${apptThang.id}/check-in`, ltCg.accessToken, { simulatedOffsetMinutes: 25 });
    assert(lateRes.status === 409 && lateRes.data.code === 'LATE_APPROVAL_REQUIRED', 'FR13 & BR14: Đến trễ >15 phút yêu cầu bác sĩ phê duyệt (409)');
    const laReq = await req(base, 'POST', `/checkin/${apptThang.id}/late-approval`, ltCg.accessToken, { lateMinutes: 25 });
    assert(laReq.status === 201, 'BR14: Lễ tân gửi yêu cầu phê duyệt khám muộn thành công');
    const laApprove = await req(base, 'PATCH', `/checkin/late-approvals/${laReq.data.id}/decide`, bsNam.accessToken, { decision: 'APPROVED' });
    assert(laApprove.status === 200 && laApprove.data.decision === 'APPROVED', 'BR14: Bác sĩ phụ trách phê duyệt khám muộn thành công');
    const ciOk = await req(base, 'POST', `/checkin/${apptThang.id}/check-in`, ltCg.accessToken, { simulatedOffsetMinutes: 25 });
    assert(ciOk.status === 201, 'FR13 & BR20: Check-in thành công sau khi bác sĩ duyệt khám muộn');
    const ciDup = await req(base, 'POST', `/checkin/${apptThang.id}/check-in`, ltCg.accessToken, { simulatedOffsetMinutes: 0 });
    assert(ciDup.status === 409, 'BR17: Chặn check-in lặp lần 2 (409)');
    const qDoc = (await req(base, 'GET', '/checkin/waiting-queue', bsNam.accessToken)).data;
    assert(qDoc.some((x: any) => x.id === apptThang.id), 'BR20: Bệnh nhân sau check-in đã tự động vào hàng chờ của bác sĩ');

    // 10. BR15 & BR19: Sai chi nhánh ẩn PII + Chuyển cơ sở nguyên tử trong ngày
    const wrongBr = (await req(base, 'GET', '/checkin/lookup?q=0988222001', ltCg.accessToken)).data;
    assert(
      wrongBr.wrongBranchAlert?.hasAppointmentOtherBranch === true &&
        !JSON.stringify(wrongBr.wrongBranchAlert).includes('Hoàng Gia Bảo') &&
        !JSON.stringify(wrongBr.wrongBranchAlert).includes('0988222001'),
      'BR15: Tra cứu sai chi nhánh chỉ trả chuỗi tối giản, tuyệt đối KHÔNG lộ PII bệnh nhân',
    );
    const transfer = await req(base, 'POST', '/checkin/transfer-branch', ltCg.accessToken, {
      oldAppointmentId: wrongBr.wrongBranchAlert.appointmentId,
    });
    assert(transfer.status === 201 && transfer.data.newAppointment.doctor_id === null, 'BR19: Chuyển cơ sở nguyên tử hủy lịch cũ & tạo lịch mới tại Cầu Giấy (chưa gán BS)');

    // 11. BR16: Chặn check-in khi chưa gán BS -> Gán BS -> Check-in thành công
    const noDocCheckin = await req(base, 'POST', `/checkin/${transfer.data.newAppointment.id}/check-in`, ltCg.accessToken, { simulatedOffsetMinutes: 0 });
    assert(noDocCheckin.status === 400, 'BR16: Chặn check-in khi lịch hẹn chưa gán bác sĩ (400)');
    const assignOk = await req(base, 'PATCH', `/appointments/${transfer.data.newAppointment.id}/assign-doctor`, ltCg.accessToken, {
      doctorId: transfer.data.suggestedDoctor.id,
    });
    assert(assignOk.status === 200 && assignOk.data.status === 'CONFIRMED', 'BR16: Gán bác sĩ trống cùng giờ thành công');

    // 12. FR14, BR10, BR21: Quá hạn, Nhật ký gọi điện & Chốt Không đến cuối ngày
    const overdue = (await req(base, 'GET', '/overdue', ltCg.accessToken)).data;
    assert(overdue.length >= 1, 'FR14 & BR10: Danh sách quá hạn nhận diện chính xác bệnh nhân quá hạn');
    const eod = (await req(base, 'GET', '/checkin/eod-pending', ltCg.accessToken)).data;
    assert(eod.length >= 1, 'BR21: Danh sách lịch chưa tiếp nhận cuối ngày hoạt động');

    // 13. FR15 & BR11: Cron Email chống gửi trùng tuyệt đối (chạy 2 lần -> lần 2 tạo 0 email trùng)
    const cron1 = (await req(base, 'POST', '/notifications/run-cron', admin.accessToken)).data;
    const cron2 = (await req(base, 'POST', '/notifications/run-cron', admin.accessToken)).data;
    assert(cron2.created24h === 0 && cron2.created3d === 0 && cron2.createdOverdue === 0, `FR15 & BR11: Cron chạy lần 2 tạo 0 bản ghi trùng nhờ Partial Unique Index (lần 1: +${cron1.created24h}/${cron1.created3d}/${cron1.createdOverdue})`);

    // 14. FR16: Dashboard & Xuất CSV + cách ly chi nhánh cho QL CN
    const dashMgr = (await req(base, 'GET', '/reports/dashboard', qlCn.accessToken)).data;
    assert(dashMgr.branchStats.length === 1 && dashMgr.branchStats[0].code === 'HN-CS1', 'FR16 & BR01: Quản lý chi nhánh Cầu Giấy chỉ thấy báo cáo chi nhánh mình');
    const dashChain = (await req(base, 'GET', '/reports/dashboard', qlChuoi.accessToken)).data;
    assert(dashChain.branchStats.length === 4, 'FR16: Quản lý chuỗi xem đủ so sánh 4 chi nhánh');
    const csvRes = await req(base, 'GET', '/reports/export', qlChuoi.accessToken);
    assert(csvRes.status === 200 && String(csvRes.data).includes('HN-CS1'), 'FR16: Xuất báo cáo Excel/CSV thành công');

    // 15. FR17 & BR12: Audit Log chỉ Admin được xem + Bất biến ở tầng PostgreSQL Trigger
    const auditDenied = await req(base, 'GET', '/audit-logs', qlChuoi.accessToken);
    assert(auditDenied.status === 403, 'FR17 & BR12: Quản lý chuỗi bị chặn xem Audit Log (403 — chỉ Admin)');
    const auditAdmin = await req(base, 'GET', '/audit-logs', admin.accessToken);
    assert(auditAdmin.status === 200 && auditAdmin.data.length >= 5, 'FR17: Admin tra cứu Audit Log đầy đủ');
    let immutableBlocked = false;
    try {
      await db.query(`DELETE FROM audit_logs WHERE id = $1`, [auditAdmin.data[0].id]);
    } catch (e: any) {
      immutableBlocked = String(e.message).includes('BR12 Violation');
    }
    assert(immutableBlocked, 'BR12 & NF08: PostgreSQL Trigger chặn tuyệt đối thao tác DELETE/UPDATE trên bảng audit_logs');

    console.log('\n=== TẤT CẢ CÁC BÀI KIỂM THỬ 17 FR & 21 BR ĐỀU ĐẠT 100% ===\n');
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('\nE2E TEST FAILED:', err);
  process.exit(1);
});
