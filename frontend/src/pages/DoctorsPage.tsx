import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import { CalendarOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, getErrMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';

export const DoctorsPage: React.FC = () => {
  const { user } = useAuth();
  const canManageDoctors = user?.roleCode === 'ADMIN' || user?.roleCode === 'BRANCH_MANAGER';
  const canEditSchedule = canManageDoctors || user?.roleCode === 'DOCTOR';

  const [doctors, setDoctors] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const [docModal, setDocModal] = useState(false);
  const [schedModal, setSchedModal] = useState(false);
  const [conflictWarn, setConflictWarn] = useState<{ msg: string; items: any[] } | null>(null);
  const [docForm] = Form.useForm();
  const [schedForm] = Form.useForm();
  const isDayOffWatch = Form.useWatch('isDayOff', schedForm);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [dRes, scRes, bRes] = await Promise.all([
        api.get('/doctors', { params: user?.roleCode === 'BRANCH_MANAGER' ? { branchId: user.branchId } : {} }),
        api.get('/doctor-schedules'),
        api.get('/branches'),
      ]);
      setDoctors(dRes.data);
      setSchedules(scRes.data);
      setBranches(bRes.data);
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreateDoctor = async (vals: any) => {
    try {
      await api.post('/doctors', vals);
      message.success('Đã thêm hồ sơ bác sĩ và tài khoản đăng nhập thành công!');
      setDocModal(false);
      docForm.resetFields();
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const toggleDoctor = async (rec: any) => {
    const nextStatus = rec.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      const res = await api.patch(`/doctors/${rec.id}`, { status: nextStatus });
      if (res.data.warning) message.warning(res.data.warning);
      else message.success('Đã cập nhật trạng thái công tác bác sĩ.');
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const handleSaveSchedule = async (vals: any) => {
    try {
      const payload = {
        doctorId: user?.roleCode === 'DOCTOR' ? user.doctorId : vals.doctorId,
        workDate: dayjs(vals.workDate).format('YYYY-MM-DD'),
        isDayOff: Boolean(vals.isDayOff),
        startTime: vals.isDayOff ? null : vals.startTime || '08:00',
        endTime: vals.isDayOff ? null : vals.endTime || '18:30',
        note: vals.note,
      };
      const res = await api.post('/doctor-schedules', payload);
      if (res.data.warning) {
        setConflictWarn({ msg: res.data.warning, items: res.data.affectedAppointments || [] });
      } else {
        setConflictWarn(null);
      }
      message.success('Đã lưu lịch làm việc / ngày nghỉ bác sĩ!');
      setSchedModal(false);
      schedForm.resetFields();
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  return (
    <div>
      <div className="nks-page-header">
        <div>
          <Typography.Title className="nks-page-title">Bác sĩ & Lịch làm việc (FR06, FR07)</Typography.Title>
          <Typography.Text type="secondary">
            Mỗi bác sĩ thuộc duy nhất 01 chi nhánh (BR01) · Cảnh báo tự động nếu ngày nghỉ trùng lịch hẹn đã đặt (BR06)
          </Typography.Text>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={loadAll}>
            Làm mới
          </Button>
          {canEditSchedule && (
            <Button
              type="primary"
              icon={<CalendarOutlined />}
              onClick={() => {
                schedForm.setFieldsValue({
                  doctorId: user?.roleCode === 'DOCTOR' ? user.doctorId : undefined,
                  workDate: dayjs().add(1, 'day'),
                  isDayOff: false,
                  startTime: '08:00',
                  endTime: '18:30',
                });
                setSchedModal(true);
              }}
            >
              {user?.roleCode === 'DOCTOR' ? 'Đăng ký ngày nghỉ' : 'Thiết lập lịch / Ngày nghỉ'}
            </Button>
          )}
          {canManageDoctors && (
            <Button
              icon={<PlusOutlined />}
              onClick={() => {
                docForm.setFieldsValue({ branchId: user?.branchId || undefined });
                setDocModal(true);
              }}
            >
              Thêm bác sĩ
            </Button>
          )}
        </Space>
      </div>

      {conflictWarn && (
        <Alert
          type="warning"
          showIcon
          closable
          onClose={() => setConflictWarn(null)}
          style={{ marginBottom: 16 }}
          message={conflictWarn.msg}
          description={
            conflictWarn.items.length > 0 && (
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {conflictWarn.items.map((a) => (
                  <li key={a.id}>
                    <strong>{a.appointment_code}</strong> — {a.patient_name} ({a.patient_phone}) lúc{' '}
                    {String(a.start_time).slice(0, 5)} ngày {a.appointment_date}
                  </li>
                ))}
              </ul>
            )
          }
        />
      )}

      <Card className="nks-card">
        <Tabs
          items={[
            {
              key: 'schedules',
              label: `Lịch làm việc & Ngày nghỉ (${schedules.length})`,
              children: (
                <Table
                  rowKey="id"
                  size="small"
                  loading={loading}
                  dataSource={schedules}
                  pagination={{ pageSize: 12 }}
                  scroll={{ x: 750 }}
                  columns={[
                    { title: 'Ngày', dataIndex: 'work_date_str', render: (v) => <strong>{v}</strong> },
                    { title: 'Bác sĩ', dataIndex: 'doctor_name' },
                    { title: 'Chuyên khoa', dataIndex: 'specialty' },
                    { title: 'Chi nhánh', dataIndex: 'branch_name' },
                    {
                      title: 'Trạng thái / Ca làm',
                      render: (_, r: any) =>
                        r.is_day_off ? (
                          <Tag color="red">NGHỈ PHÉP / BẬN</Tag>
                        ) : (
                          <Tag color="green">
                            {String(r.start_time).slice(0, 5)} – {String(r.end_time).slice(0, 5)}
                          </Tag>
                        ),
                    },
                    { title: 'Ghi chú', dataIndex: 'note' },
                  ]}
                />
              ),
            },
            {
              key: 'doctors',
              label: `Danh sách Bác sĩ (${doctors.length})`,
              children: (
                <Table
                  rowKey="id"
                  size="small"
                  loading={loading}
                  dataSource={doctors}
                  pagination={false}
                  scroll={{ x: 750 }}
                  columns={[
                    { title: 'Bác sĩ', dataIndex: 'full_name', render: (v) => <strong>{v}</strong> },
                    { title: 'Chuyên khoa', dataIndex: 'specialty' },
                    { title: 'Số CCHN', dataIndex: 'license_number' },
                    { title: 'Chi nhánh công tác (BR01)', dataIndex: 'branch_name' },
                    { title: 'Email / SĐT', render: (_, r: any) => `${r.email} · ${r.phone}` },
                    {
                      title: 'Trạng thái',
                      dataIndex: 'status',
                      render: (s) => <Tag color={s === 'ACTIVE' ? 'green' : 'default'}>{s === 'ACTIVE' ? 'Đang công tác' : 'Ngừng'}</Tag>,
                    },
                    ...(canManageDoctors
                      ? [
                          {
                            title: 'Thao tác',
                            render: (_: any, r: any) => (
                              <Popconfirm title="Đổi trạng thái công tác bác sĩ (BR03)?" onConfirm={() => toggleDoctor(r)}>
                                <Button size="small" danger={r.status === 'ACTIVE'}>
                                  {r.status === 'ACTIVE' ? 'Ngừng công tác' : 'Kích hoạt'}
                                </Button>
                              </Popconfirm>
                            ),
                          },
                        ]
                      : []),
                  ]}
                />
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title="Thêm hồ sơ Bác sĩ mới (FR06)"
        open={docModal}
        onCancel={() => setDocModal(false)}
        onOk={() => docForm.submit()}
        okText="Tạo hồ sơ"
      >
        <Form form={docForm} layout="vertical" onFinish={handleCreateDoctor}>
          <Form.Item label="Họ và tên bác sĩ" name="fullName" rules={[{ required: true }]}>
            <Input placeholder="VD: BS. Nguyễn Văn A" />
          </Form.Item>
          <Form.Item label="Email đăng nhập" name="email" rules={[{ required: true, type: 'email' }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Số điện thoại" name="phone" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Chi nhánh công tác (BR01)" name="branchId" rules={[{ required: true }]}>
            <Select
              disabled={user?.roleCode === 'BRANCH_MANAGER'}
              options={branches.map((b) => ({ label: b.name, value: b.id }))}
            />
          </Form.Item>
          <Form.Item label="Chuyên khoa" name="specialty" rules={[{ required: true }]}>
            <Input placeholder="VD: Chỉnh nha – Niềng răng" />
          </Form.Item>
          <Form.Item label="Số chứng chỉ hành nghề" name="licenseNumber">
            <Input placeholder="VD: CCHN-HN-00501" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Cấu hình Lịch làm việc / Đăng ký Ngày nghỉ (FR07)"
        open={schedModal}
        onCancel={() => setSchedModal(false)}
        onOk={() => schedForm.submit()}
        okText="Lưu lịch"
      >
        <Form form={schedForm} layout="vertical" onFinish={handleSaveSchedule}>
          {user?.roleCode !== 'DOCTOR' && (
            <Form.Item label="Chọn bác sĩ" name="doctorId" rules={[{ required: true }]}>
              <Select
                options={doctors
                  .filter((d) => d.status === 'ACTIVE')
                  .map((d) => ({ label: `${d.full_name} — ${d.branch_code}`, value: d.id }))}
              />
            </Form.Item>
          )}
          <Form.Item label="Ngày áp dụng" name="workDate" rules={[{ required: true }]}>
            <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" />
          </Form.Item>
          <Form.Item label="Đánh dấu là Ngày nghỉ phép / Bận đột xuất" name="isDayOff" valuePropName="checked">
            <Switch checkedChildren="Nghỉ phép" unCheckedChildren="Làm việc" />
          </Form.Item>
          {!isDayOffWatch && (
            <Space>
              <Form.Item label="Giờ bắt đầu ca" name="startTime">
                <Input placeholder="08:00" />
              </Form.Item>
              <Form.Item label="Giờ kết thúc ca" name="endTime">
                <Input placeholder="18:30" />
              </Form.Item>
            </Space>
          )}
          <Form.Item label="Ghi chú / Lý do nghỉ" name="note">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
