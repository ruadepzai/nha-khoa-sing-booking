import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import * as nodemailer from 'nodemailer';
import { DatabaseService } from '../../database/database.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser, ROLE_CODES } from '../../common/constants';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private transporter: nodemailer.Transporter | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {
    if (process.env.SMTP_HOST) {
      this.transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: Number(process.env.SMTP_PORT || 587) === 465,
        auth: process.env.SMTP_USER
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
          : undefined,
      });
    }
  }

  /**
   * Đẩy Email sự kiện vào bảng email_notifications và gửi bất đồng bộ (tách rời giao dịch DB chính — ADR-008)
   */
  async enqueueAndSend(params: {
    appointmentId?: string | null;
    requestId?: string | null;
    recipientEmail?: string | null;
    notificationType:
      | 'REQUEST_CREATED'
      | 'BOOKING_CONFIRMED'
      | 'RESCHEDULED'
      | 'CANCELLED'
      | 'REMINDER_24H'
      | 'REMINDER_3D_BEFORE_DUE'
      | 'OVERDUE_REMINDER';
    subject: string;
    bodyPreview: string;
  }) {
    if (!params.recipientEmail) {
      return null;
    }

    // INSERT ... ON CONFLICT DO NOTHING bảo vệ BR11 (Partial Unique Index chống gửi trùng 1 lần/mốc)
    const inserted = await this.db.query<{ id: string }>(
      `INSERT INTO email_notifications
       (appointment_id, request_id, recipient_email, notification_type, subject, body_preview, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [
        params.appointmentId || null,
        params.requestId || null,
        params.recipientEmail,
        params.notificationType,
        params.subject,
        params.bodyPreview,
      ],
    );
    const notifId = inserted.rows[0]?.id;
    if (!notifId) {
      return { deduplicated: true };
    }

    // Gửi bất đồng bộ — không bao giờ làm lỗi giao dịch nghiệp vụ chính
    this.deliverOne(notifId).catch((err) => this.logger.warn(`Email delivery failed for ${notifId}: ${err.message}`));
    return { id: notifId, status: 'PENDING' };
  }

  async deliverOne(notifId: string) {
    const row = (await this.db.query(`SELECT * FROM email_notifications WHERE id = $1`, [notifId])).rows[0];
    if (!row || row.status === 'SENT' || row.status === 'CANCELLED') return row;

    try {
      if (this.transporter) {
        await this.transporter.sendMail({
          from: process.env.SMTP_FROM || 'Nha khoa Sing <noreply@nhakhoasing.vn>',
          to: row.recipient_email,
          subject: row.subject || '[Nha khoa Sing] Thông báo lịch tái khám',
          text: row.body_preview || '',
        });
      } else {
        // Mô phỏng lỗi SMTP nếu email kết thúc bằng @invalid.test (dùng kiểm thử BR11 fallback)
        if (String(row.recipient_email).toLowerCase().endsWith('@invalid.test')) {
          throw new Error('SMTP 550 Mailbox unavailable (Simulated invalid address)');
        }
      }

      const res = await this.db.query(
        `UPDATE email_notifications SET status = 'SENT', sent_at = NOW(), error_message = NULL WHERE id = $1 RETURNING *`,
        [notifId],
      );
      return res.rows[0];
    } catch (err: any) {
      const nextRetry = Math.min(3, Number(row.retry_count || 0) + 1);
      const nextStatus = nextRetry >= 3 ? 'FAILED' : 'PENDING';
      const res = await this.db.query(
        `UPDATE email_notifications
         SET retry_count = $1, status = $2, error_message = $3
         WHERE id = $4 RETURNING *`,
        [nextRetry, nextStatus, err?.message || 'SMTP Error', notifId],
      );
      return res.rows[0];
    }
  }

  /**
   * FR15 & BR11: Cron Job chạy mỗi 15 phút quét mốc nhắc trước 24 giờ, trước 3 ngày và quá hạn
   * Không tích hợp SMS/Zalo
   */
  @Cron('*/15 * * * *')
  async runReminderCron() {
    let created24h = 0;
    let created3d = 0;
    let createdOverdue = 0;

    // 1. Nhắc lịch hẹn trước 24 giờ (REMINDER_24H)
    const upcomingAppts = await this.db.query(
      `SELECT a.id, a.appointment_code, a.request_id, TO_CHAR(a.appointment_date, 'DD/MM/YYYY') AS date_fmt,
              TO_CHAR(a.start_time, 'HH24:MI') AS time_fmt,
              p.full_name AS patient_name, p.email AS patient_email, b.name AS branch_name
       FROM appointments a
       JOIN patients p ON p.id = a.patient_id
       JOIN branches b ON b.id = a.branch_id
       WHERE a.status IN ('BOOKED', 'CONFIRMED')
         AND p.email IS NOT NULL
         AND a.appointment_date BETWEEN CURRENT_DATE AND (CURRENT_DATE + INTERVAL '1 day')`,
    );
    for (const a of upcomingAppts.rows) {
      const r = await this.enqueueAndSend({
        appointmentId: a.id,
        requestId: a.request_id,
        recipientEmail: a.patient_email,
        notificationType: 'REMINDER_24H',
        subject: `[Nha khoa Sing] Nhắc lịch hẹn tái khám — ${a.appointment_code}`,
        bodyPreview: `Kính chào ${a.patient_name}, quý khách có lịch tái khám lúc ${a.time_fmt} ngày ${a.date_fmt} tại ${a.branch_name}. Vui lòng đến trong khung -30/+15 phút so với giờ hẹn.`,
      });
      if (r && !('deduplicated' in r)) created24h++;
    }

    // 2. Nhắc yêu cầu tái khám trước 3 ngày (REMINDER_3D_BEFORE_DUE)
    const dueSoonReqs = await this.db.query(
      `SELECT fr.id, fr.request_code, TO_CHAR(fr.expected_date, 'DD/MM/YYYY') AS date_fmt,
              p.full_name AS patient_name, p.email AS patient_email, s.name AS service_name
       FROM followup_requests fr
       JOIN patients p ON p.id = fr.patient_id
       JOIN services s ON s.id = fr.service_id
       WHERE fr.status = 'IN_PROGRESS'
         AND p.email IS NOT NULL
         AND fr.expected_date BETWEEN CURRENT_DATE AND (CURRENT_DATE + INTERVAL '3 days')`,
    );
    for (const fr of dueSoonReqs.rows) {
      const r = await this.enqueueAndSend({
        requestId: fr.id,
        recipientEmail: fr.patient_email,
        notificationType: 'REMINDER_3D_BEFORE_DUE',
        subject: `[Nha khoa Sing] Mời đặt lịch tái khám sắp đến hạn — ${fr.request_code}`,
        bodyPreview: `Kính chào ${fr.patient_name}, chỉ định tái khám "${fr.service_name}" (dự kiến ${fr.date_fmt}) sắp đến hạn. Quý khách vui lòng đăng nhập Website Nha khoa Sing để chọn khung giờ trống.`,
      });
      if (r && !('deduplicated' in r)) created3d++;
    }

    // 3. Nhắc yêu cầu tái khám quá hạn (OVERDUE_REMINDER)
    const overdueReqs = await this.db.query(
      `SELECT fr.id, fr.request_code, TO_CHAR(fr.expected_date, 'DD/MM/YYYY') AS date_fmt,
              p.full_name AS patient_name, p.email AS patient_email, s.name AS service_name
       FROM followup_requests fr
       JOIN patients p ON p.id = fr.patient_id
       JOIN services s ON s.id = fr.service_id
       WHERE fr.status = 'IN_PROGRESS'
         AND p.email IS NOT NULL
         AND fr.expected_date < CURRENT_DATE`,
    );
    for (const fr of overdueReqs.rows) {
      const r = await this.enqueueAndSend({
        requestId: fr.id,
        recipientEmail: fr.patient_email,
        notificationType: 'OVERDUE_REMINDER',
        subject: `[Nha khoa Sing] Nhắc lịch tái khám quá hạn — ${fr.request_code}`,
        bodyPreview: `Kính chào ${fr.patient_name}, chỉ định tái khám "${fr.service_name}" (dự kiến ${fr.date_fmt}) đã quá hạn. Quý khách vui lòng đặt lịch lại trên Website hoặc liên hệ quầy lễ tân.`,
      });
      if (r && !('deduplicated' in r)) createdOverdue++;
    }

    // Retry các email PENDING cũ chưa đạt 3 lần thử
    const pendings = await this.db.query(`SELECT id FROM email_notifications WHERE status = 'PENDING' AND retry_count < 3`);
    for (const p of pendings.rows) {
      await this.deliverOne(p.id);
    }

    return {
      executedAt: new Date().toISOString(),
      created24h,
      created3d,
      createdOverdue,
      retriedPending: pendings.rows.length,
    };
  }

  async listNotifications(actor: AuthUser, query: { status?: string; type?: string; branchId?: string }) {
    const wheres: string[] = [];
    const params: any[] = [];
    let p = 1;

    if (actor.roleCode === ROLE_CODES.BRANCH_MANAGER || actor.roleCode === ROLE_CODES.RECEPTIONIST) {
      wheres.push(`COALESCE(a.branch_id, fr.branch_id) = $${p++}`);
      params.push(actor.branchId);
    } else if (query.branchId) {
      wheres.push(`COALESCE(a.branch_id, fr.branch_id) = $${p++}`);
      params.push(query.branchId);
    }

    if (query.status) {
      wheres.push(`e.status = $${p++}`);
      params.push(query.status);
    }
    if (query.type) {
      wheres.push(`e.notification_type = $${p++}`);
      params.push(query.type);
    }

    const whereSql = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT e.*,
              a.appointment_code, fr.request_code,
              COALESCE(p1.full_name, p2.full_name) AS patient_name,
              COALESCE(p1.phone, p2.phone) AS patient_phone,
              b.name AS branch_name
       FROM email_notifications e
       LEFT JOIN appointments a ON a.id = e.appointment_id
       LEFT JOIN followup_requests fr ON fr.id = COALESCE(e.request_id, a.request_id)
       LEFT JOIN patients p1 ON p1.id = a.patient_id
       LEFT JOIN patients p2 ON p2.id = fr.patient_id
       LEFT JOIN branches b ON b.id = COALESCE(a.branch_id, fr.branch_id)
       ${whereSql}
       ORDER BY e.created_at DESC
       LIMIT 150`,
      params,
    );
    return res.rows;
  }

  async retryNotification(actor: AuthUser, id: string, ip?: string) {
    const row = (await this.db.query(`SELECT * FROM email_notifications WHERE id = $1`, [id])).rows[0];
    if (!row) throw new NotFoundException('Không tìm thấy bản ghi thông báo Email.');
    await this.db.query(`UPDATE email_notifications SET status = 'PENDING', retry_count = 0 WHERE id = $1`, [id]);
    const res = await this.deliverOne(id);
    await this.audit.log({
      actorId: actor.userId,
      actorRole: actor.roleCode,
      branchId: actor.branchId,
      action: 'RETRY_EMAIL',
      entityName: 'email_notifications',
      entityId: id,
      afterData: { status: res.status },
      ipAddress: ip,
    });
    return res;
  }
}
