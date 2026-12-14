import React, { useEffect, useState } from 'react';
import {
  Button,
  Card,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import { PlusOutlined, ReloadOutlined, UnlockOutlined } from '@ant-design/icons';
import { api, getErrMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { ROLE_COLORS } from '../components/AppLayout';

export const UsersPage: React.FC = () => {
  const { user } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string | undefined>();
  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm();

  const loadAll = async () => {
    setLoading(true);
    try {
      const [uRes, rRes, bRes] = await Promise.all([
        api.get('/users', { params: { search: search || undefined, roleCode: roleFilter } }),
        api.get('/roles'),
        api.get('/branches'),
      ]);
      setUsers(uRes.data);
      setRoles(rRes.data);
      setBranches(bRes.data);
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [roleFilter]);

  const handleCreate = async (vals: any) => {
    try {
      await api.post('/users', vals);
      message.success('Tạo tài khoản mới thành công!');
      setModalOpen(false);
      form.resetFields();
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const toggleStatus = async (rec: any) => {
    const nextStatus = rec.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await api.patch(`/users/${rec.id}`, { status: nextStatus });
      message.success(
        nextStatus === 'INACTIVE'
          ? 'Đã vô hiệu hóa tài khoản và thu hồi toàn bộ phiên đăng nhập (BR03).'
          : 'Đã kích hoạt lại tài khoản.',
      );
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const unlockUser = async (rec: any) => {
    try {
      await api.patch(`/users/${rec.id}`, { unlock: true });
      message.success('Đã mở khóa tài khoản bị khóa tạm thời (BR04).');
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  return (
    <div>
      <div className="nks-page-header">
        <div>
          <Typography.Title className="nks-page-title">Quản lý Tài khoản & Phân quyền RBAC (FR02)</Typography.Title>
          <Typography.Text type="secondary">
            Quản lý 6 vai trò chuẩn, gán chi nhánh trực thuộc (BR01) và vô hiệu hóa thay vì xóa cứng (BR03)
          </Typography.Text>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={loadAll}>
            Làm mới
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>
            Tạo tài khoản mới
          </Button>
        </Space>
      </div>

      <Card className="nks-card">
        <Tabs
          items={[
            {
              key: 'users',
              label: `Danh sách Tài khoản (${users.length})`,
              children: (
                <>
                  <Space style={{ marginBottom: 14 }} wrap>
                    <Input.Search
                      placeholder="Tìm theo tên, email, SĐT..."
                      allowClear
                      style={{ width: 260 }}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      onSearch={loadAll}
                    />
                    <Select
                      allowClear
                      placeholder="Lọc theo vai trò"
                      style={{ width: 200 }}
                      value={roleFilter}
                      onChange={setRoleFilter}
                      options={roles.map((r) => ({ label: r.name, value: r.code }))}
                    />
                  </Space>

                  <Table
                    rowKey="id"
                    size="small"
                    loading={loading}
                    dataSource={users}
                    scroll={{ x: 850 }}
                    columns={[
                      { title: 'Họ và tên', dataIndex: 'full_name', render: (v) => <strong>{v}</strong> },
                      { title: 'Email', dataIndex: 'email' },
                      { title: 'Số điện thoại', dataIndex: 'phone' },
                      {
                        title: 'Vai trò',
                        dataIndex: 'role_code',
                        render: (code, r: any) => <Tag color={(ROLE_COLORS as any)[code] || 'default'}>{r.role_name}</Tag>,
                      },
                      {
                        title: 'Chi nhánh (BR01)',
                        dataIndex: 'branch_name',
                        render: (v) => v || <Tag>Toàn chuỗi / Khách</Tag>,
                      },
                      {
                        title: 'Trạng thái',
                        dataIndex: 'status',
                        render: (s, r: any) => {
                          const locked = r.locked_until && new Date(r.locked_until).getTime() > Date.now();
                          return (
                            <Space size={4}>
                              <Tag color={s === 'ACTIVE' ? 'green' : 'default'}>
                                {s === 'ACTIVE' ? 'Hoạt động' : 'Vô hiệu hóa'}
                              </Tag>
                              {locked && <Tag color="red">Khóa 15p (BR04)</Tag>}
                            </Space>
                          );
                        },
                      },
                      {
                        title: 'Thao tác',
                        render: (_, r: any) => {
                          const locked = r.locked_until && new Date(r.locked_until).getTime() > Date.now();
                          return (
                            <Space size={4}>
                              {locked && (
                                <Button size="small" icon={<UnlockOutlined />} onClick={() => unlockUser(r)}>
                                  Mở khóa
                                </Button>
                              )}
                              <Popconfirm
                                title={r.status === 'ACTIVE' ? 'Vô hiệu hóa tài khoản này (BR03)?' : 'Kích hoạt lại tài khoản?'}
                                onConfirm={() => toggleStatus(r)}
                              >
                                <Button size="small" danger={r.status === 'ACTIVE'}>
                                  {r.status === 'ACTIVE' ? 'Vô hiệu hóa' : 'Kích hoạt'}
                                </Button>
                              </Popconfirm>
                            </Space>
                          );
                        },
                      },
                    ]}
                  />
                </>
              ),
            },
            {
              key: 'roles',
              label: `Ma trận 6 Vai trò & Quyền hạn`,
              children: (
                <Table
                  rowKey="id"
                  size="small"
                  pagination={false}
                  dataSource={roles}
                  columns={[
                    {
                      title: 'Vai trò',
                      dataIndex: 'name',
                      width: 190,
                      render: (v, r: any) => <Tag color={(ROLE_COLORS as any)[r.code]}>{v}</Tag>,
                    },
                    { title: 'Mô tả phạm vi', dataIndex: 'description', width: 280 },
                    {
                      title: 'Danh sách quyền (RBAC)',
                      dataIndex: 'permissions',
                      render: (perms: string[]) => (
                        <Space wrap size={[4, 4]}>
                          {(perms || []).map((p) => (
                            <Tag key={p} style={{ fontSize: 11 }}>
                              {p}
                            </Tag>
                          ))}
                        </Space>
                      ),
                    },
                  ]}
                />
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title="Tạo tài khoản người dùng mới (FR02)"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        okText="Tạo tài khoản"
        cancelText="Hủy"
      >
        <Form form={form} layout="vertical" onFinish={handleCreate} initialValues={{ branchId: user?.branchId || undefined }}>
          <Form.Item label="Họ và tên" name="fullName" rules={[{ required: true, message: 'Nhập họ tên' }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Email" name="email" rules={[{ required: true, type: 'email', message: 'Nhập email hợp lệ' }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Số điện thoại" name="phone" rules={[{ required: true, message: 'Nhập SĐT' }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Vai trò (RBAC)" name="roleCode" rules={[{ required: true, message: 'Chọn vai trò' }]}>
            <Select
              options={roles
                .filter((r) => user?.roleCode === 'ADMIN' || !['ADMIN', 'CHAIN_MANAGER'].includes(r.code))
                .map((r) => ({ label: r.name, value: r.code }))}
            />
          </Form.Item>
          <Form.Item label="Chi nhánh trực thuộc (bắt buộc với QL CN, Bác sĩ, Lễ tân)" name="branchId">
            <Select
              allowClear
              disabled={user?.roleCode === 'BRANCH_MANAGER'}
              options={branches.map((b) => ({ label: b.name, value: b.id }))}
            />
          </Form.Item>
          <Form.Item label="Mật khẩu khởi tạo (mặc định: Sing@2026)" name="password">
            <Input.Password placeholder="Để trống sẽ dùng Sing@2026" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
