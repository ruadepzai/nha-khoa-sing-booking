import React, { useEffect, useState } from 'react';
import { Button, Card, Col, Progress, Row, Select, Space, Statistic, Table, Tag, Typography, message } from 'antd';
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  DownloadOutlined,
  FileTextOutlined,
  MailOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, getErrMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';

const PIE_COLORS = ['#0b6e78', '#0ea5e9', '#f59e0b', '#ef4444'];

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const [data, setData] = useState<any>(null);
  const [branches, setBranches] = useState<any[]>([]);
  const [branchId, setBranchId] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);

  const loadData = async (bId?: string) => {
    setLoading(true);
    try {
      const [dashRes, brRes] = await Promise.all([
        api.get('/reports/dashboard', { params: bId ? { branchId: bId } : {} }),
        api.get('/branches'),
      ]);
      setData(dashRes.data);
      setBranches(brRes.data);
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(branchId);
  }, [branchId]);

  const handleExportCsv = async () => {
    try {
      const res = await api.get('/reports/export', {
        params: branchId ? { branchId } : {},
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'BaoCao_TaiKham_NhaKhoaSing.csv');
      document.body.appendChild(link);
      link.click();
      link.remove();
      message.success('Đã xuất báo cáo Excel/CSV thành công (FR16)!');
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const kpi = data?.kpi || {};
  const emailStats = data?.emailStats || {};

  const pieData = [
    { name: 'Đã hoàn thành', value: kpi.completed || 0 },
    { name: 'Đã đặt lịch', value: kpi.scheduled || 0 },
    { name: 'Đang xử lý', value: kpi.in_progress || 0 },
    { name: 'Hủy / Từ chối', value: kpi.cancelled_requests || 0 },
  ].filter((x) => x.value > 0);

  return (
    <div>
      <div className="nks-page-header">
        <div>
          <Typography.Title className="nks-page-title">Dashboard & Báo cáo Thống kê (FR16)</Typography.Title>
          <Typography.Text type="secondary">
            {user?.roleCode === 'BRANCH_MANAGER'
              ? `Phạm vi dữ liệu tự động khóa theo chi nhánh: ${user.branchName} (BR01)`
              : 'Tổng hợp số liệu tái khám toàn chuỗi 4 chi nhánh Nha khoa Sing tại Hà Nội'}
          </Typography.Text>
        </div>

        <Space wrap>
          {user?.roleCode !== 'BRANCH_MANAGER' && (
            <Select
              allowClear
              placeholder="Tất cả 4 chi nhánh"
              style={{ width: 250 }}
              value={branchId}
              onChange={(v) => setBranchId(v)}
              options={branches.map((b) => ({ label: b.name, value: b.id }))}
            />
          )}
          <Button icon={<ReloadOutlined />} onClick={() => loadData(branchId)} loading={loading}>
            Làm mới
          </Button>
          <Button type="primary" icon={<DownloadOutlined />} onClick={handleExportCsv}>
            Xuất báo cáo Excel / CSV
          </Button>
        </Space>
      </div>

      <Row gutter={[14, 14]} style={{ marginBottom: 18 }}>
        <Col xs={12} md={6}>
          <Card className="nks-kpi-card">
            <Statistic
              title="Tổng yêu cầu tái khám"
              value={kpi.total_requests || 0}
              prefix={<FileTextOutlined style={{ color: '#0b6e78' }} />}
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card className="nks-kpi-card">
            <Statistic
              title="Tỷ lệ hoàn thành tái khám"
              value={kpi.completionRate || 0}
              suffix="%"
              valueStyle={{ color: '#059669' }}
              prefix={<CheckCircleOutlined />}
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card className="nks-kpi-card">
            <Statistic
              title="Yêu cầu quá hạn (BR10)"
              value={kpi.overdue_count || 0}
              valueStyle={{ color: '#d97706' }}
              prefix={<ClockCircleOutlined />}
            />
          </Card>
        </Col>
        <Col xs={12} md={6}>
          <Card className="nks-kpi-card">
            <Statistic
              title="Không đến (No-show) / Hủy"
              value={`${kpi.no_show || 0} / ${kpi.cancelled_appointments || 0}`}
              valueStyle={{ color: '#dc2626' }}
              prefix={<CloseCircleOutlined />}
            />
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]} style={{ marginBottom: 18 }}>
        <Col xs={24} lg={15}>
          <Card className="nks-card" title="So sánh hiệu suất tái khám theo Chi nhánh">
            <div style={{ width: '100%', height: 290 }}>
              <ResponsiveContainer>
                <BarChart data={data?.branchStats || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5eef0" />
                  <XAxis dataKey="code" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="total_requests" name="Tổng yêu cầu" fill="#0b6e78" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="completed" name="Hoàn thành" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="scheduled" name="Đã đặt lịch" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="overdue" name="Quá hạn" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </Col>

        <Col xs={24} lg={9}>
          <Card className="nks-card" title="Cơ cấu trạng thái yêu cầu & Email (BR11)">
            <div style={{ width: '100%', height: 200 }}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={72} label>
                    {pieData.map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div style={{ borderTop: '1px solid #eef4f6', paddingTop: 10 }}>
              <Space style={{ justifyContent: 'space-between', width: '100%' }}>
                <span>
                  <MailOutlined style={{ color: '#0b6e78', marginRight: 6 }} />
                  <strong>Email tự động (FR15):</strong>
                </span>
                <Space size={4}>
                  <Tag color="green">Đã gửi: {emailStats.sent || 0}</Tag>
                  <Tag color="orange">Chờ: {emailStats.pending || 0}</Tag>
                  <Tag color="red">Lỗi: {emailStats.failed || 0}</Tag>
                </Space>
              </Space>
              <Progress
                percent={emailStats.total ? Math.round((emailStats.sent / emailStats.total) * 100) : 100}
                size="small"
                strokeColor="#0b6e78"
                style={{ marginTop: 6 }}
              />
            </div>
          </Card>
        </Col>
      </Row>

      <Card className="nks-card" title="Thống kê chi tiết theo Bác sĩ">
        <Table
          rowKey="id"
          size="small"
          loading={loading}
          dataSource={data?.doctorStats || []}
          pagination={{ pageSize: 8 }}
          scroll={{ x: 700 }}
          columns={[
            { title: 'Bác sĩ', dataIndex: 'doctor_name', render: (v) => <strong>{v}</strong> },
            { title: 'Chuyên khoa', dataIndex: 'specialty' },
            { title: 'Chi nhánh', dataIndex: 'branch_name' },
            { title: 'Tổng chỉ định', dataIndex: 'total_requests', align: 'center' },
            {
              title: 'Hoàn thành',
              dataIndex: 'completed',
              align: 'center',
              render: (v) => <Tag color="green">{v}</Tag>,
            },
            {
              title: 'Quá hạn',
              dataIndex: 'overdue',
              align: 'center',
              render: (v) => <Tag color={v > 0 ? 'orange' : 'default'}>{v}</Tag>,
            },
            {
              title: 'Không đến',
              dataIndex: 'no_show_count',
              align: 'center',
              render: (v) => <Tag color={v > 0 ? 'red' : 'default'}>{v}</Tag>,
            },
          ]}
        />
      </Card>
    </div>
  );
};
