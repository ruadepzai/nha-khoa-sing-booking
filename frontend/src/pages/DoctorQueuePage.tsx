import React, { useEffect, useState } from 'react';
import { Badge, Button, Card, Col, Empty, Popconfirm, Row, Space, Table, Tag, Typography, message } from 'antd';
import { CheckOutlined, CloseOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, getErrMsg } from '../api/client';

export const DoctorQueuePage: React.FC = () => {
  const [queue, setQueue] = useState<any[]>([]);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [qRes, aRes] = await Promise.all([
        api.get('/checkin/waiting-queue'),
        api.get('/checkin/late-approvals'),
      ]);
      setQueue(qRes.data);
      setApprovals(aRes.data);
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const decide = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    try {
      await api.patch(`/checkin/late-approvals/${id}/decide`, { decision });
      message.success(
        decision === 'APPROVED'
          ? 'Đã CHẤP THUẬN khám muộn! Lễ tân có thể hoàn tất tiếp nhận ngay.'
          : 'Đã TỪ CHỐI khám muộn — lịch hẹn tự động chuyển Không đến và yêu cầu về Đang xử lý (BR14).',
      );
      loadAll();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const pendingApprovals = approvals.filter((a) => a.decision === 'PENDING');

  return (
    <div>
      <div className="nks-page-header">
        <div>
          <Typography.Title className="nks-page-title">Hàng chờ khám của Bác sĩ & Phê duyệt đến trễ (BR14, BR20)</Typography.Title>
          <Typography.Text type="secondary">
            Danh sách bệnh nhân đã tiếp nhận (Check-in) sắp xếp theo thứ tự giờ hẹn và yêu cầu duyệt khám muộn &gt;15 phút
          </Typography.Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={loadAll} loading={loading}>
          Làm mới
        </Button>
      </div>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <Card
            className="nks-card"
            title={
              <Space>
                <span>Danh sách chờ khám hôm nay (BR20)</span>
                <Badge count={queue.length} style={{ backgroundColor: '#0b6e78' }} />
              </Space>
            }
          >
            {queue.length === 0 ? (
              <Empty description="Chưa có bệnh nhân nào trong hàng chờ khám hôm nay" />
            ) : (
              <Table
                rowKey="id"
                size="small"
                pagination={false}
                dataSource={queue}
                columns={[
                  {
                    title: 'STT',
                    width: 55,
                    render: (_, __, idx) => <Tag color="teal">#{idx + 1}</Tag>,
                  },
                  {
                    title: 'Giờ hẹn',
                    dataIndex: 'start_time_str',
                    render: (v) => <strong style={{ color: '#0b6e78' }}>{v}</strong>,
                  },
                  {
                    title: 'Bệnh nhân',
                    render: (_, r: any) => (
                      <div>
                        <strong>{r.patient_name}</strong>
                        <div style={{ fontSize: 12, color: '#64748b' }}>
                          {r.patient_code} · {r.patient_phone}
                        </div>
                      </div>
                    ),
                  },
                  { title: 'Dịch vụ', dataIndex: 'service_name' },
                  {
                    title: 'Giờ Check-in',
                    dataIndex: 'checkin_at',
                    render: (v) => (v ? dayjs(v).format('HH:mm') : '—'),
                  },
                ]}
              />
            )}
          </Card>
        </Col>

        <Col xs={24} lg={10}>
          <Card
            className="nks-card"
            title={
              <Space>
                <span>Yêu cầu phê duyệt khám muộn &gt;15p (BR14)</span>
                <Badge count={pendingApprovals.length} />
              </Space>
            }
          >
            {approvals.length === 0 ? (
              <Empty description="Chưa có yêu cầu duyệt khám muộn nào" />
            ) : (
              <Space direction="vertical" style={{ width: '100%' }} size={10}>
                {approvals.map((la) => (
                  <Card key={la.id} size="small" style={{ borderRadius: 10, background: la.decision === 'PENDING' ? '#fffbeb' : '#fafafa' }}>
                    <Space style={{ justifyContent: 'space-between', width: '100%' }}>
                      <strong>{la.patient_name}</strong>
                      <Tag color={la.decision === 'PENDING' ? 'orange' : la.decision === 'APPROVED' ? 'green' : 'red'}>
                        {la.decision === 'PENDING' ? 'Chờ duyệt' : la.decision === 'APPROVED' ? 'Đã chấp thuận' : 'Đã từ chối'}
                      </Tag>
                    </Space>
                    <div style={{ fontSize: 12, color: '#475569', margin: '4px 0' }}>
                      Lịch {la.appointment_code} ({la.start_time_str}) · Trễ <strong>{la.late_minutes} phút</strong> · {la.service_name}
                    </div>
                    <div style={{ fontSize: 12, color: '#64748b' }}>{la.note}</div>
                    {la.decision === 'PENDING' && (
                      <Space style={{ marginTop: 10 }}>
                        <Button size="small" type="primary" icon={<CheckOutlined />} onClick={() => decide(la.id, 'APPROVED')}>
                          Chấp thuận nhận khám
                        </Button>
                        <Popconfirm title="Từ chối sẽ chuyển lịch sang Không đến (BR14)?" onConfirm={() => decide(la.id, 'REJECTED')}>
                          <Button size="small" danger icon={<CloseOutlined />}>
                            Từ chối (Không đến)
                          </Button>
                        </Popconfirm>
                      </Space>
                    )}
                  </Card>
                ))}
              </Space>
            )}
          </Card>
        </Col>
      </Row>
    </div>
  );
};
