import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Descriptions,
  Drawer,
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
import { EyeOutlined, PlusOutlined, ReloadOutlined, UserAddOutlined } from '@ant-design/icons';
import { api, getErrMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';

export const PatientsPage: React.FC = () => {
  const { user } = useAuth();
  const canEdit = user?.roleCode === 'RECEPTIONIST' || user?.roleCode === 'ADMIN';

  const [patients, setPatients] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [detailDrawer, setDetailDrawer] = useState<{ open: boolean; data: any }>({ open: false, data: null });
  const [form] = Form.useForm();

  const loadAll = async (q = search) => {
    setLoading(true);
    try {
      const [pRes, bRes] = await Promise.all([
        api.get('/patients', { params: q ? { search: q } : {} }),
        api.get('/branches'),
      ]);
      setPatients(pRes.data);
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

  const openDetail = async (id: string) => {
    try {
      const res = await api.get(`/patients/${id}`);
      setDetailDrawer({ open: true, data: res.data });
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const handleSave = async (vals: any) => {
    try {
      if (editing) {
        const res = await api.patch(`/patients/${editing.id}`, vals);
        if (res.data.warning) message.warning(res.data.warning);
        else message.success('Cập nhật hồ sơ bệnh nhân thành công!');
      } else {
        const res = await api.post('/patients', vals);
        if (res.data.warning) message.warning(res.data.warning);
        else message.success('Tạo hồ sơ bệnh nhân thành công!');
      }
      setModalOpen(false);
      setEditing(null);
      form.resetFields();
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const provisionAccount = async (pat: any) => {
    try {
      const email = pat.email || `${pat.phone}@patient.nhakhoasing.vn`;
      await api.post('/users', {
        fullName: pat.full_name,
        email,
        phone: pat.phone,
        roleCode: 'PATIENT',
        patientId: pat.id,
      });
      message.success(`Đã cấp tài khoản Web (${email} / Sing@2026) cho bệnh nhân ${pat.full_name}!`);
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  return (
    <div>
      <div className="nks-page-header">
        <div>
          <Typography.Title className="nks-page-title">Quản lý Hồ sơ Bệnh nhân (FR08)</Typography.Title>
          <Typography.Text type="secondary">
            Lưu trữ thông tin hành chính cơ bản, cách ly dữ liệu PII theo chi nhánh (BR01) và xem lịch sử tái khám
          </Typography.Text>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={() => loadAll()}>
            Làm mới
          </Button>
          {canEdit && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditing(null);
                form.resetFields();
                form.setFieldsValue({ branchId: user?.branchId || undefined, createWebAccount: true });
                setModalOpen(true);
              }}
            >
              Thêm bệnh nhân
            </Button>
          )}
        </Space>
      </div>

      <Card className="nks-card">
        <Input.Search
          placeholder="Tìm theo Họ tên, SĐT, Mã bệnh nhân hoặc Email..."
          allowClear
          style={{ maxWidth: 380, marginBottom: 14 }}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onSearch={(v) => loadAll(v)}
        />

        <Table
          rowKey="id"
          size="small"
          loading={loading}
          dataSource={patients}
          scroll={{ x: 920 }}
          columns={[
            { title: 'Mã BN', dataIndex: 'patient_code', render: (v) => <Tag color="blue">{v}</Tag> },
            { title: 'Họ và tên', dataIndex: 'full_name', render: (v) => <strong>{v}</strong> },
            { title: 'SĐT', dataIndex: 'phone' },
            {
              title: 'Email nhận nhắc lịch',
              dataIndex: 'email',
              render: (v) => v || <Tag color="orange">Thiếu Email (BR11)</Tag>,
            },
            { title: 'Chi nhánh', dataIndex: 'branch_code' },
            {
              title: 'Tài khoản Web',
              dataIndex: 'account_email',
              render: (v, r: any) =>
                v ? (
                  <Tag color="green">Đã có TK</Tag>
                ) : canEdit ? (
                  <Button size="small" icon={<UserAddOutlined />} onClick={() => provisionAccount(r)}>
                    Cấp TK
                  </Button>
                ) : (
                  <Tag>Chưa có</Tag>
                ),
            },
            { title: 'YC / Lịch', render: (_, r: any) => `${r.total_requests} YC · ${r.total_appointments} lịch` },
            {
              title: 'Thao tác',
              render: (_, r: any) => (
                <Space size={4}>
                  <Button size="small" icon={<EyeOutlined />} onClick={() => openDetail(r.id)}>
                    Lịch sử
                  </Button>
                  {canEdit && (
                    <Button
                      size="small"
                      onClick={() => {
                        setEditing(r);
                        form.setFieldsValue({
                          fullName: r.full_name,
                          phone: r.phone,
                          email: r.email,
                          dateOfBirth: r.dob_str,
                          gender: r.gender,
                          address: r.address,
                        });
                        setModalOpen(true);
                      }}
                    >
                      Sửa
                    </Button>
                  )}
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title={editing ? 'Cập nhật hồ sơ bệnh nhân' : 'Thêm hồ sơ bệnh nhân mới (FR08)'}
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        okText="Lưu hồ sơ"
      >
        <Form form={form} layout="vertical" onFinish={handleSave}>
          {!editing && user?.roleCode === 'ADMIN' && (
            <Form.Item label="Chi nhánh quản lý" name="branchId" rules={[{ required: true }]}>
              <Select options={branches.map((b) => ({ label: b.name, value: b.id }))} />
            </Form.Item>
          )}
          <Form.Item label="Họ và tên" name="fullName" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Số điện thoại" name="phone" rules={[{ required: true }]}>
            <Input placeholder="09xxxxxxxx" />
          </Form.Item>
          <Form.Item label="Email (nhận thông báo & nhắc lịch tự động — BR11)" name="email">
            <Input placeholder="Để trống hệ thống sẽ cảnh báo thiếu Email" />
          </Form.Item>
          <Space style={{ width: '100%' }}>
            <Form.Item label="Ngày sinh (YYYY-MM-DD)" name="dateOfBirth">
              <Input placeholder="1995-08-20" />
            </Form.Item>
            <Form.Item label="Giới tính" name="gender">
              <Select
                style={{ width: 140 }}
                allowClear
                options={[
                  { label: 'Nam', value: 'MALE' },
                  { label: 'Nữ', value: 'FEMALE' },
                  { label: 'Khác', value: 'OTHER' },
                ]}
              />
            </Form.Item>
          </Space>
          <Form.Item label="Địa chỉ" name="address">
            <Input />
          </Form.Item>
          {!editing && (
            <Form.Item name="createWebAccount" valuePropName="checked">
              <Checkbox>Khởi tạo luôn tài khoản cổng Website cho bệnh nhân (Mật khẩu: Sing@2026)</Checkbox>
            </Form.Item>
          )}
        </Form>
      </Modal>

      <Drawer
        title={`Chi tiết hồ sơ & Lịch sử tái khám — ${detailDrawer.data?.patient?.full_name || ''}`}
        width={680}
        open={detailDrawer.open}
        onClose={() => setDetailDrawer({ open: false, data: null })}
      >
        {detailDrawer.data && (
          <Space direction="vertical" style={{ width: '100%' }} size={16}>
            {!detailDrawer.data.patient.email && (
              <Alert
                type="warning"
                showIcon
                message="Bệnh nhân chưa có Email — không nhận được Email nhắc tự động (BR11)."
              />
            )}
            <Descriptions bordered size="small" column={2}>
              <Descriptions.Item label="Mã BN">{detailDrawer.data.patient.patient_code}</Descriptions.Item>
              <Descriptions.Item label="Chi nhánh">{detailDrawer.data.patient.branch_name}</Descriptions.Item>
              <Descriptions.Item label="SĐT">{detailDrawer.data.patient.phone}</Descriptions.Item>
              <Descriptions.Item label="Email">{detailDrawer.data.patient.email || '—'}</Descriptions.Item>
              <Descriptions.Item label="Ngày sinh">{detailDrawer.data.patient.dob_str || '—'}</Descriptions.Item>
              <Descriptions.Item label="Địa chỉ">{detailDrawer.data.patient.address || '—'}</Descriptions.Item>
            </Descriptions>

            <Typography.Title level={5} style={{ marginBottom: 4 }}>
              Chỉ định tái khám ({detailDrawer.data.requests.length})
            </Typography.Title>
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={detailDrawer.data.requests}
              columns={[
                { title: 'Mã YC', dataIndex: 'request_code' },
                { title: 'Dịch vụ', dataIndex: 'service_name' },
                { title: 'Bác sĩ', dataIndex: 'doctor_name' },
                { title: 'Ngày dự kiến', dataIndex: 'expected_date_str' },
                { title: 'Trạng thái', dataIndex: 'status', render: (s) => <Tag>{s}</Tag> },
              ]}
            />

            <Typography.Title level={5} style={{ marginBottom: 4 }}>
              Lịch sử lịch hẹn ({detailDrawer.data.appointments.length})
            </Typography.Title>
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={detailDrawer.data.appointments}
              columns={[
                { title: 'Mã lịch', dataIndex: 'appointment_code' },
                { title: 'Ngày / Giờ', render: (_, r: any) => `${r.appointment_date_str} ${r.start_time_str}` },
                { title: 'Chi nhánh', dataIndex: 'branch_name' },
                { title: 'Bác sĩ', dataIndex: 'doctor_name', render: (v) => v || 'Chưa gán' },
                { title: 'Trạng thái', dataIndex: 'status', render: (s) => <Tag>{s}</Tag> },
              ]}
            />
          </Space>
        )}
      </Drawer>
    </div>
  );
};
