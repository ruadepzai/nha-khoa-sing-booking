import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Input,
  Modal,
  Row,
  Space,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  CalendarOutlined,
  CheckCircleOutlined,
  CustomerServiceOutlined,
  EnvironmentOutlined,
  MedicineBoxOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { api, getErrMsg } from '../api/client';
import { SlotPickerModal } from '../components/SlotPickerModal';
import { APPT_STATUS_META } from './AppointmentsPage';
import { REQ_STATUS_META } from './RequestsPage';

export const PatientPortalPage: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [bookReq, setBookReq] = useState<any>(null);
  const [rescheduleAppt, setRescheduleAppt] = useState<any>(null);
  const [cancelAppt, setCancelAppt] = useState<any>(null);
  const [cancelReason, setCancelReason] = useState('');

  const loadMine = async () => {
    setLoading(true);
    try {
      const res = await api.get('/patients/me');
      setData(res.data);
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMine();
  }, []);

  const requestSupport = async (reqId: string) => {
    try {
      await api.patch(`/followup-requests/${reqId}`, { needsReceptionSupport: true });
      message.success('Đã gửi yêu cầu hỗ trợ tới quầy lễ tân chi nhánh!');
      loadMine();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const handleCancel = async () => {
    if (!cancelReason.trim()) {
      message.warning('Vui lòng nhập lý do hủy lịch hẹn (BR07).');
      return;
    }
    try {
      await api.patch(`/appointments/${cancelAppt.id}/cancel`, { cancelReason });
      message.success('Đã hủy lịch hẹn thành công! Bạn có thể đặt lại khung giờ khác bất cứ lúc nào.');
      setCancelAppt(null);
      setCancelReason('');
      loadMine();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const pendingReqs = (data?.requests || []).filter((r: any) => r.status === 'IN_PROGRESS');
  const activeAppts = (data?.appointments || []).filter((a: any) => ['BOOKED', 'CONFIRMED'].includes(a.status));

  return (
    <div>
      <div className="nks-page-header">
        <div>
          <Typography.Title className="nks-page-title">
            Xin chào, {data?.patient?.full_name || 'Quý khách'}!
          </Typography.Title>
          <Typography.Text type="secondary">
            Cổng Đặt lịch Tái khám Trực tuyến Nha khoa Sing — Tra cứu khung giờ trống liên thông 4 chi nhánh Hà Nội
          </Typography.Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={loadMine} loading={loading}>
          Làm mới
        </Button>
      </div>

      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="Quy định dành cho Bệnh nhân (BR07 & BR11): Đổi/hủy lịch trước giờ hẹn tối thiểu 24 giờ, đổi tối đa 2 lần/lịch. Mọi xác nhận và nhắc lịch sẽ gửi tự động qua Email."
      />

      <Tabs
        defaultActiveKey="todo"
        items={[
          {
            key: 'todo',
            label: `Cần đặt lịch (${pendingReqs.length}) & Lịch sắp tới (${activeAppts.length})`,
            children: (
              <Row gutter={[16, 16]}>
                <Col xs={24} lg={12}>
                  <Card className="nks-card" title="Chỉ định tái khám chờ đặt lịch">
                    {pendingReqs.length === 0 ? (
                      <Empty description="Hiện bạn không có chỉ định tái khám nào đang chờ đặt lịch" />
                    ) : (
                      <Space direction="vertical" style={{ width: '100%' }} size={12}>
                        {pendingReqs.map((r: any) => (
                          <Card key={r.id} size="small" style={{ borderRadius: 10, borderColor: '#bae6fd', background: '#f0f9ff' }}>
                            <Space style={{ justifyContent: 'space-between', width: '100%' }}>
                              <Tag color="blue">{r.request_code}</Tag>
                              <Tag color="processing">Chờ đặt lịch</Tag>
                            </Space>
                            <Typography.Title level={5} style={{ margin: '8px 0 4px' }}>
                              {r.service_name}
                            </Typography.Title>
                            <div style={{ fontSize: 13, color: '#334155' }}>
                              <div>
                                <MedicineBoxOutlined /> Bác sĩ chỉ định: <strong>{r.doctor_name}</strong>
                              </div>
                              <div>
                                <EnvironmentOutlined /> Cơ sở: {r.branch_name}
                              </div>
                              <div>
                                <CalendarOutlined /> Ngày tái khám dự kiến: <strong>{r.expected_date_str}</strong> (±{r.allowed_offset_days} ngày)
                              </div>
                              {r.clinical_note && <div style={{ color: '#64748b', marginTop: 4 }}>Ghi chú: {r.clinical_note}</div>}
                            </div>
                            <Space style={{ marginTop: 12 }} wrap>
                              <Button type="primary" icon={<CalendarOutlined />} onClick={() => setBookReq(r)}>
                                Đặt lịch ngay (3 bước)
                              </Button>
                              <Button
                                icon={<CustomerServiceOutlined />}
                                disabled={r.needs_reception_support}
                                onClick={() => requestSupport(r.id)}
                              >
                                {r.needs_reception_support ? 'Đã báo lễ tân hỗ trợ' : 'Cần lễ tân hỗ trợ'}
                              </Button>
                            </Space>
                          </Card>
                        ))}
                      </Space>
                    )}
                  </Card>
                </Col>

                <Col xs={24} lg={12}>
                  <Card className="nks-card" title="Lịch hẹn tái khám sắp tới của tôi">
                    {activeAppts.length === 0 ? (
                      <Empty description="Bạn chưa có lịch hẹn tái khám nào sắp diễn ra" />
                    ) : (
                      <Space direction="vertical" style={{ width: '100%' }} size={12}>
                        {activeAppts.map((a: any) => {
                          const meta = APPT_STATUS_META[a.status] || { label: a.status, color: 'blue' };
                          return (
                            <Card key={a.id} size="small" style={{ borderRadius: 10, borderColor: '#a7f3d0', background: '#f0fdf4' }}>
                              <Space style={{ justifyContent: 'space-between', width: '100%' }}>
                                <Tag color="teal">{a.appointment_code}</Tag>
                                <Tag color={meta.color}>{meta.label}</Tag>
                              </Space>
                              <Typography.Title level={5} style={{ margin: '8px 0 4px', color: '#0b6e78' }}>
                                {a.start_time_str} – {a.end_time_str} · Ngày {a.appointment_date_str}
                              </Typography.Title>
                              <div style={{ fontSize: 13, color: '#334155' }}>
                                <div>Dịch vụ: <strong>{a.service_name}</strong></div>
                                <div>Bác sĩ: <strong>{a.doctor_name || 'Chờ lễ tân gán bác sĩ'}</strong></div>
                                <div>Chi nhánh: {a.branch_name}</div>
                                <div style={{ fontSize: 12, color: '#64748b' }}>Số lần đã đổi lịch: {a.reschedule_count} / 2 (BR07)</div>
                              </div>
                              <Space style={{ marginTop: 12 }}>
                                <Button size="small" icon={<CalendarOutlined />} onClick={() => setRescheduleAppt(a)}>
                                  Đổi lịch hẹn
                                </Button>
                                <Button size="small" danger onClick={() => setCancelAppt(a)}>
                                  Hủy lịch hẹn
                                </Button>
                              </Space>
                            </Card>
                          );
                        })}
                      </Space>
                    )}
                  </Card>
                </Col>
              </Row>
            ),
          },
          {
            key: 'history',
            label: `Hồ sơ cá nhân & Lịch sử tái khám`,
            children: data?.patient && (
              <Space direction="vertical" style={{ width: '100%' }} size={16}>
                <Card className="nks-card" title="Hồ sơ cá nhân (Chỉ xem dữ liệu của chính mình — NF04)">
                  <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }}>
                    <Descriptions.Item label="Mã bệnh nhân">{data.patient.patient_code}</Descriptions.Item>
                    <Descriptions.Item label="Họ và tên">{data.patient.full_name}</Descriptions.Item>
                    <Descriptions.Item label="Số điện thoại">{data.patient.phone}</Descriptions.Item>
                    <Descriptions.Item label="Email nhận nhắc lịch">{data.patient.email || '—'}</Descriptions.Item>
                    <Descriptions.Item label="Chi nhánh quản lý gốc">{data.patient.branch_name}</Descriptions.Item>
                    <Descriptions.Item label="Địa chỉ">{data.patient.address || '—'}</Descriptions.Item>
                  </Descriptions>
                </Card>

                <Card className="nks-card" title="Toàn bộ lịch sử chỉ định & khám tái khám">
                  {(data.requests || []).map((r: any) => {
                    const m = REQ_STATUS_META[r.status] || { label: r.status, color: 'default' };
                    return (
                      <div key={r.id} style={{ padding: '10px 0', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                        <div>
                          <CheckCircleOutlined style={{ color: '#0b6e78', marginRight: 8 }} />
                          <strong>{r.service_name}</strong> ({r.request_code}) — BS. {r.doctor_name} · Dự kiến {r.expected_date_str}
                        </div>
                        <Tag color={m.color}>{m.label}</Tag>
                      </div>
                    );
                  })}
                </Card>
              </Space>
            ),
          },
        ]}
      />

      <SlotPickerModal
        open={!!bookReq}
        mode="book"
        title={`Đặt lịch tái khám — ${bookReq?.service_name || ''}`}
        requestId={bookReq?.id}
        defaultBranchId={bookReq?.branch_id}
        defaultDoctorId={bookReq?.doctor_id}
        defaultDate={bookReq?.expected_date_str}
        onCancel={() => setBookReq(null)}
        onSuccess={() => {
          setBookReq(null);
          loadMine();
        }}
      />

      <SlotPickerModal
        open={!!rescheduleAppt}
        mode="reschedule"
        appointmentId={rescheduleAppt?.id}
        defaultBranchId={rescheduleAppt?.branch_id}
        defaultDoctorId={rescheduleAppt?.doctor_id}
        defaultDate={rescheduleAppt?.appointment_date_str}
        onCancel={() => setRescheduleAppt(null)}
        onSuccess={() => {
          setRescheduleAppt(null);
          loadMine();
        }}
      />

      <Modal
        title={`Hủy lịch hẹn ${cancelAppt?.appointment_code || ''} (BR07)`}
        open={!!cancelAppt}
        onCancel={() => setCancelAppt(null)}
        onOk={handleCancel}
        okText="Xác nhận hủy"
        okButtonProps={{ danger: true }}
      >
        <Typography.Paragraph>
          Vui lòng nhập lý do hủy (bắt buộc theo BR07, chỉ áp dụng trước giờ hẹn tối thiểu 24 giờ):
        </Typography.Paragraph>
        <Input.TextArea
          rows={3}
          placeholder="VD: Bận việc gia đình đột xuất, muốn đặt lại vào tuần sau..."
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
        />
      </Modal>
    </div>
  );
};
