import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Modal, Select, Space, Table, Tag, Typography, message } from 'antd';
import { EyeOutlined, MailOutlined, PlayCircleOutlined, RedoOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, getErrMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';

const TYPE_LABELS: Record<string, string> = {
  REQUEST_CREATED: 'Tạo chỉ định tái khám',
  BOOKING_CONFIRMED: 'Xác nhận đặt lịch',
  RESCHEDULED: 'Thông báo đổi lịch',
  CANCELLED: 'Thông báo hủy lịch',
  REMINDER_24H: 'Nhắc lịch hẹn trước 24 giờ',
  REMINDER_3D_BEFORE_DUE: 'Nhắc đặt lịch trước 3 ngày',
  OVERDUE_REMINDER: 'Nhắc tái khám quá hạn',
};

export const NotificationsPage: React.FC = () => {
  const { user } = useAuth();
  const canRun = ['ADMIN', 'BRANCH_MANAGER', 'RECEPTIONIST'].includes(user?.roleCode || '');

  const [rows, setRows] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [runningCron, setRunningCron] = useState(false);
  const [preview, setPreview] = useState<any>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const res = await api.get('/notifications', { params: { status: statusFilter } });
      setRows(res.data);
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [statusFilter]);

  const triggerCron = async () => {
    setRunningCron(true);
    try {
      const res = await api.post('/notifications/run-cron');
      const d = res.data;
      message.success(
        `Đã quét mốc nhắc Email (BR11): +${d.created24h} nhắc 24h, +${d.created3d} nhắc 3 ngày, +${d.createdOverdue} nhắc quá hạn (chống gửi trùng 100%).`,
        5,
      );
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setRunningCron(false);
    }
  };

  const retryOne = async (id: string) => {
    try {
      const res = await api.post(`/notifications/${id}/retry`);
      message.info(`Trạng thái sau khi gửi lại: ${res.data.status}`);
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  return (
    <div>
      <div className="nks-page-header">
        <div>
          <Typography.Title className="nks-page-title">Quản lý Nhắc lịch Tự động qua Email (FR15 — BR11)</Typography.Title>
          <Typography.Text type="secondary">
            Cron Job tự động gửi Email nhắc trước 24 giờ &amp; trước 3 ngày (tối đa 1 lần/mốc) · Không tích hợp SMS/Zalo
          </Typography.Text>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={loadAll}>
            Làm mới
          </Button>
          {canRun && (
            <Button type="primary" icon={<PlayCircleOutlined />} loading={runningCron} onClick={triggerCron}>
              Chạy quét Cron nhắc Email ngay
            </Button>
          )}
        </Space>
      </div>

      <Alert
        type="info"
        showIcon
        icon={<MailOutlined />}
        style={{ marginBottom: 14 }}
        message="Chính sách kênh thông báo (BR11): Chỉ gửi Email tự động qua SMTP (thử lại tối đa 3 lần). Các ca gửi lỗi (FAILED) hiển thị để Lễ tân gọi điện xác nhận thủ công."
      />

      <Card className="nks-card">
        <Space style={{ marginBottom: 14 }}>
          <Select
            allowClear
            placeholder="Lọc trạng thái gửi Email"
            style={{ width: 220 }}
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { label: 'Đã gửi (SENT)', value: 'SENT' },
              { label: 'Đang chờ (PENDING)', value: 'PENDING' },
              { label: 'Gửi lỗi — Cần gọi điện (FAILED)', value: 'FAILED' },
              { label: 'Đã hủy mốc nhắc (CANCELLED)', value: 'CANCELLED' },
            ]}
          />
        </Space>

        <Table
          rowKey="id"
          size="small"
          loading={loading}
          dataSource={rows}
          scroll={{ x: 960 }}
          columns={[
            {
              title: 'Thời gian',
              dataIndex: 'created_at',
              render: (v) => dayjs(v).format('DD/MM/YYYY HH:mm'),
            },
            {
              title: 'Loại thông báo',
              dataIndex: 'notification_type',
              render: (t) => <Tag color="blue">{TYPE_LABELS[t] || t}</Tag>,
            },
            {
              title: 'Bệnh nhân & Email',
              render: (_, r: any) => (
                <div>
                  <strong>{r.patient_name || '—'}</strong> ({r.patient_phone || '—'})
                  <div style={{ fontSize: 12, color: '#64748b' }}>{r.recipient_email}</div>
                </div>
              ),
            },
            { title: 'Mã lịch / YC', render: (_, r: any) => r.appointment_code || r.request_code || '—' },
            {
              title: 'Trạng thái',
              dataIndex: 'status',
              render: (s, r: any) => (
                <div>
                  <Tag color={s === 'SENT' ? 'green' : s === 'FAILED' ? 'red' : s === 'PENDING' ? 'orange' : 'default'}>
                    {s}
                  </Tag>
                  {r.retry_count > 0 && <Tag style={{ fontSize: 10 }}>Thử {r.retry_count}/3</Tag>}
                  {r.error_message && <div style={{ fontSize: 11, color: '#dc2626' }}>{r.error_message}</div>}
                </div>
              ),
            },
            {
              title: 'Thao tác',
              render: (_, r: any) => (
                <Space size={4}>
                  <Button size="small" icon={<EyeOutlined />} onClick={() => setPreview(r)}>
                    Xem Email
                  </Button>
                  {canRun && r.status === 'FAILED' && (
                    <Button size="small" icon={<RedoOutlined />} onClick={() => retryOne(r.id)}>
                      Gửi lại
                    </Button>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title={preview?.subject || 'Nội dung Email thông báo'}
        open={!!preview}
        onCancel={() => setPreview(null)}
        footer={<Button onClick={() => setPreview(null)}>Đóng</Button>}
      >
        {preview && (
          <Space direction="vertical" style={{ width: '100%' }}>
            <div>
              <strong>Người nhận:</strong> {preview.recipient_email}
            </div>
            <div>
              <strong>Loại sự kiện:</strong> {TYPE_LABELS[preview.notification_type] || preview.notification_type}
            </div>
            <div style={{ background: '#f8fafc', padding: 14, borderRadius: 8, border: '1px solid #e2e8f0', lineHeight: 1.6 }}>
              {preview.body_preview || 'Không có nội dung xem trước.'}
            </div>
          </Space>
        )}
      </Modal>
    </div>
  );
};
