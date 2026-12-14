import React, { useEffect, useState } from 'react';
import {
  Button,
  Card,
  Form,
  Input,
  InputNumber,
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
import { EditOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { api, getErrMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';

export const CatalogPage: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.roleCode === 'ADMIN';
  const isBranchMgr = user?.roleCode === 'BRANCH_MANAGER';
  const canEditSlots = isAdmin || isBranchMgr;

  const [branches, setBranches] = useState<any[]>([]);
  const [slots, setSlots] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [slotBranchFilter, setSlotBranchFilter] = useState<string | undefined>(
    isBranchMgr ? user?.branchId || undefined : undefined,
  );
  const [loading, setLoading] = useState(false);

  const [branchModal, setBranchModal] = useState<{ open: boolean; editing?: any }>({ open: false });
  const [slotModal, setSlotModal] = useState(false);
  const [serviceModal, setServiceModal] = useState<{ open: boolean; editing?: any }>({ open: false });

  const [branchForm] = Form.useForm();
  const [slotForm] = Form.useForm();
  const [serviceForm] = Form.useForm();

  const loadAll = async () => {
    setLoading(true);
    try {
      const [bRes, tsRes, sRes] = await Promise.all([
        api.get('/branches'),
        api.get('/time-slots', { params: slotBranchFilter ? { branchId: slotBranchFilter } : {} }),
        api.get('/services'),
      ]);
      setBranches(bRes.data);
      setSlots(tsRes.data);
      setServices(sRes.data);
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [slotBranchFilter]);

  const saveBranch = async (vals: any) => {
    try {
      if (branchModal.editing) {
        const res = await api.patch(`/branches/${branchModal.editing.id}`, vals);
        if (res.data.warning) message.warning(res.data.warning);
        else message.success('Cập nhật chi nhánh thành công!');
      } else {
        await api.post('/branches', vals);
        message.success('Thêm chi nhánh mới thành công!');
      }
      setBranchModal({ open: false });
      branchForm.resetFields();
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const saveSlot = async (vals: any) => {
    try {
      await api.post('/time-slots', vals);
      message.success('Thêm khung giờ khám chuẩn thành công!');
      setSlotModal(false);
      slotForm.resetFields();
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const toggleSlot = async (rec: any) => {
    try {
      const res = await api.patch(`/time-slots/${rec.id}`, { isActive: !rec.is_active });
      if (res.data.warning) message.warning(res.data.warning);
      else message.success('Đã cập nhật trạng thái khung giờ.');
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const saveService = async (vals: any) => {
    try {
      if (serviceModal.editing) {
        await api.patch(`/services/${serviceModal.editing.id}`, vals);
        message.success('Cập nhật dịch vụ thành công!');
      } else {
        await api.post('/services', vals);
        message.success('Thêm dịch vụ dùng chung toàn chuỗi thành công (BR02)!');
      }
      setServiceModal({ open: false });
      serviceForm.resetFields();
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const toggleService = async (rec: any) => {
    try {
      await api.patch(`/services/${rec.id}`, { isActive: !rec.is_active });
      message.success(rec.is_active ? 'Đã ngừng áp dụng dịch vụ (giữ nguyên dữ liệu lịch sử — BR03).' : 'Đã mở áp dụng lại dịch vụ.');
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  return (
    <div>
      <div className="nks-page-header">
        <div>
          <Typography.Title className="nks-page-title">Quản lý Danh mục Hệ thống (FR03, FR04, FR05)</Typography.Title>
          <Typography.Text type="secondary">
            4 chi nhánh Nha khoa Sing, khung giờ khám chuẩn theo chi nhánh và danh mục dịch vụ dùng chung toàn chuỗi (BR02)
          </Typography.Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={loadAll}>
          Làm mới
        </Button>
      </div>

      <Card className="nks-card">
        <Tabs
          items={[
            {
              key: 'branches',
              label: `Chi nhánh (${branches.length})`,
              children: (
                <>
                  {isAdmin && (
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      style={{ marginBottom: 14 }}
                      onClick={() => {
                        branchForm.resetFields();
                        setBranchModal({ open: true });
                      }}
                    >
                      Thêm chi nhánh
                    </Button>
                  )}
                  <Table
                    rowKey="id"
                    size="small"
                    loading={loading}
                    dataSource={branches}
                    pagination={false}
                    scroll={{ x: 800 }}
                    columns={[
                      { title: 'Mã CN', dataIndex: 'code', render: (v) => <Tag color="blue">{v}</Tag> },
                      { title: 'Tên chi nhánh', dataIndex: 'name', render: (v) => <strong>{v}</strong> },
                      { title: 'Địa chỉ', dataIndex: 'address' },
                      { title: 'Hotline', dataIndex: 'phone' },
                      {
                        title: 'Giờ mở cửa',
                        render: (_, r: any) => `${String(r.open_time).slice(0, 5)} – ${String(r.close_time).slice(0, 5)}`,
                      },
                      { title: 'BS / Slot', render: (_, r: any) => `${r.active_doctors} BS · ${r.active_slots} slot` },
                      {
                        title: 'Trạng thái',
                        dataIndex: 'is_active',
                        render: (v) => <Tag color={v ? 'green' : 'default'}>{v ? 'Hoạt động' : 'Ngừng'}</Tag>,
                      },
                      {
                        title: 'Thao tác',
                        render: (_, r: any) => {
                          const canEdit = isAdmin || (isBranchMgr && r.id === user?.branchId);
                          if (!canEdit) return <Tag>Chỉ xem</Tag>;
                          return (
                            <Button
                              size="small"
                              icon={<EditOutlined />}
                              onClick={() => {
                                branchForm.setFieldsValue({
                                  name: r.name,
                                  address: r.address,
                                  phone: r.phone,
                                  openTime: String(r.open_time).slice(0, 5),
                                  closeTime: String(r.close_time).slice(0, 5),
                                });
                                setBranchModal({ open: true, editing: r });
                              }}
                            >
                              Sửa
                            </Button>
                          );
                        },
                      },
                    ]}
                  />
                </>
              ),
            },
            {
              key: 'slots',
              label: `Khung giờ khám chuẩn (${slots.length})`,
              children: (
                <>
                  <Space style={{ marginBottom: 14 }} wrap>
                    <Select
                      allowClear={!isBranchMgr}
                      disabled={isBranchMgr}
                      placeholder="Lọc theo chi nhánh"
                      style={{ width: 260 }}
                      value={slotBranchFilter}
                      onChange={setSlotBranchFilter}
                      options={branches.map((b) => ({ label: b.name, value: b.id }))}
                    />
                    {canEditSlots && (
                      <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={() => {
                          slotForm.setFieldsValue({ branchId: isBranchMgr ? user?.branchId : slotBranchFilter });
                          setSlotModal(true);
                        }}
                      >
                        Thêm khung giờ
                      </Button>
                    )}
                  </Space>
                  <Table
                    rowKey="id"
                    size="small"
                    loading={loading}
                    dataSource={slots}
                    pagination={{ pageSize: 17 }}
                    columns={[
                      { title: 'Chi nhánh', dataIndex: 'branch_name' },
                      { title: 'Mã slot', dataIndex: 'slot_code', render: (v) => <Tag>{v}</Tag> },
                      {
                        title: 'Khoảng giờ',
                        render: (_, r: any) => (
                          <strong>
                            {String(r.start_time).slice(0, 5)} – {String(r.end_time).slice(0, 5)}
                          </strong>
                        ),
                      },
                      {
                        title: 'Trạng thái',
                        dataIndex: 'is_active',
                        render: (v) => <Tag color={v ? 'green' : 'default'}>{v ? 'Đang áp dụng' : 'Ngừng'}</Tag>,
                      },
                      {
                        title: 'Thao tác',
                        render: (_, r: any) =>
                          canEditSlots && (isAdmin || r.branch_id === user?.branchId) ? (
                            <Popconfirm title="Đổi trạng thái áp dụng khung giờ này?" onConfirm={() => toggleSlot(r)}>
                              <Button size="small">{r.is_active ? 'Ngừng áp dụng' : 'Mở lại'}</Button>
                            </Popconfirm>
                          ) : (
                            <Tag>Chỉ xem</Tag>
                          ),
                      },
                    ]}
                  />
                </>
              ),
            },
            {
              key: 'services',
              label: `Dịch vụ toàn chuỗi (${services.length})`,
              children: (
                <>
                  <Space style={{ marginBottom: 14, justifyContent: 'space-between', width: '100%' }}>
                    <Typography.Text type="secondary">
                      Quy tắc BR02: Chỉ Quản trị hệ thống (Admin) được quản lý danh mục dịch vụ dùng chung 4 chi nhánh.
                    </Typography.Text>
                    {isAdmin && (
                      <Button
                        type="primary"
                        icon={<PlusOutlined />}
                        onClick={() => {
                          serviceForm.resetFields();
                          setServiceModal({ open: true });
                        }}
                      >
                        Thêm dịch vụ
                      </Button>
                    )}
                  </Space>
                  <Table
                    rowKey="id"
                    size="small"
                    loading={loading}
                    dataSource={services}
                    pagination={false}
                    columns={[
                      { title: 'Mã DV', dataIndex: 'code', render: (v) => <Tag color="cyan">{v}</Tag> },
                      { title: 'Tên dịch vụ tái khám', dataIndex: 'name', render: (v) => <strong>{v}</strong> },
                      { title: 'Thời lượng', dataIndex: 'default_duration_min', render: (v) => `${v} phút` },
                      { title: 'Mô tả', dataIndex: 'description' },
                      {
                        title: 'Trạng thái',
                        dataIndex: 'is_active',
                        render: (v) => <Tag color={v ? 'green' : 'default'}>{v ? 'Đang áp dụng' : 'Ngừng áp dụng'}</Tag>,
                      },
                      ...(isAdmin
                        ? [
                            {
                              title: 'Thao tác',
                              render: (_: any, r: any) => (
                                <Space size={4}>
                                  <Button
                                    size="small"
                                    icon={<EditOutlined />}
                                    onClick={() => {
                                      serviceForm.setFieldsValue({
                                        name: r.name,
                                        defaultDurationMin: r.default_duration_min,
                                        description: r.description,
                                      });
                                      setServiceModal({ open: true, editing: r });
                                    }}
                                  >
                                    Sửa
                                  </Button>
                                  <Popconfirm title="Chuyển trạng thái dịch vụ (BR03)?" onConfirm={() => toggleService(r)}>
                                    <Button size="small" danger={r.is_active}>
                                      {r.is_active ? 'Ngừng' : 'Mở lại'}
                                    </Button>
                                  </Popconfirm>
                                </Space>
                              ),
                            },
                          ]
                        : []),
                    ]}
                  />
                </>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title={branchModal.editing ? 'Cập nhật thông tin chi nhánh' : 'Thêm chi nhánh mới'}
        open={branchModal.open}
        onCancel={() => setBranchModal({ open: false })}
        onOk={() => branchForm.submit()}
        okText="Lưu"
      >
        <Form form={branchForm} layout="vertical" onFinish={saveBranch}>
          {!branchModal.editing && (
            <Form.Item label="Mã chi nhánh" name="code" rules={[{ required: true }]}>
              <Input placeholder="VD: HN-CS5" />
            </Form.Item>
          )}
          <Form.Item label="Tên chi nhánh" name="name" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Địa chỉ" name="address" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Hotline" name="phone" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Space>
            <Form.Item label="Giờ mở cửa" name="openTime" initialValue="08:00">
              <Input placeholder="08:00" />
            </Form.Item>
            <Form.Item label="Giờ đóng cửa" name="closeTime" initialValue="19:00">
              <Input placeholder="19:00" />
            </Form.Item>
          </Space>
        </Form>
      </Modal>

      <Modal
        title="Thêm khung giờ khám chuẩn (FR04)"
        open={slotModal}
        onCancel={() => setSlotModal(false)}
        onOk={() => slotForm.submit()}
        okText="Thêm slot"
      >
        <Form form={slotForm} layout="vertical" onFinish={saveSlot}>
          <Form.Item label="Chi nhánh" name="branchId" rules={[{ required: true }]}>
            <Select disabled={isBranchMgr} options={branches.map((b) => ({ label: b.name, value: b.id }))} />
          </Form.Item>
          <Form.Item label="Mã khung giờ" name="slotCode" rules={[{ required: true }]}>
            <Input placeholder="VD: C1830" />
          </Form.Item>
          <Space>
            <Form.Item label="Giờ bắt đầu" name="startTime" rules={[{ required: true }]}>
              <Input placeholder="18:30" />
            </Form.Item>
            <Form.Item label="Giờ kết thúc" name="endTime" rules={[{ required: true }]}>
              <Input placeholder="19:00" />
            </Form.Item>
          </Space>
        </Form>
      </Modal>

      <Modal
        title={serviceModal.editing ? 'Cập nhật dịch vụ tái khám' : 'Thêm dịch vụ tái khám mới (BR02)'}
        open={serviceModal.open}
        onCancel={() => setServiceModal({ open: false })}
        onOk={() => serviceForm.submit()}
        okText="Lưu"
      >
        <Form form={serviceForm} layout="vertical" onFinish={saveService}>
          {!serviceModal.editing && (
            <Form.Item label="Mã dịch vụ" name="code" rules={[{ required: true }]}>
              <Input placeholder="VD: DV-TAYTRANG" />
            </Form.Item>
          )}
          <Form.Item label="Tên dịch vụ" name="name" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Thời lượng dự kiến (phút)" name="defaultDurationMin" rules={[{ required: true }]}>
            <InputNumber min={10} max={180} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label="Mô tả" name="description">
            <Input.TextArea rows={3} />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};
