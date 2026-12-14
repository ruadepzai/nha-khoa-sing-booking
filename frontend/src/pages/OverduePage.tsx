import React, { useEffect, useState } from 'react';
import {
  Button,
  Card,
  DatePicker,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import { CalendarOutlined, PhoneOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, getErrMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { SlotPickerModal } from '../components/SlotPickerModal';

const CALL_RESULT_LABELS: Record<string, { label: string; color: string }> = {
  CONNECTED_BOOKED: { label: 'Đã nghe máy — Chốt lịch', color: 'green' },
  CONNECTED_LATER: { label: 'Đã nghe máy — Hẹn đặt sau', color: 'blue' },
  NO_ANSWER: { label: 'Không nghe máy', color: 'orange' },
  WRONG_NUMBER: { label: 'Sai số / Thuê bao', color: 'red' },
  NOTIFIED: { label: 'Đã nhắc lịch thành công', color: 'cyan' },
};

export const OverduePage: React.FC = () => {
  const { user } = useAuth();
  const canCallOrBook = ['RECEPTIONIST', 'BRANCH_MANAGER', 'ADMIN'].includes(user?.roleCode || '');

  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [callTarget, setCallTarget] = useState<any>(null);
  const [bookTarget, setBookTarget] = useState<any>(null);
  const [form] = Form.useForm();

  const loadAll = async () => {
    setLoading(true);
    try {
      const res = await api.get('/overdue');
      setRows(res.data);
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleLogCall = async (vals: any) => {
    try {
      await api.post('/overdue/call-logs', {
        requestId: callTarget.id,
        callResult: vals.callResult,
        nextFollowupDate: vals.nextFollowupDate ? dayjs(vals.nextFollowupDate).format('YYYY-MM-DD') : null,
        note: vals.note,
      });
      message.success('Đã ghi nhận kết quả gọi điện thủ công!');
      setCallTarget(null);
      form.resetFields();
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  return (
    <div>
      <div className="nks-page-header">
        <div>
          <Typography.Title className="nks-page-title">Theo dõi Bệnh nhân Quá hạn Tái khám (FR14 — BR10)</Typography.Title>
          <Typography.Text type="secondary">
            Tự động nhận diện các yêu cầu đã qua ngày dự kiến hoặc có lịch Không đến · Hỗ trợ gọi điện thủ công tối đa 3 lần (không SMS/Zalo)
          </Typography.Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={loadAll} loading={loading}>
          Làm mới
        </Button>
      </div>

      <Card className="nks-card">
        <Table
          rowKey="id"
          size="small"
          loading={loading}
          dataSource={rows}
          scroll={{ x: 1000 }}
          expandable={{
            expandedRowRender: (rec: any) =>
              rec.call_logs?.length > 0 ? (
                <div style={{ paddingLeft: 12 }}>
                  <strong>Lịch sử gọi điện thủ công ({rec.call_logs.length}/3):</strong>
                  {rec.call_logs.map((cl: any) => {
                    const meta = CALL_RESULT_LABELS[cl.call_result] || { label: cl.call_result, color: 'default' };
                    return (
                      <div key={cl.id} style={{ marginTop: 6, fontSize: 12.5 }}>
                        <Tag color="blue">Lần {cl.attempt_no}</Tag>
                        <Tag color={meta.color}>{meta.label}</Tag>
                        <span>
                          {dayjs(cl.called_at).format('DD/MM/YYYY HH:mm')} ({cl.caller_name}): {cl.note || '—'}
                          {cl.next_followup_date ? ` · Hẹn gọi lại: ${cl.next_followup_date}` : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <Typography.Text type="secondary">Chưa có lịch sử gọi điện liên hệ lại.</Typography.Text>
              ),
          }}
          columns={[
            { title: 'Mã YC', dataIndex: 'request_code', render: (v) => <strong>{v}</strong> },
            {
              title: 'Quá hạn',
              dataIndex: 'overdue_days',
              render: (d) => <Tag color="red">Quá {d} ngày</Tag>,
            },
            {
              title: 'Bệnh nhân',
              render: (_, r: any) => (
                <div>
                  <strong>{r.patient_name}</strong>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    {r.patient_phone} {!r.patient_email && <Tag color="orange" style={{ fontSize: 10 }}>Thiếu Email</Tag>}
                  </div>
                </div>
              ),
            },
            { title: 'Dịch vụ', dataIndex: 'service_name' },
            { title: 'Bác sĩ', dataIndex: 'doctor_name' },
            { title: 'Chi nhánh', dataIndex: 'branch_code' },
            { title: 'Ngày dự kiến', dataIndex: 'expected_date_str' },
            {
              title: 'Số lần gọi',
              dataIndex: 'call_attempts',
              render: (c) => <Tag color={c >= 3 ? 'volcano' : 'blue'}>{c} / 3 lần</Tag>,
            },
            ...(canCallOrBook
              ? [
                  {
                    title: 'Thao tác',
                    render: (_: any, r: any) => (
                      <Space size={4}>
                        <Button
                          size="small"
                          icon={<PhoneOutlined />}
                          disabled={r.call_attempts >= 3}
                          onClick={() => {
                            setCallTarget(r);
                            form.setFieldsValue({ nextFollowupDate: dayjs().add(2, 'day') });
                          }}
                        >
                          Ghi cuộc gọi
                        </Button>
                        <Button size="small" type="primary" icon={<CalendarOutlined />} onClick={() => setBookTarget(r)}>
                          Đặt lại lịch
                        </Button>
                      </Space>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Card>

      <Modal
        title={`Ghi nhận kết quả gọi điện — ${callTarget?.patient_name || ''} (${callTarget?.patient_phone || ''})`}
        open={!!callTarget}
        onCancel={() => setCallTarget(null)}
        onOk={() => form.submit()}
        okText="Lưu nhật ký gọi"
      >
        <Form form={form} layout="vertical" onFinish={handleLogCall}>
          <Form.Item label="Kết quả cuộc gọi" name="callResult" rules={[{ required: true }]}>
            <Select options={Object.entries(CALL_RESULT_LABELS).map(([k, v]) => ({ label: v.label, value: k }))} />
          </Form.Item>
          <Form.Item label="Ngày dự kiến gọi lại (nếu chưa chốt lịch)" name="nextFollowupDate">
            <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" />
          </Form.Item>
          <Form.Item label="Nội dung trao đổi" name="note">
            <Input.TextArea rows={3} placeholder="VD: Bệnh nhân hẹn cuối tuần sẽ sắp xếp thời gian..." />
          </Form.Item>
        </Form>
      </Modal>

      <SlotPickerModal
        open={!!bookTarget}
        mode="book"
        title={`Đặt lại lịch tái khám cho ${bookTarget?.patient_name || ''}`}
        requestId={bookTarget?.id}
        defaultBranchId={bookTarget?.branch_id}
        defaultDoctorId={bookTarget?.doctor_id}
        defaultDate={dayjs().format('YYYY-MM-DD')}
        onCancel={() => setBookTarget(null)}
        onSuccess={() => {
          setBookTarget(null);
          loadAll();
        }}
      />
    </div>
  );
};
