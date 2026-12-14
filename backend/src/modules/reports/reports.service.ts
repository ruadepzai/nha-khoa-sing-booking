import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { AuthUser, ROLE_CODES } from '../../common/constants';

@Injectable()
export class ReportsService {
  constructor(private readonly db: DatabaseService) {}

  async getDashboard(actor: AuthUser, query: { branchId?: string; fromDate?: string; toDate?: string }) {
    // BR01: Quản lý chi nhánh tự động khóa phạm vi dữ liệu theo chi nhánh mình
    const scopedBranchId =
      actor.roleCode === ROLE_CODES.BRANCH_MANAGER ? actor.branchId : query.branchId || null;

    const reqWheres: string[] = [];
    const reqParams: any[] = [];
    let p = 1;
    if (scopedBranchId) {
      reqWheres.push(`fr.branch_id = $${p++}`);
      reqParams.push(scopedBranchId);
    }
    if (query.fromDate) {
      reqWheres.push(`fr.expected_date >= $${p++}::date`);
      reqParams.push(query.fromDate);
    }
    if (query.toDate) {
      reqWheres.push(`fr.expected_date <= $${p++}::date`);
      reqParams.push(query.toDate);
    }
    const reqWhereSql = reqWheres.length ? `WHERE ${reqWheres.join(' AND ')}` : '';

    const kpiRes = await this.db.query(
      `SELECT
         COUNT(*)::int AS total_requests,
         COUNT(*) FILTER (WHERE fr.status = 'IN_PROGRESS')::int AS in_progress,
         COUNT(*) FILTER (WHERE fr.status = 'SCHEDULED')::int AS scheduled,
         COUNT(*) FILTER (WHERE fr.status = 'COMPLETED')::int AS completed,
         COUNT(*) FILTER (WHERE fr.status IN ('CANCELLED', 'REJECTED'))::int AS cancelled_requests,
         COUNT(*) FILTER (WHERE fr.status = 'IN_PROGRESS' AND fr.expected_date < CURRENT_DATE)::int AS overdue_count
       FROM followup_requests fr
       ${reqWhereSql}`,
      reqParams,
    );

    const apptWheres: string[] = [];
    const apptParams: any[] = [];
    let ap = 1;
    if (scopedBranchId) {
      apptWheres.push(`a.branch_id = $${ap++}`);
      apptParams.push(scopedBranchId);
    }
    if (query.fromDate) {
      apptWheres.push(`a.appointment_date >= $${ap++}::date`);
      apptParams.push(query.fromDate);
    }
    if (query.toDate) {
      apptWheres.push(`a.appointment_date <= $${ap++}::date`);
      apptParams.push(query.toDate);
    }
    const apptWhereSql = apptWheres.length ? `WHERE ${apptWheres.join(' AND ')}` : '';

    const apptKpiRes = await this.db.query(
      `SELECT
         COUNT(*)::int AS total_appointments,
         COUNT(*) FILTER (WHERE a.status IN ('BOOKED', 'CONFIRMED'))::int AS active_appointments,
         COUNT(*) FILTER (WHERE a.status = 'CHECKED_IN')::int AS checked_in,
         COUNT(*) FILTER (WHERE a.status = 'NO_SHOW')::int AS no_show,
         COUNT(*) FILTER (WHERE a.status = 'CANCELLED')::int AS cancelled_appointments
       FROM appointments a
       ${apptWhereSql}`,
      apptParams,
    );

    // Thống kê so sánh theo 4 chi nhánh
    const branchStats = (
      await this.db.query(
        `SELECT b.id, b.code, b.name,
                COUNT(DISTINCT fr.id)::int AS total_requests,
                COUNT(DISTINCT fr.id) FILTER (WHERE fr.status = 'COMPLETED')::int AS completed,
                COUNT(DISTINCT fr.id) FILTER (WHERE fr.status = 'SCHEDULED')::int AS scheduled,
                COUNT(DISTINCT fr.id) FILTER (WHERE fr.status = 'IN_PROGRESS' AND fr.expected_date < CURRENT_DATE)::int AS overdue,
                (SELECT COUNT(*)::int FROM appointments a WHERE a.branch_id = b.id AND a.status = 'NO_SHOW') AS no_show,
                (SELECT COUNT(*)::int FROM appointments a WHERE a.branch_id = b.id AND a.status = 'CANCELLED') AS cancelled
         FROM branches b
         LEFT JOIN followup_requests fr ON fr.branch_id = b.id
         ${scopedBranchId ? 'WHERE b.id = $1' : ''}
         GROUP BY b.id, b.code, b.name
         ORDER BY b.code`,
        scopedBranchId ? [scopedBranchId] : [],
      )
    ).rows;

    // Thống kê theo bác sĩ
    const doctorStats = (
      await this.db.query(
        `SELECT d.id, u.full_name AS doctor_name, d.specialty, b.name AS branch_name, b.code AS branch_code,
                COUNT(DISTINCT fr.id)::int AS total_requests,
                COUNT(DISTINCT fr.id) FILTER (WHERE fr.status = 'COMPLETED')::int AS completed,
                COUNT(DISTINCT fr.id) FILTER (WHERE fr.status = 'IN_PROGRESS' AND fr.expected_date < CURRENT_DATE)::int AS overdue,
                (SELECT COUNT(*)::int FROM appointments a WHERE a.doctor_id = d.id AND a.status = 'CHECKED_IN') AS checked_in_count,
                (SELECT COUNT(*)::int FROM appointments a WHERE a.doctor_id = d.id AND a.status = 'NO_SHOW') AS no_show_count
         FROM doctors d
         JOIN users u ON u.id = d.user_id
         JOIN branches b ON b.id = d.branch_id
         LEFT JOIN followup_requests fr ON fr.doctor_id = d.id
         ${scopedBranchId ? 'WHERE d.branch_id = $1' : ''}
         GROUP BY d.id, u.full_name, d.specialty, b.name, b.code
         ORDER BY b.code, total_requests DESC`,
        scopedBranchId ? [scopedBranchId] : [],
      )
    ).rows;

    // Thống kê Email nhắc lịch (FR15)
    const emailStats = (
      await this.db.query(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE status = 'SENT')::int AS sent,
           COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending,
           COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed
         FROM email_notifications`,
      )
    ).rows[0];

    const rk = kpiRes.rows[0];
    const ak = apptKpiRes.rows[0];
    const completionRate = rk.total_requests > 0 ? Math.round((rk.completed / rk.total_requests) * 1000) / 10 : 0;
    const noShowRate = ak.total_appointments > 0 ? Math.round((ak.no_show / ak.total_appointments) * 1000) / 10 : 0;

    return {
      scopedBranchId,
      kpi: {
        ...rk,
        ...ak,
        completionRate,
        noShowRate,
      },
      emailStats,
      branchStats,
      doctorStats,
    };
  }

  async exportCsv(actor: AuthUser, query: { branchId?: string; fromDate?: string; toDate?: string }): Promise<string> {
    const data = await this.getDashboard(actor, query);
    const lines: string[] = [];
    lines.push('BÁO CÁO TỔNG HỢP TÁI KHÁM — CHUỖI NHA KHOA SING');
    lines.push(`Thời điểm xuất,${new Date().toLocaleString('vi-VN')}`);
    lines.push('');
    lines.push('I. THỐNG KÊ THEO CHI NHÁNH');
    lines.push('Mã CN,Tên chi nhánh,Tổng yêu cầu,Đã hoàn thành,Đã đặt lịch,Quá hạn,Không đến (No-show),Đã hủy');
    for (const b of data.branchStats) {
      lines.push(`"${b.code}","${b.name}",${b.total_requests},${b.completed},${b.scheduled},${b.overdue},${b.no_show},${b.cancelled}`);
    }
    lines.push('');
    lines.push('II. THỐNG KÊ THEO BÁC SĨ');
    lines.push('Bác sĩ,Chuyên khoa,Chi nhánh,Tổng chỉ định,Hoàn thành,Quá hạn,Đã check-in,Không đến');
    for (const d of data.doctorStats) {
      lines.push(`"${d.doctor_name}","${d.specialty}","${d.branch_name}",${d.total_requests},${d.completed},${d.overdue},${d.checked_in_count},${d.no_show_count}`);
    }
    // UTF-8 BOM để mở trực tiếp tiếng Việt không lỗi font trên Microsoft Excel
    return '\uFEFF' + lines.join('\r\n');
  }
}
