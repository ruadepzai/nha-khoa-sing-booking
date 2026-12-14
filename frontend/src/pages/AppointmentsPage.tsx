import React, { useEffect, useState } from 'react';
import {
  Button,
  Card,
  Drawer,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Timeline,
  Typography,
  message,
} from 'antd';
import { CalendarOutlined, HistoryOutlined, ReloadOutlined, UserSwitchOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, getErrMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { SlotPickerModal } from '../components/SlotPickerModal';

export const APPT_STATUS_META: Record<string, { label: string; color: string }> = {
  BOOKED: { label: 'Đã đặt (Chờ gán BS)', color: 'gold' },
  CONFIRMED: { label: 'Đã xác nhận', color: 'blue' },
  CHECKED_IN: { label: 'Đã đến', color: 'green' },
  NO_SHOW: { label: 'Không đến', color: 'red' },
  CANCELLED: { label: 'Đã hủy', color: 'default' },
};

export const AppointmentsPage: React.FC = () => {
  const { user } = useAuth();
  const canModify = ['RECEPTIONIST', 'DOCTOR', 'ADMIN'].includes(user?.roleCode || '');
  const canAssign = ['RECEPTIONIST', 'BRANCH_MANAGER', 'ADMIN'].includes(user?.roleCode || '');

  const [appts, setAppts] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [search, setSearch] = useState('');

  const [rescheduleTarget, setRescheduleTarget] = useState<any>(null);
  const [cancelTarget, setCancelTarget] = useState<any>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [assignTarget, setAssignTarget] = useState<any>(null);
  const [assignDocId, setAssignDocId] = useState<string | undefined>();
  const [histDrawer, setHistDrawer] = useState<{ open: boolean; code: string; rows: any[] }>({
    open: false,
    code: '',
    rows: [],
  });

  const loadAll = async () => {
    setLoading(true);
    try {
      const [aRes, dRes] = await Promise.all([
        api.get('/appointments', { params: { status: statusFilter, search: search || undefined } }),
        api.get('/doctors', { params: { status: 'ACTIVE' } }),
      ]);
      setAppts(aRes.data);
      setDoctors(dRes.data);
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [statusFilter]);

  const handleCancel = async () => {
    if (!cancelReason.trim()) {
      message.warning('Bắt buộc nhập lý do hủy lịch hẹn (BR07).');
      return;
    }
    try {
      await api.patch(`/appointments/${cancelTarget.id}/cancel`, { cancelReason });
      message.success('Đã hủy lịch hẹn và hoàn trạng thái yêu cầu về Đang xử lý (BR09).');
      setCancelTarget(null);
      setCancelReason('');
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const handleAssign = async () => {
    if (!assignDocId) return;
    try {
      await api.patch(`/appointments/${assignTarget.id}/assign-doctor`, { doctorId: assignDocId });
      message.success('Đã gán bác sĩ và xác nhận lịch hẹn (BR16)!');
      setAssignTarget(null);
      setAssignDocId(undefined);
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const openHistories = async (rec: any) => {
    try {
      const res = await api.get(`/appointments/${rec.id}/histories`);
      setHistDrawer({ open: true, code: rec.appointment_code, rows: res.data });
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  return (
    <div>
      <div className="nks-page-header">
        <div>
          <Typography.Title className="nks-page-title">Quản lý Lịch hẹn Tái khám (FR10, FR11, FR12)</Typography.Title>
          <Typography.Text type="secondary">
            Theo dõi lịch hẹn toàn quy trình, gán bác sĩ (BR16), đổi/hủy lịch (BR07, BR09) và xem lịch sử biến động
          </Typography.Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={loadAll}>
          Làm mới
        </Button>
      </div>

      <Card className="nks-card">
        <Space style={{ marginBottom: 14 }} wrap>
          <Input.Search
            placeholder="Tìm mã lịch hẹn, tên/SĐT bệnh nhân..."
            allowClear
            style={{ width: 280 }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onSearch={loadAll}
          />
          <Select
            allowClear
            placeholder="Lọc trạng thái (BR09)"
            style={{ width: 200 }}
            value={statusFilter}
            onChange={setStatusFilter}
            options={Object.entries(APPT_STATUS_META).map(([k, v]) => ({ label: v.label, value: k }))}
          />
        </Space>

        <Table
          rowKey="id"
          size="small"
          loading={loading}
          dataSource={appts}
          scroll={{ x: 1080 }}
          columns={[
            {
              title: 'Mã lịch',
              dataIndex: 'appointment_code',
              render: (v, r: any) => (
                <div>
                  <strong>{v}</strong>
                  <div style={{ fontSize: 11, color: '#64748b' }}>{r.request_code}</div>
                </div>
              ),
            },
            {
              title: 'Ngày & Giờ hẹn',
              render: (_, r: any) => (
                <div>
                  <strong>{r.appointment_date_str}</strong>
                  <div style={{ color: '#0b6e78', fontWeight: 600 }}>
                    {r.start_time_str} – {r.end_time_str}
                  </div>
                </div>
              ),
            },
            {
              title: 'Bệnh nhân',
              render: (_, r: any) => (
                <div>
                  <strong>{r.patient_name}</strong>
                  <div style={{ fontSize: 12, color: '#64748b' }}>{r.patient_phone}</div>
                </div>
              ),
            },
            { title: 'Dịch vụ', dataIndex: 'service_name' },
            { title: 'Chi nhánh', dataIndex: 'branch_code' },
            {
              title: 'Bác sĩ phụ trách',
              dataIndex: 'doctor_name',
              render: (v) => v || <Tag color="orange">Chưa gán BS</Tag>,
            },
            {
              title: 'Trạng thái (BR09)',
              dataIndex: 'status',
              render: (s, r: any) => {
                const m = APPT_STATUS_META[s] || { label: s, color: 'default' };
                return (
                  <div>
                    <Tag color={m.color}>{m.label}</Tag>
                    {r.reschedule_count > 0 && <Tag style={{ fontSize: 10 }}>Đổi {r.reschedule_count}/2</Tag>}
                  </div>
                );
              },
            },
            {
              title: 'Thao tác',
              render: (_, r: any) => {
                const active = ['BOOKED', 'CONFIRMED'].includes(r.status);
                return (
                  <Space size={4} wrap>
                    {canAssign && active && !r.doctor_id && (
                      <Button
                        size="small"
                        type="primary"
                        icon={<UserSwitchOutlined />}
                        onClick={() => {
                          setAssignTarget(r);
                          setAssignDocId(undefined);
                        }}
                      >
                        Gán BS
                      </Button>
                    )}
                    {canModify && active && (
                      <>
                        <Button size="small" icon={<CalendarOutlined />} onClick={() => setRescheduleTarget(r)}>
                          Đổi lịch
                        </Button>
                        <Button size="small" danger onClick={() => setCancelTarget(r)}>
                          Hủy
                        </Button>
                      </>
                    )}
                    <Button size="small" icon={<HistoryOutlined />} onClick={() => openHistories(r)} />
                  </Space>
                );
              },
            },
          ]}
        />
      </Card>

      <SlotPickerModal
        open={!!rescheduleTarget}
        mode="reschedule"
        appointmentId={rescheduleTarget?.id}
        defaultBranchId={rescheduleTarget?.branch_id}
        defaultDoctorId={rescheduleTarget?.doctor_id}
        defaultDate={rescheduleTarget?.appointment_date_str}
        onCancel={() => setRescheduleTarget(null)}
        onSuccess={() => {
          setRescheduleTarget(null);
          loadAll();
        }}
      />

      <Modal
        title={`Hủy lịch hẹn ${cancelTarget?.appointment_code || ''} (BR07 & BR09)`}
        open={!!cancelTarget}
        onCancel={() => setCancelTarget(null)}
        onOk={handleCancel}
        okText="Xác nhận hủy lịch"
        okButtonProps={{ danger: true }}
      >
        <Typography.Paragraph>
          Hủy lịch sẽ giải phóng ngay khung giờ cũ và đưa yêu cầu tái khám về trạng thái <strong>Đang xử lý</strong> để đặt lại sau.
        </Typography.Paragraph>
        <Input.TextArea
          rows={3}
          placeholder="Nhập lý do hủy bắt buộc (BR07)..."
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
        />
      </Modal>

      <Modal
        title={`Gán bác sĩ phụ trách — ${assignTarget?.appointment_code || ''} (BR16)`}
        open={!!assignTarget}
        onCancel={() => setAssignTarget(null)}
        onOk={handleAssign}
        okText="Gán bác sĩ & Xác nhận"
      >
        <Select
          style={{ width: '100%' }}
          placeholder="Chọn bác sĩ cùng chi nhánh..."
          value={assignDocId}
          onChange={setAssignDocId}
          options={doctors
            .filter((d) => d.branch_id === assignTarget?.branch_id)
            .map((d) => ({ label: `${d.full_name} — ${d.specialty}`, value: d.id }))}
        />
      </Modal>

      <Drawer
        title={`Lịch sử biến động lịch hẹn — ${histDrawer.code}`}
        width={480}
        open={histDrawer.open}
        onClose={() => setHistDrawer({ open: false, code: '', rows: [] })}
      >
        <Timeline
          items={histDrawer.rows.map((h) => ({
            color: h.action_type === 'CANCEL' || h.action_type === 'NO_SHOW' ? 'red' : 'teal',
            children: (
              <div>
                <strong>{h.action_type}</strong> ·{' '}
                <span style={{ fontSize: 12, color: '#64748b' }}>
                  {dayjs(h.created_at).format('DD/MM/YYYY HH:mm')}
                </span>
                <div>Thực hiện bởi: {h.performed_by_name} ({h.requested_by_type})</div>
                {h.reason && <div style={{ color: '#475569' }}>Lý do: {h.reason}</div>}
              </div>
            ),
          }))}
        />
      </Drawer>
    </div>
  );
};
