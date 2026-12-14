import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Avatar,
  Button,
  Drawer,
  Dropdown,
  Form,
  Grid,
  Input,
  Layout,
  Menu,
  Modal,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  ApartmentOutlined,
  AuditOutlined,
  BellOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  DashboardOutlined,
  FileTextOutlined,
  KeyOutlined,
  LogoutOutlined,
  MedicineBoxOutlined,
  MenuOutlined,
  SafetyOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { RoleCode, useAuth } from '../context/AuthContext';
import { api, getErrMsg } from '../api/client';

const { Header, Sider, Content } = Layout;
const { useBreakpoint } = Grid;

interface NavItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  roles: RoleCode[];
}

const NAV_ITEMS: NavItem[] = [
  {
    key: '/dashboard',
    label: 'Dashboard & Báo cáo',
    icon: <DashboardOutlined />,
    roles: ['ADMIN', 'CHAIN_MANAGER', 'BRANCH_MANAGER'],
  },
  {
    key: '/patient-portal',
    label: 'Cổng Bệnh nhân',
    icon: <CalendarOutlined />,
    roles: ['PATIENT'],
  },
  {
    key: '/checkin',
    label: 'Tiếp nhận (Check-in)',
    icon: <CheckCircleOutlined />,
    roles: ['RECEPTIONIST', 'BRANCH_MANAGER', 'ADMIN'],
  },
  {
    key: '/doctor-queue',
    label: 'Hàng chờ & Duyệt muộn',
    icon: <MedicineBoxOutlined />,
    roles: ['DOCTOR', 'ADMIN'],
  },
  {
    key: '/requests',
    label: 'Yêu cầu tái khám',
    icon: <FileTextOutlined />,
    roles: ['DOCTOR', 'RECEPTIONIST', 'BRANCH_MANAGER', 'CHAIN_MANAGER', 'ADMIN'],
  },
  {
    key: '/appointments',
    label: 'Lịch hẹn tái khám',
    icon: <CalendarOutlined />,
    roles: ['DOCTOR', 'RECEPTIONIST', 'BRANCH_MANAGER', 'CHAIN_MANAGER', 'ADMIN'],
  },
  {
    key: '/overdue',
    label: 'Quá hạn & Gọi nhắc',
    icon: <ClockCircleOutlined />,
    roles: ['RECEPTIONIST', 'BRANCH_MANAGER', 'CHAIN_MANAGER', 'ADMIN'],
  },
  {
    key: '/notifications',
    label: 'Nhắc lịch Email',
    icon: <BellOutlined />,
    roles: ['RECEPTIONIST', 'BRANCH_MANAGER', 'CHAIN_MANAGER', 'ADMIN'],
  },
  {
    key: '/patients',
    label: 'Hồ sơ bệnh nhân',
    icon: <TeamOutlined />,
    roles: ['RECEPTIONIST', 'DOCTOR', 'BRANCH_MANAGER', 'CHAIN_MANAGER', 'ADMIN'],
  },
  {
    key: '/doctors',
    label: 'Bác sĩ & Lịch làm việc',
    icon: <MedicineBoxOutlined />,
    roles: ['ADMIN', 'BRANCH_MANAGER', 'CHAIN_MANAGER', 'DOCTOR', 'RECEPTIONIST'],
  },
  {
    key: '/catalog',
    label: 'Danh mục & Chi nhánh',
    icon: <ApartmentOutlined />,
    roles: ['ADMIN', 'BRANCH_MANAGER', 'CHAIN_MANAGER'],
  },
  {
    key: '/users',
    label: 'Tài khoản & RBAC',
    icon: <SafetyOutlined />,
    roles: ['ADMIN', 'BRANCH_MANAGER'],
  },
  {
    key: '/audit-logs',
    label: 'Nhật ký hệ thống',
    icon: <AuditOutlined />,
    roles: ['ADMIN'],
  },
];

export const ROLE_COLORS: Record<RoleCode, string> = {
  ADMIN: 'volcano',
  CHAIN_MANAGER: 'purple',
  BRANCH_MANAGER: 'geekblue',
  DOCTOR: 'cyan',
  RECEPTIONIST: 'green',
  PATIENT: 'blue',
};

export const AppLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, logout, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const screens = useBreakpoint();
  const isMobile = !screens.lg;

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [pwdOpen, setPwdOpen] = useState(false);
  const [profileForm] = Form.useForm();
  const [pwdForm] = Form.useForm();

  if (!user) return null;

  const allowedItems = NAV_ITEMS.filter((it) => it.roles.includes(user.roleCode));

  const menuEl = (
    <Menu
      theme="dark"
      mode="inline"
      selectedKeys={[location.pathname]}
      style={{ borderRight: 0, padding: '8px' }}
      items={allowedItems.map((it) => ({
        key: it.key,
        icon: it.icon,
        label: it.label,
        onClick: () => {
          navigate(it.key);
          setDrawerOpen(false);
        },
      }))}
    />
  );

  const logoEl = (
    <div className="nks-logo">
      <div className="nks-logo-mark">S</div>
      <div style={{ lineHeight: 1.2 }}>
        <div style={{ color: '#fff', fontWeight: 700, fontSize: 15 }}>Nha khoa Sing</div>
        <div style={{ color: 'rgba(255,255,255,0.68)', fontSize: 11 }}>Quản lý Tái khám</div>
      </div>
    </div>
  );

  const handleUpdateProfile = async (vals: any) => {
    try {
      await api.patch('/auth/profile', vals);
      await refreshProfile();
      message.success('Đã cập nhật thông tin cá nhân.');
      setProfileOpen(false);
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const handleChangePassword = async (vals: any) => {
    try {
      await api.post('/auth/change-password', vals);
      message.success('Đổi mật khẩu thành công!');
      pwdForm.resetFields();
      setPwdOpen(false);
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  return (
    <Layout style={{ minHeight: '100vh' }}>
      {!isMobile ? (
        <Sider width={248} theme="dark" style={{ position: 'sticky', top: 0, height: '100vh', overflowY: 'auto' }}>
          {logoEl}
          {menuEl}
        </Sider>
      ) : (
        <Drawer
          placement="left"
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          width={256}
          styles={{ body: { padding: 0, background: '#083b47' }, header: { display: 'none' } }}
        >
          {logoEl}
          {menuEl}
        </Drawer>
      )}

      <Layout style={{ background: '#f3f8f9' }}>
        <Header
          style={{
            background: '#ffffff',
            padding: '0 20px',
            borderBottom: '1px solid #e2ecef',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            position: 'sticky',
            top: 0,
            zIndex: 20,
            height: 60,
          }}
        >
          <Space>
            {isMobile && (
              <Button icon={<MenuOutlined />} type="text" onClick={() => setDrawerOpen(true)} />
            )}
            <Tag color={ROLE_COLORS[user.roleCode]} style={{ fontWeight: 600, margin: 0 }}>
              {user.roleName}
            </Tag>
            {user.branchName ? (
              <Tag color="default" className="nks-hide-mobile" style={{ margin: 0 }}>
                {user.branchName}
              </Tag>
            ) : (
              <Tag color="teal" className="nks-hide-mobile" style={{ margin: 0 }}>
                Toàn chuỗi (4 chi nhánh Hà Nội)
              </Tag>
            )}
          </Space>

          <Dropdown
            menu={{
              items: [
                {
                  key: 'profile',
                  icon: <UserOutlined />,
                  label: 'Thông tin cá nhân',
                  onClick: () => {
                    profileForm.setFieldsValue({ fullName: user.fullName, phone: user.phone });
                    setProfileOpen(true);
                  },
                },
                {
                  key: 'password',
                  icon: <KeyOutlined />,
                  label: 'Đổi mật khẩu',
                  onClick: () => setPwdOpen(true),
                },
                { type: 'divider' },
                {
                  key: 'logout',
                  icon: <LogoutOutlined />,
                  label: 'Đăng xuất',
                  danger: true,
                  onClick: async () => {
                    await logout();
                    navigate('/login');
                  },
                },
              ],
            }}
          >
            <Space style={{ cursor: 'pointer' }}>
              <Avatar style={{ backgroundColor: '#0b6e78' }} icon={<UserOutlined />} />
              <div className="nks-hide-mobile" style={{ lineHeight: 1.25 }}>
                <Typography.Text strong style={{ display: 'block', fontSize: 13 }}>
                  {user.fullName}
                </Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                  {user.email}
                </Typography.Text>
              </div>
            </Space>
          </Dropdown>
        </Header>

        <Content style={{ padding: isMobile ? 12 : 22, maxWidth: 1440, width: '100%', margin: '0 auto' }}>
          {children}
        </Content>
      </Layout>

      <Modal
        title="Cập nhật thông tin cá nhân (FR01)"
        open={profileOpen}
        onCancel={() => setProfileOpen(false)}
        onOk={() => profileForm.submit()}
        okText="Lưu thay đổi"
        cancelText="Đóng"
      >
        <Form form={profileForm} layout="vertical" onFinish={handleUpdateProfile}>
          <Form.Item label="Họ và tên" name="fullName" rules={[{ required: true, message: 'Nhập họ và tên' }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Số điện thoại" name="phone" rules={[{ required: true, message: 'Nhập số điện thoại' }]}>
            <Input />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Đổi mật khẩu cá nhân (FR01)"
        open={pwdOpen}
        onCancel={() => setPwdOpen(false)}
        onOk={() => pwdForm.submit()}
        okText="Đổi mật khẩu"
        cancelText="Hủy"
      >
        <Form form={pwdForm} layout="vertical" onFinish={handleChangePassword}>
          <Form.Item label="Mật khẩu hiện tại" name="oldPassword" rules={[{ required: true, message: 'Nhập mật khẩu cũ' }]}>
            <Input.Password />
          </Form.Item>
          <Form.Item
            label="Mật khẩu mới (tối thiểu 6 ký tự)"
            name="newPassword"
            rules={[{ required: true, min: 6, message: 'Tối thiểu 6 ký tự' }]}
          >
            <Input.Password />
          </Form.Item>
        </Form>
      </Modal>
    </Layout>
  );
};
