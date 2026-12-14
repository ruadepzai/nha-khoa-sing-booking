import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Col, Divider, Form, Input, Row, Space, Tag, Typography, message } from 'antd';
import { LockOutlined, SafetyCertificateOutlined, UserOutlined } from '@ant-design/icons';
import { useAuth, UserSession } from '../context/AuthContext';
import { getErrMsg } from '../api/client';

const DEMO_ACCOUNTS = [
  { label: 'Admin', email: 'admin@nhakhoasing.vn', desc: 'Toàn chuỗi · Audit Log · Dịch vụ', color: 'volcano' },
  { label: 'Quản lý chuỗi', email: 'qlchuoi@nhakhoasing.vn', desc: 'Dashboard 4 chi nhánh · Quá hạn', color: 'purple' },
  { label: 'QL Chi nhánh (Cầu Giấy)', email: 'qlcn.caugiay@nhakhoasing.vn', desc: 'Báo cáo CN · Lịch BS · Khung giờ', color: 'geekblue' },
  { label: 'Bác sĩ (BS. Minh - CG)', email: 'bs.minh@nhakhoasing.vn', desc: 'Tạo chỉ định · Hàng chờ · Duyệt muộn', color: 'cyan' },
  { label: 'Lễ tân (Cầu Giấy)', email: 'letan.caugiay@nhakhoasing.vn', desc: 'Check-in · Chuyển CN · Quá hạn', color: 'green' },
  { label: 'Bệnh nhân (Minh Anh)', email: 'benhnhan@nhakhoasing.vn', desc: 'Tự đặt/đổi/hủy lịch trên Web', color: 'blue' },
];

export function defaultRouteForRole(u: UserSession): string {
  switch (u.roleCode) {
    case 'PATIENT':
      return '/patient-portal';
    case 'RECEPTIONIST':
      return '/checkin';
    case 'DOCTOR':
      return '/doctor-queue';
    default:
      return '/dashboard';
  }
}

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const onFinish = async (vals: { identifier: string; password: string }) => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const u = await login(vals.identifier, vals.password);
      message.success(`Chào mừng ${u.fullName}!`);
      navigate(defaultRouteForRole(u), { replace: true });
    } catch (e) {
      setErrorMsg(getErrMsg(e, 'Đăng nhập thất bại.'));
    } finally {
      setSubmitting(false);
    }
  };

  const quickLogin = async (email: string) => {
    form.setFieldsValue({ identifier: email, password: 'Sing@2026' });
    await onFinish({ identifier: email, password: 'Sing@2026' });
  };

  return (
    <div className="nks-login-bg">
      <Card className="nks-login-card" styles={{ body: { padding: 0 } }}>
        <Row>
          <Col
            xs={24}
            md={11}
            style={{
              background: 'linear-gradient(160deg, #073642 0%, #0b6e78 100%)',
              color: '#fff',
              padding: '38px 32px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div>
              <Space align="center" size={12} style={{ marginBottom: 24 }}>
                <div className="nks-logo-mark" style={{ width: 46, height: 46, fontSize: 22 }}>
                  S
                </div>
                <div>
                  <div style={{ fontSize: 20, fontWeight: 700, color: '#fff' }}>NHA KHOA SING</div>
                  <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.75)' }}>
                    Chuỗi 4 cơ sở tại Hà Nội
                  </div>
                </div>
              </Space>

              <Typography.Title level={3} style={{ color: '#fff', marginTop: 8, lineHeight: 1.35 }}>
                Hệ thống Website Đặt lịch Tái khám Tập trung
              </Typography.Title>
              <Typography.Paragraph style={{ color: 'rgba(255,255,255,0.82)', fontSize: 13.5 }}>
                Số hóa toàn bộ quy trình tái khám liên thông 4 chi nhánh: chỉ định bác sĩ, tra cứu lịch trống,
                chống trùng lịch nguyên tử, tiếp nhận check-in chuẩn hóa, nhắc lịch tự động qua Email và báo cáo
                điều hành theo thời gian thực.
              </Typography.Paragraph>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.09)', padding: 14, borderRadius: 10, fontSize: 12 }}>
              <Space>
                <SafetyCertificateOutlined style={{ fontSize: 16, color: '#5eead4' }} />
                <span>
                  Bảo mật JWT + RBAC 6 vai trò · Cách ly PII theo chi nhánh (BR01) · Khóa 15p sau 5 lần sai (BR04)
                </span>
              </Space>
            </div>
          </Col>

          <Col xs={24} md={13} style={{ padding: '34px 32px', background: '#fff' }}>
            <Typography.Title level={4} style={{ marginTop: 0, color: '#0b3c49' }}>
              Đăng nhập hệ thống
            </Typography.Title>
            <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 18 }}>
              Sử dụng Email hoặc Số điện thoại đã được cấp tài khoản
            </Typography.Text>

            {errorMsg && <Alert type="error" showIcon message={errorMsg} style={{ marginBottom: 16 }} />}

            <Form form={form} layout="vertical" onFinish={onFinish}>
              <Form.Item
                label="Email hoặc Số điện thoại"
                name="identifier"
                rules={[{ required: true, message: 'Vui lòng nhập Email hoặc SĐT' }]}
              >
                <Input size="large" prefix={<UserOutlined />} placeholder="VD: admin@nhakhoasing.vn" />
              </Form.Item>
              <Form.Item
                label="Mật khẩu"
                name="password"
                rules={[{ required: true, message: 'Vui lòng nhập mật khẩu' }]}
              >
                <Input.Password size="large" prefix={<LockOutlined />} placeholder="Nhập mật khẩu" />
              </Form.Item>
              <Button type="primary" htmlType="submit" size="large" block loading={submitting} style={{ height: 44, fontWeight: 600 }}>
                Đăng nhập
              </Button>
            </Form>

            <Divider plain style={{ margin: '20px 0 12px', fontSize: 12 }}>
              Đăng nhập nhanh 6 vai trò mẫu (Mật khẩu: Sing@2026)
            </Divider>

            <Row gutter={[8, 8]}>
              {DEMO_ACCOUNTS.map((acc) => (
                <Col xs={24} sm={12} key={acc.email}>
                  <Button
                    block
                    size="small"
                    onClick={() => quickLogin(acc.email)}
                    disabled={submitting}
                    style={{
                      height: 'auto',
                      padding: '6px 10px',
                      textAlign: 'left',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      borderRadius: 8,
                    }}
                  >
                    <Tag color={acc.color} style={{ margin: 0, fontWeight: 600 }}>
                      {acc.label}
                    </Tag>
                    <span style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{acc.desc}</span>
                  </Button>
                </Col>
              ))}
            </Row>
          </Col>
        </Row>
      </Card>
    </div>
  );
};
