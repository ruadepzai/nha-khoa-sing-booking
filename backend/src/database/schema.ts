export const SCHEMA_SQL = `
-- ============================================================================
-- HỆ THỐNG WEBSITE ĐẶT LỊCH TÁI KHÁM NHA KHOA SING (4 CHI NHÁNH HÀ NỘI)
-- Lược đồ PostgreSQL 16 chuẩn hóa 3NF — 18 bảng + 5 Partial Unique Indexes
-- Khớp 100% Tài liệu PTTTKHT (Bảng 2.20 – Bảng 2.37) & SRS (FR01–FR17, BR01–BR21)
-- ============================================================================

-- A. Nhóm Người dùng và Phân quyền
CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(255) NULL,
  is_active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module VARCHAR(50) NOT NULL,
  action VARCHAR(30) NOT NULL,
  code VARCHAR(80) NOT NULL UNIQUE,
  description VARCHAR(255) NULL
);
CREATE INDEX IF NOT EXISTS idx_permissions_module ON permissions(module);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id),
  permission_id UUID NOT NULL REFERENCES permissions(id),
  PRIMARY KEY (role_id, permission_id)
);

-- B. Nhóm Tổ chức và Danh mục
CREATE TABLE IF NOT EXISTS branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  address VARCHAR(255) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  open_time TIME NOT NULL DEFAULT '08:00',
  close_time TIME NOT NULL DEFAULT '19:00',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_branches_active ON branches(is_active);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id UUID NOT NULL REFERENCES roles(id),
  branch_id UUID NULL REFERENCES branches(id),
  full_name VARCHAR(120) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  phone VARCHAR(20) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  failed_login_count SMALLINT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'PENDING_ACTIVATION')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role_id);
CREATE INDEX IF NOT EXISTS idx_users_branch ON users(branch_id);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  token_hash VARCHAR(255) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_exp ON refresh_tokens(expires_at);

CREATE TABLE IF NOT EXISTS services (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(30) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL UNIQUE,
  default_duration_min SMALLINT NOT NULL CHECK (default_duration_min > 0),
  description TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_services_active ON services(is_active);

CREATE TABLE IF NOT EXISTS time_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  slot_code VARCHAR(20) NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  CHECK (end_time > start_time),
  UNIQUE (branch_id, slot_code),
  UNIQUE (branch_id, start_time, end_time)
);
CREATE INDEX IF NOT EXISTS idx_time_slots_branch ON time_slots(branch_id, start_time);

-- C. Nhóm Bác sĩ và Bệnh nhân
CREATE TABLE IF NOT EXISTS doctors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id),
  branch_id UUID NOT NULL REFERENCES branches(id),
  specialty VARCHAR(120) NOT NULL,
  license_number VARCHAR(50) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_doctors_branch ON doctors(branch_id);
CREATE INDEX IF NOT EXISTS idx_doctors_status ON doctors(status);

CREATE TABLE IF NOT EXISTS doctor_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID NOT NULL REFERENCES doctors(id),
  branch_id UUID NOT NULL REFERENCES branches(id),
  work_date DATE NOT NULL,
  start_time TIME NULL,
  end_time TIME NULL,
  is_day_off BOOLEAN NOT NULL DEFAULT false,
  note VARCHAR(255) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_doctor_schedules_doc_date ON doctor_schedules(doctor_id, work_date);
CREATE INDEX IF NOT EXISTS idx_doctor_schedules_branch_date ON doctor_schedules(branch_id, work_date);

CREATE TABLE IF NOT EXISTS patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id),
  user_id UUID NULL UNIQUE REFERENCES users(id),
  patient_code VARCHAR(30) NOT NULL UNIQUE,
  full_name VARCHAR(120) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  email VARCHAR(150) NULL,
  date_of_birth DATE NULL,
  gender VARCHAR(15) NULL CHECK (gender IS NULL OR gender IN ('MALE', 'FEMALE', 'OTHER')),
  address VARCHAR(255) NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_patients_branch ON patients(branch_id);
CREATE INDEX IF NOT EXISTS idx_patients_phone ON patients(phone);
CREATE INDEX IF NOT EXISTS idx_patients_name ON patients(full_name);

-- D. Nhóm Nghiệp vụ Tái khám & Tiếp nhận
CREATE TABLE IF NOT EXISTS followup_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_code VARCHAR(30) NOT NULL UNIQUE,
  patient_id UUID NOT NULL REFERENCES patients(id),
  branch_id UUID NOT NULL REFERENCES branches(id),
  doctor_id UUID NOT NULL REFERENCES doctors(id),
  service_id UUID NOT NULL REFERENCES services(id),
  expected_date DATE NOT NULL,
  allowed_offset_days SMALLINT NOT NULL DEFAULT 3 CHECK (allowed_offset_days >= 0),
  clinical_note TEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'IN_PROGRESS'
    CHECK (status IN ('NEW', 'IN_PROGRESS', 'SCHEDULED', 'COMPLETED', 'REJECTED', 'CANCELLED')),
  needs_reception_support BOOLEAN NOT NULL DEFAULT false,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_followup_patient ON followup_requests(patient_id);
CREATE INDEX IF NOT EXISTS idx_followup_branch_status ON followup_requests(branch_id, status);
CREATE INDEX IF NOT EXISTS idx_followup_doctor ON followup_requests(doctor_id);
CREATE INDEX IF NOT EXISTS idx_followup_expected ON followup_requests(expected_date);

CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_code VARCHAR(30) NOT NULL UNIQUE,
  request_id UUID NOT NULL REFERENCES followup_requests(id),
  patient_id UUID NOT NULL REFERENCES patients(id),
  branch_id UUID NOT NULL REFERENCES branches(id),
  doctor_id UUID NULL REFERENCES doctors(id),
  time_slot_id UUID NOT NULL REFERENCES time_slots(id),
  appointment_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'BOOKED'
    CHECK (status IN ('BOOKED', 'CONFIRMED', 'CHECKED_IN', 'NO_SHOW', 'CANCELLED')),
  reschedule_count SMALLINT NOT NULL DEFAULT 0 CHECK (reschedule_count >= 0),
  checkin_at TIMESTAMPTZ NULL,
  checkin_by UUID NULL REFERENCES users(id),
  cancel_reason VARCHAR(255) NULL,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_appt_branch_date ON appointments(branch_id, appointment_date);
CREATE INDEX IF NOT EXISTS idx_appt_doctor_date ON appointments(doctor_id, appointment_date);
CREATE INDEX IF NOT EXISTS idx_appt_patient ON appointments(patient_id);
CREATE INDEX IF NOT EXISTS idx_appt_status ON appointments(status);

-- 3 Partial Unique Indexes thực thi BR06 ở tầng CSDL (chống trùng lịch tuyệt đối)
CREATE UNIQUE INDEX IF NOT EXISTS uq_appt_active_request
  ON appointments (request_id)
  WHERE status IN ('BOOKED', 'CONFIRMED');

CREATE UNIQUE INDEX IF NOT EXISTS uq_appt_active_doctor_slot
  ON appointments (doctor_id, appointment_date, time_slot_id)
  WHERE doctor_id IS NOT NULL AND status IN ('BOOKED', 'CONFIRMED');

CREATE UNIQUE INDEX IF NOT EXISTS uq_appt_active_patient_slot
  ON appointments (patient_id, appointment_date, start_time)
  WHERE status IN ('BOOKED', 'CONFIRMED');

CREATE TABLE IF NOT EXISTS appointment_histories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL REFERENCES appointments(id),
  action_type VARCHAR(30) NOT NULL
    CHECK (action_type IN ('CREATE', 'RESCHEDULE', 'CANCEL', 'BRANCH_TRANSFER', 'ASSIGN_DOCTOR', 'CHECKIN', 'NO_SHOW', 'CONFIRM')),
  old_data JSONB NULL,
  new_data JSONB NULL,
  reason VARCHAR(255) NULL,
  requested_by_type VARCHAR(20) NOT NULL CHECK (requested_by_type IN ('PATIENT', 'DOCTOR', 'RECEPTIONIST', 'SYSTEM')),
  performed_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_appt_hist_appt ON appointment_histories(appointment_id, created_at);

CREATE TABLE IF NOT EXISTS late_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NOT NULL REFERENCES appointments(id),
  requested_by UUID NOT NULL REFERENCES users(id),
  doctor_id UUID NOT NULL REFERENCES doctors(id),
  late_minutes SMALLINT NOT NULL CHECK (late_minutes > 15),
  decision VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (decision IN ('PENDING', 'APPROVED', 'REJECTED')),
  note VARCHAR(255) NULL,
  decided_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_late_approvals_doc ON late_approvals(doctor_id, decision);
CREATE INDEX IF NOT EXISTS idx_late_approvals_appt ON late_approvals(appointment_id);

-- E. Nhóm Thông báo Email, Liên hệ thủ công & Kiểm toán
CREATE TABLE IF NOT EXISTS email_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id UUID NULL REFERENCES appointments(id),
  request_id UUID NULL REFERENCES followup_requests(id),
  recipient_email VARCHAR(150) NOT NULL,
  notification_type VARCHAR(40) NOT NULL
    CHECK (notification_type IN (
      'REQUEST_CREATED', 'BOOKING_CONFIRMED', 'RESCHEDULED', 'CANCELLED',
      'REMINDER_24H', 'REMINDER_3D_BEFORE_DUE', 'OVERDUE_REMINDER'
    )),
  subject VARCHAR(255) NULL,
  body_preview TEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'SENT', 'FAILED', 'CANCELLED')),
  retry_count SMALLINT NOT NULL DEFAULT 0 CHECK (retry_count >= 0 AND retry_count <= 3),
  error_message TEXT NULL,
  sent_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_email_notif_status ON email_notifications(status, created_at);
CREATE INDEX IF NOT EXISTS idx_email_notif_appt ON email_notifications(appointment_id);
CREATE INDEX IF NOT EXISTS idx_email_notif_req ON email_notifications(request_id);

-- 2 Partial Unique Indexes thực thi BR11 (tối đa 1 lần nhắc / mốc sự kiện)
CREATE UNIQUE INDEX IF NOT EXISTS uq_email_reminder_appt
  ON email_notifications (appointment_id, notification_type)
  WHERE appointment_id IS NOT NULL
    AND notification_type = 'REMINDER_24H'
    AND status IN ('PENDING', 'SENT');

CREATE UNIQUE INDEX IF NOT EXISTS uq_email_reminder_req
  ON email_notifications (request_id, notification_type)
  WHERE request_id IS NOT NULL
    AND notification_type IN ('REMINDER_3D_BEFORE_DUE', 'OVERDUE_REMINDER')
    AND status IN ('PENDING', 'SENT');

CREATE TABLE IF NOT EXISTS manual_call_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES followup_requests(id),
  appointment_id UUID NULL REFERENCES appointments(id),
  caller_id UUID NOT NULL REFERENCES users(id),
  attempt_no SMALLINT NOT NULL CHECK (attempt_no BETWEEN 1 AND 3),
  call_result VARCHAR(30) NOT NULL
    CHECK (call_result IN ('CONNECTED_BOOKED', 'CONNECTED_LATER', 'NO_ANSWER', 'WRONG_NUMBER', 'NOTIFIED')),
  next_followup_date DATE NULL,
  note VARCHAR(255) NULL,
  called_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_manual_call_req ON manual_call_logs(request_id, called_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NULL REFERENCES users(id),
  actor_role VARCHAR(30) NOT NULL,
  branch_id UUID NULL REFERENCES branches(id),
  action VARCHAR(50) NOT NULL,
  entity_name VARCHAR(50) NOT NULL,
  entity_id UUID NULL,
  before_data JSONB NULL,
  after_data JSONB NULL,
  ip_address INET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_name, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_branch_time ON audit_logs(branch_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor_time ON audit_logs(actor_id, created_at DESC);

-- Bảo vệ tính bất biến (append-only) cho bảng audit_logs ở tầng PostgreSQL (BR12, NF08)
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'BR12 Violation: Bảng audit_logs là nhật ký bất biến, nghiêm cấm sửa hoặc xóa bản ghi!';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_log_mutation();
`;
