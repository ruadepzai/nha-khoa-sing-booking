import React, { useEffect, useState } from 'react';
import {
  Button,
  Card,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import { CalendarOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, getErrMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { SlotPickerModal } from '../components/SlotPickerModal';

export const REQ_STATUS_META: Record<string, { label: string; color: string }> = {
  NEW: { label: 'Mới tạo', color: 'default' },
  IN_PROGRESS: { label: 'Đang xử lý', color: 'processing' },
  SCHEDULED: { label: 'Đã đặt lịch', color: 'cyan' },
  COMPLETED: { label: 'Hoàn thành', color: 'green' },
  REJECTED: { label: 'Từ chối', color: 'volcano' },
  CANCELLED: { label: 'Đã hủy', color: 'red' },
};

export const RequestsPage: React.FC = () => {
  const { user } = useAuth();
  const canCreate = user?.roleCode === 'DOCTOR' || user?.roleCode === 'ADMIN';
  const canBook = ['RECEPTIONIST', 'DOCTOR', 'ADMIN'].includes(user?.roleCode || '');

  const [requests, setRequests] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const [statusFilter, setStatusFilter] = useState<string | undefined>();
  const [onlySupport, setOnlySupport] = useState(false);
  const [search, setSearch] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [bookingReq, setBookingReq] = useState<any>(null);
  const [form] = Form.useForm();

  const loadAll = async () => {
    setLoading(true);
    try {
      const [rRes, pRes, sRes, dRes] = await Promise.all([
        api.get('/followup-requests', {
          params: {
            status: statusFilter,
            onlyNeedsSupport: onlySupport || undefined,
            search: search || undefined,
          },
        }),
        api.get('/patients'),
        api.get('/services', { params: { onlyActive: true } }),
        api.get('/doctors', { params: { status: 'ACTIVE' } }),
      ]);
      setRequests(rRes.data);
      setPatients(pRes.data);
      setServices(sRes.data);
      setDoctors(dRes.data);
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [statusFilter, onlySupport]);

  const handleCreate = async (vals: any) => {
    try {
      const payload = {
        patientId: vals.patientId,
        serviceId: vals.serviceId,
        doctorId: user?.roleCode === 'DOCTOR' ? user.doctorId : vals.doctorId,
        expectedDate: dayjs(vals.expectedDate).format('YYYY-MM-DD'),
        allowedOffsetDays: vals.allowedOffsetDays ?? 3,
        clinicalNote: vals.clinicalNote,
      };
      const res = await api.post('/followup-requests', payload);
      if (res.data.warning) {
        message.warning(res.data.warning, 6);
      } else {
        message.success(
          `Đã tạo chỉ định tái khám ${res.data.request.request_code}!` +
            (res.data.autoCreatedWebAccount ? ' (Hệ thống tự khởi tạo tài khoản Web cho bệnh nhân)' : ''),
        );
      }
      setCreateOpen(false);
      form.resetFields();
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const cancelReq = async (id: string) => {
    try {
      await api.patch(`/followup-requests/${id}`, { status: 'CANCELLED' });
      message.success('Đã hủy yêu cầu tái khám.');
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  return (
    <div>
      <div className="nks-page-header">
        <div>
          <Typography.Title className="nks-page-title">Quản lý Yêu cầu Tái khám (FR09 — QT01)</Typography.Title>
          <Typography.Text type="secondary">
            Chỉ định tái khám của bác sĩ (BR05, BR08) · Tự động khởi tạo tài khoản Web bệnh nhân & gửi Email nhắc 3 ngày (BR11)
          </Typography.Text>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={loadAll}>
            Làm mới
          </Button>
          {canCreate && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                form.setFieldsValue({
                  expectedDate: dayjs().add(5, 'day'),
                  allowedOffsetDays: 3,
                });
                setCreateOpen(true);
              }}
            >
              Tạo chỉ định tái khám
            </Button>
          )}
        </Space>
      </div>

      <Card className="nks-card">
        <Space style={{ marginBottom: 14 }} wrap>
          <Input.Search
            placeholder="Tìm mã yêu cầu, tên/SĐT bệnh nhân..."
            allowClear
            style={{ width: 270 }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onSearch={loadAll}
          />
          <Select
            allowClear
            placeholder="Lọc trạng thái (BR08)"
            style={{ width: 180 }}
            value={statusFilter}
            onChange={setStatusFilter}
            options={Object.entries(REQ_STATUS_META).map(([k, v]) => ({ label: v.label, value: k }))}
          />
          <Space size={6}>
            <Switch checked={onlySupport} onChange={setOnlySupport} />
            <span style={{ fontSize: 13 }}>Chỉ hiện yêu cầu ưu tiên lễ tân hỗ trợ</span>
          </Space>
        </Space>

        <Table
          rowKey="id"
          size="small"
          loading={loading}
          dataSource={requests}
          scroll={{ x: 1050 }}
          columns={[
            {
              title: 'Mã yêu cầu',
              dataIndex: 'request_code',
              render: (v, r: any) => (
                <div>
                  <strong>{v}</strong>
                  {r.needs_reception_support && (
                    <div>
                      <Tag color="volcano" style={{ fontSize: 10 }}>
                        Cần lễ tân hỗ trợ
                      </Tag>
                    </div>
                  )}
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
            { title: 'Dịch vụ tái khám', dataIndex: 'service_name' },
            { title: 'Bác sĩ chỉ định', dataIndex: 'doctor_name' },
            { title: 'Chi nhánh', dataIndex: 'branch_code' },
            {
              title: 'Ngày dự kiến',
              dataIndex: 'expected_date_str',
              render: (v, r: any) => (
                <div>
                  <strong>{v}</strong> (±{r.allowed_offset_days} ngày)
                  {r.is_overdue && (
                    <div>
                      <Tag color="red" style={{ fontSize: 10 }}>
                        Quá hạn (BR10)
                      </Tag>
                    </div>
                  )}
                </div>
              ),
            },
            {
              title: 'Trạng thái (BR08)',
              dataIndex: 'status',
              render: (s, r: any) => {
                const m = REQ_STATUS_META[s] || { label: s, color: 'default' };
                return (
                  <div>
                    <Tag color={m.color}>{m.label}</Tag>
                    {r.active_appointment_code && (
                      <div style={{ fontSize: 11, color: '#0b6e78' }}>{r.active_appointment_code}</div>
                    )}
                  </div>
                );
              },
            },
            {
              title: 'Thao tác',
              render: (_, r: any) => (
                <Space size={4}>
                  {canBook && r.status === 'IN_PROGRESS' && (
                    <Button
                      size="small"
                      type="primary"
                      icon={<CalendarOutlined />}
                      onClick={() => setBookingReq(r)}
                    >
                      Đặt lịch
                    </Button>
                  )}
                  {canCreate &&
                    r.status === 'IN_PROGRESS' &&
                    (user?.roleCode === 'ADMIN' || r.doctor_id === user?.doctorId) && (
                      <Popconfirm title="Hủy yêu cầu tái khám này?" onConfirm={() => cancelReq(r.id)}>
                        <Button size="small" danger>
                          Hủy YC
                        </Button>
                      </Popconfirm>
                    )}
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title="Tạo chỉ định / Yêu cầu tái khám mới (FR09 — BR05)"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={() => form.submit()}
        okText="Lưu chỉ định"
      >
        <Form form={form} layout="vertical" onFinish={handleCreate}>
          <Form.Item label="Chọn bệnh nhân (thuộc chi nhánh)" name="patientId" rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              options={patients.map((p) => ({
                label: `${p.full_name} — ${p.phone} (${p.patient_code})`,
                value: p.id,
              }))}
            />
          </Form.Item>
          {user?.roleCode === 'ADMIN' && (
            <Form.Item label="Bác sĩ chỉ định" name="doctorId" rules={[{ required: true }]}>
              <Select options={doctors.map((d) => ({ label: `${d.full_name} (${d.branch_code})`, value: d.id }))} />
            </Form.Item>
          )}
          <Form.Item label="Dịch vụ tái khám (BR02)" name="serviceId" rules={[{ required: true }]}>
            <Select options={services.map((s) => ({ label: `${s.name} (${s.default_duration_min}p)`, value: s.id }))} />
          </Form.Item>
          <Space style={{ width: '100%' }}>
            <Form.Item
              label="Ngày tái khám dự kiến (> hôm nay — BR05)"
              name="expectedDate"
              rules={[{ required: true }]}
            >
              <DatePicker
                format="YYYY-MM-DD"
                disabledDate={(c) => c && c <= dayjs().endOf('day')}
              />
            </Form.Item>
            <Form.Item label="Khoảng lệch (± ngày)" name="allowedOffsetDays">
              <InputNumber min={0} max={30} />
            </Form.Item>
          </Space>
          <Form.Item label="Ghi chú chuyên môn" name="clinicalNote">
            <Input.TextArea rows={3} placeholder="VD: Kiểm tra lực kéo niềng răng, chụp phim kiểm tra trụ Implant..." />
          </Form.Item>
        </Form>
      </Modal>

      <SlotPickerModal
        open={!!bookingReq}
        mode="book"
        title={`Đặt lịch tái khám cho ${bookingReq?.patient_name || ''} (${bookingReq?.request_code || ''})`}
        requestId={bookingReq?.id}
        defaultBranchId={bookingReq?.branch_id}
        defaultDoctorId={bookingReq?.doctor_id}
        defaultDate={
          bookingReq?.expected_date_str && bookingReq.expected_date_str >= dayjs().format('YYYY-MM-DD')
            ? bookingReq.expected_date_str
            : dayjs().format('YYYY-MM-DD')
        }
        onCancel={() => setBookingReq(null)}
        onSuccess={() => {
          setBookingReq(null);
          loadAll();
        }}
      />
    </div>
  );
};
