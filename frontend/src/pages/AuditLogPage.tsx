import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Drawer, Input, Select, Space, Table, Tag, Typography, message } from 'antd';
import { EyeOutlined, LockOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, getErrMsg } from '../api/client';

export const AuditLogPage: React.FC = () => {
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [entityName, setEntityName] = useState<string | undefined>();
  const [selected, setSelected] = useState<any>(null);

  const loadLogs = async () => {
    setLoading(true);
    try {
      const res = await api.get('/audit-logs', {
        params: { search: search || undefined, entityName, limit: 150 },
      });
      setLogs(res.data);
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [entityName]);

  return (
    <div>
      <div className="nks-page-header">
        <div>
          <Typography.Title className="nks-page-title">Nhật ký Kiểm toán Bất biến — Audit Log (FR17)</Typography.Title>
          <Typography.Text type="secondary">
            Chỉ dành riêng cho Quản trị hệ thống (Admin) · Lưu vết bất biến tối thiểu 12 tháng (BR12, NF08)
          </Typography.Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={loadLogs} loading={loading}>
          Làm mới
        </Button>
      </div>

      <Alert
        type="info"
        showIcon
        icon={<LockOutlined />}
        style={{ marginBottom: 14 }}
        message="Chế độ chỉ đọc (Append-Only): PostgreSQL Trigger chặn tuyệt đối mọi thao tác UPDATE / DELETE trên bảng audit_logs (BR12)."
      />

      <Card className="nks-card">
        <Space style={{ marginBottom: 14 }} wrap>
          <Input.Search
            placeholder="Tìm theo hành động, người thao tác, nội dung..."
            allowClear
            style={{ width: 320 }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onSearch={loadLogs}
          />
          <Select
            allowClear
            placeholder="Lọc theo đối tượng (bảng)"
            style={{ width: 220 }}
            value={entityName}
            onChange={setEntityName}
            options={[
              'users',
              'branches',
              'services',
              'doctors',
              'doctor_schedules',
              'patients',
              'followup_requests',
              'appointments',
              'late_approvals',
              'manual_call_logs',
              'HTTP_ENDPOINT',
            ].map((x) => ({ label: x, value: x }))}
          />
        </Space>

        <Table
          rowKey="id"
          size="small"
          loading={loading}
          dataSource={logs}
          scroll={{ x: 920 }}
          columns={[
            {
              title: 'Thời gian',
              dataIndex: 'created_at',
              width: 155,
              render: (v) => dayjs(v).format('DD/MM/YYYY HH:mm:ss'),
            },
            {
              title: 'Hành động',
              dataIndex: 'action',
              render: (v) => (
                <Tag
                  color={
                    v.includes('DENIED') || v.includes('LOCK') || v.includes('FAILED')
                      ? 'red'
                      : v.includes('TRANSFER') || v.includes('CHECKIN')
                        ? 'green'
                        : 'blue'
                  }
                >
                  {v}
                </Tag>
              ),
            },
            {
              title: 'Người thực hiện',
              render: (_, r: any) => (
                <div>
                  <strong>{r.actor_name || 'Hệ thống / Ẩn danh'}</strong>
                  <div>
                    <Tag style={{ fontSize: 10 }}>{r.actor_role}</Tag>
                  </div>
                </div>
              ),
            },
            { title: 'Đối tượng', dataIndex: 'entity_name' },
            { title: 'Chi nhánh', dataIndex: 'branch_name', render: (v) => v || 'Toàn chuỗi' },
            { title: 'IP', dataIndex: 'ip_address', render: (v) => v || '—' },
            {
              title: 'Dữ liệu',
              render: (_, r: any) => (
                <Button size="small" icon={<EyeOutlined />} onClick={() => setSelected(r)}>
                  Chi tiết
                </Button>
              ),
            },
          ]}
        />
      </Card>

      <Drawer
        title={`Chi tiết bản ghi Audit Log — ${selected?.action || ''}`}
        width={560}
        open={!!selected}
        onClose={() => setSelected(null)}
      >
        {selected && (
          <Space direction="vertical" style={{ width: '100%' }}>
            <Typography.Text strong>Dữ liệu trước thay đổi (before_data):</Typography.Text>
            <pre style={{ background: '#f8fafc', padding: 12, borderRadius: 8, fontSize: 12, overflowX: 'auto' }}>
              {JSON.stringify(selected.before_data, null, 2) || 'null'}
            </pre>
            <Typography.Text strong>Dữ liệu sau thay đổi (after_data):</Typography.Text>
            <pre style={{ background: '#f8fafc', padding: 12, borderRadius: 8, fontSize: 12, overflowX: 'auto' }}>
              {JSON.stringify(selected.after_data, null, 2) || 'null'}
            </pre>
          </Space>
        )}
      </Drawer>
    </div>
  );
};
