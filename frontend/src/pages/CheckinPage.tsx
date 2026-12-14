import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Input,
  Modal,
  Radio,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  ReloadOutlined,
  SearchOutlined,
  SwapOutlined,
  UserSwitchOutlined,
} from '@ant-design/icons';
import { api, getErrMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { SlotPickerModal } from '../components/SlotPickerModal';

export const CheckinPage: React.FC = () => {
  const { user } = useAuth();
  const [branches, setBranches] = useState<any[]>([]);
  const [activeBranchId, setActiveBranchId] = useState<string | undefined>(user?.branchId || undefined);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [lookupData, setLookupData] = useState<any>(null);
  const [eodPending, setEodPending] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  // Mô phỏng thời điểm bệnh nhân đến quầy để kiểm thử trọn vẹn BR13 (-30/+15p) & BR14 (>15p)
  const [arrivalMode, setArrivalMode] = useState<'ontime' | 'early' | 'late' | 'realtime'>('ontime');
  const [assignModal, setAssignModal] = useState<any>(null);
  const [assignDocId, setAssignDocId] = useState<string | undefined>();
  const [sameDayReq, setSameDayReq] = useState<any>(null);
  const [selectedNoShowIds, setSelectedNoShowIds] = useState<React.Key[]>([]);

  const loadInit = async () => {
    const [bRes, dRes] = await Promise.all([
      api.get('/branches', { params: { onlyActive: true } }),
      api.get('/doctors', { params: { status: 'ACTIVE' } }),
    ]);
    setBranches(bRes.data);
    setDoctors(dRes.data);
    const chosenBranch = user?.branchId || bRes.data[0]?.id;
    setActiveBranchId(chosenBranch);
    if (chosenBranch) {
      await doLookup('', chosenBranch);
      await loadEod();
    }
  };

  const doLookup = async (q = searchQ, bId = activeBranchId) => {
    if (!bId) return;
    setLoading(true);
    try {
      const res = await api.get('/checkin/lookup', { params: { q: q || undefined, branchId: bId } });
      setLookupData(res.data);
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setLoading(false);
    }
  };

  const loadEod = async () => {
    try {
      const res = await api.get('/checkin/eod-pending');
      setEodPending(res.data);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadInit();
  }, []);

  const getOffsetParam = () => {
    if (arrivalMode === 'ontime') return 0;
    if (arrivalMode === 'early') return -40; // Sớm hơn 30 phút -> kích hoạt BR13
    if (arrivalMode === 'late') return 25; // Trễ > 15 phút -> kích hoạt BR14
    return undefined;
  };

  const handleCheckin = async (appt: any) => {
    try {
      const res = await api.post(`/checkin/${appt.id}/check-in`, {
        simulatedOffsetMinutes: getOffsetParam(),
      });
      message.success(res.data.message);
      doLookup();
      loadEod();
    } catch (e: any) {
      const data = e?.response?.data;
      if (data?.code === 'LATE_APPROVAL_REQUIRED') {
        Modal.confirm({
          title: 'Bệnh nhân đến trễ > 15 phút (BR14)',
          icon: <ExclamationCircleOutlined />,
          content: `${data.message} Bạn có muốn gửi yêu cầu phê duyệt khám muộn ngay tới bác sĩ phụ trách không?`,
          okText: 'Gửi bác sĩ phê duyệt',
          cancelText: 'Đóng',
          onOk: async () => {
            await api.post(`/checkin/${appt.id}/late-approval`, { lateMinutes: data.lateMinutes || 25 });
            message.info('Đã gửi yêu cầu phê duyệt khám muộn tới bác sĩ (BR14)! Chờ bác sĩ đồng ý để tiếp tục check-in.');
            doLookup();
          },
        });
      } else {
        message.error(getErrMsg(e));
      }
    }
  };

  const handleTransferBranch = async (oldAppointmentId: string) => {
    try {
      const res = await api.post('/checkin/transfer-branch', {
        oldAppointmentId,
        branchId: activeBranchId,
      });
      message.success(res.data.message, 6);
      setSearchQ('');
      await doLookup('', activeBranchId);
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const handleAssignDoctor = async () => {
    if (!assignDocId || !assignModal) return;
    try {
      await api.patch(`/appointments/${assignModal.id}/assign-doctor`, { doctorId: assignDocId });
      message.success('Đã gán bác sĩ trống cùng giờ thành công (BR16)!');
      setAssignModal(null);
      setAssignDocId(undefined);
      doLookup();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  const handleMarkNoShow = async () => {
    if (selectedNoShowIds.length === 0) return;
    try {
      const res = await api.post('/checkin/mark-no-show', { appointmentIds: selectedNoShowIds });
      message.success(`Đã chốt Không đến (BR21) cho ${res.data.count} lịch hẹn và hoàn yêu cầu về Đang xử lý!`);
      setSelectedNoShowIds([]);
      loadEod();
      doLookup();
    } catch (e) {
      message.error(getErrMsg(e));
    }
  };

  return (
    <div>
      <div className="nks-page-header">
        <div>
          <Typography.Title className="nks-page-title">Quầy Tiếp nhận Bệnh nhân — Check-in (FR13 — QT05)</Typography.Title>
          <Typography.Text type="secondary">
            Đầy đủ 9 quy tắc nghiệp vụ tiếp nhận: Khung -30/+15p (BR13), Duyệt muộn (BR14), Sai CN ẩn PII (BR15), Gán BS (BR16),
            Đặt thay trong ngày (BR18), Chuyển cơ sở nguyên tử (BR19), Chốt Không đến cuối ngày (BR21)
          </Typography.Text>
        </div>
        <Space>
          {!user?.branchId && (
            <Select
              style={{ width: 250 }}
              value={activeBranchId}
              onChange={(v) => {
                setActiveBranchId(v);
                doLookup(searchQ, v);
              }}
              options={branches.map((b) => ({ label: b.name, value: b.id }))}
            />
          )}
          <Button icon={<ReloadOutlined />} onClick={() => doLookup()}>
            Làm mới
          </Button>
        </Space>
      </div>

      <Card className="nks-card">
        <Tabs
          items={[
            {
              key: 'checkin',
              label: `Tiếp nhận tại quầy (${lookupData?.localAppointments?.length || 0} lịch hôm nay)`,
              children: (
                <Space direction="vertical" style={{ width: '100%' }} size={14}>
                  <Space wrap style={{ justifyContent: 'space-between', width: '100%' }}>
                    <Input.Search
                      size="large"
                      style={{ width: 420, maxWidth: '100%' }}
                      placeholder="Nhập SĐT, Họ tên hoặc Mã lịch (VD thử sai CN: 0988222001)..."
                      enterButton={
                        <>
                          <SearchOutlined /> Tra cứu
                        </>
                      }
                      allowClear
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      onSearch={(v) => doLookup(v)}
                    />

                    <Space>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        Chế độ khung giờ Check-in:
                      </Typography.Text>
                      <Radio.Group
                        size="small"
                        value={arrivalMode}
                        onChange={(e) => setArrivalMode(e.target.value)}
                        optionType="button"
                        options={[
                          { label: 'Đúng khung (0p)', value: 'ontime' },
                          { label: 'Sớm 40p (BR13)', value: 'early' },
                          { label: 'Trễ 25p (BR14)', value: 'late' },
                          { label: 'Giờ thực tế', value: 'realtime' },
                        ]}
                      />
                    </Space>
                  </Space>

                  {/* BR15: Cảnh báo Sai chi nhánh ẩn PII + Nút Chuyển cơ sở nguyên tử BR19 */}
                  {lookupData?.wrongBranchAlert && (
                    <Alert
                      type="warning"
                      showIcon
                      message={<strong>Phát hiện sai chi nhánh (BR15 — ẩn thông tin cá nhân): {lookupData.wrongBranchAlert.message}</strong>}
                      description="Để bảo mật dữ liệu liên chi nhánh (BR01/BR15), hệ thống không hiển thị PII, bác sĩ hay dịch vụ của chi nhánh khác. Nếu bệnh nhân muốn khám tại chi nhánh hiện tại, nhấn nút Chuyển cơ sở nguyên tử (BR19)."
                      action={
                        <Button
                          type="primary"
                          icon={<SwapOutlined />}
                          onClick={() => handleTransferBranch(lookupData.wrongBranchAlert.appointmentId)}
                        >
                          Chuyển cơ sở nguyên tử (BR19)
                        </Button>
                      }
                    />
                  )}

                  {/* BR18: Yêu cầu Đang xử lý đến hạn hôm nay/quá hạn -> cho phép đặt thay trong ngày */}
                  {lookupData?.eligibleSameDayRequests?.length > 0 && (
                    <Alert
                      type="info"
                      showIcon
                      message="Tìm thấy yêu cầu tái khám Đang xử lý đến hạn hôm nay / quá hạn — Hỗ trợ đặt thay lịch trong ngày (BR18)"
                      description={
                        <Space direction="vertical" style={{ width: '100%', marginTop: 6 }}>
                          {lookupData.eligibleSameDayRequests.map((fr: any) => (
                            <Space key={fr.id} style={{ justifyContent: 'space-between', width: '100%' }}>
                              <span>
                                <strong>{fr.patient_name}</strong> ({fr.patient_phone}) — {fr.service_name} (Dự kiến:{' '}
                                {fr.expected_date_str})
                              </span>
                              <Button size="small" type="primary" onClick={() => setSameDayReq(fr)}>
                                Đặt thay lịch trong ngày (BR18)
                              </Button>
                            </Space>
                          ))}
                        </Space>
                      }
                    />
                  )}

                  <Table
                    rowKey="id"
                    size="small"
                    loading={loading}
                    dataSource={lookupData?.localAppointments || []}
                    scroll={{ x: 960 }}
                    columns={[
                      { title: 'Giờ hẹn', dataIndex: 'start_time_str', render: (v) => <strong style={{ color: '#0b6e78', fontSize: 15 }}>{v}</strong> },
                      { title: 'Mã lịch', dataIndex: 'appointment_code' },
                      {
                        title: 'Bệnh nhân',
                        render: (_, r: any) => (
                          <div>
                            <strong>{r.patient_name}</strong>
                            <div style={{ fontSize: 12, color: '#64748b' }}>
                              {r.patient_phone} {r.patient_dob ? `· NS: ${r.patient_dob}` : ''}
                            </div>
                          </div>
                        ),
                      },
                      { title: 'Dịch vụ', dataIndex: 'service_name' },
                      {
                        title: 'Bác sĩ',
                        dataIndex: 'doctor_name',
                        render: (v) => v || <Tag color="orange">Chưa gán BS (BR16)</Tag>,
                      },
                      {
                        title: 'Trạng thái',
                        dataIndex: 'status',
                        render: (s, r: any) => (
                          <Space direction="vertical" size={2}>
                            <Tag color={s === 'CHECKED_IN' ? 'green' : s === 'CONFIRMED' ? 'blue' : 'gold'}>
                              {s === 'CHECKED_IN' ? 'Đã đến (Vào hàng chờ)' : s === 'CONFIRMED' ? 'Đã xác nhận' : 'Đã đặt'}
                            </Tag>
                            {r.late_approval_decision && (
                              <Tag color={r.late_approval_decision === 'APPROVED' ? 'green' : r.late_approval_decision === 'PENDING' ? 'orange' : 'red'}>
                                Duyệt muộn: {r.late_approval_decision}
                              </Tag>
                            )}
                          </Space>
                        ),
                      },
                      {
                        title: 'Thao tác tại quầy',
                        render: (_, r: any) =>
                          r.status === 'CHECKED_IN' ? (
                            <Tag color="green">Đã hoàn tất Check-in</Tag>
                          ) : (
                            <Space size={6}>
                              {!r.doctor_id && (
                                <Button
                                  size="small"
                                  icon={<UserSwitchOutlined />}
                                  onClick={() => {
                                    setAssignModal(r);
                                    setAssignDocId(undefined);
                                  }}
                                >
                                  Gán BS (BR16)
                                </Button>
                              )}
                              <Button
                                size="small"
                                type="primary"
                                icon={<CheckCircleOutlined />}
                                onClick={() => handleCheckin(r)}
                              >
                                Ghi nhận Đã đến
                              </Button>
                            </Space>
                          ),
                      },
                    ]}
                  />
                </Space>
              ),
            },
            {
              key: 'eod',
              label: `Chốt Không đến cuối ngày — BR21 (${eodPending.length})`,
              children: (
                <Space direction="vertical" style={{ width: '100%' }} size={12}>
                  <Space style={{ justifyContent: 'space-between', width: '100%' }}>
                    <Typography.Text type="secondary">
                      Danh sách lịch hẹn đến ngày hôm nay nhưng chưa tiếp nhận. Chốt Không đến sẽ tự động hoàn yêu cầu về Đang xử lý (BR09).
                    </Typography.Text>
                    <Button
                      danger
                      type="primary"
                      icon={<ClockCircleOutlined />}
                      disabled={selectedNoShowIds.length === 0}
                      onClick={handleMarkNoShow}
                    >
                      Chốt Không đến ({selectedNoShowIds.length})
                    </Button>
                  </Space>
                  <Table
                    rowKey="id"
                    size="small"
                    rowSelection={{
                      selectedRowKeys: selectedNoShowIds,
                      onChange: setSelectedNoShowIds,
                    }}
                    dataSource={eodPending}
                    columns={[
                      { title: 'Ngày / Giờ', render: (_, r: any) => `${r.appointment_date_str} ${r.start_time_str}` },
                      { title: 'Mã lịch', dataIndex: 'appointment_code' },
                      { title: 'Bệnh nhân', render: (_, r: any) => `${r.patient_name} (${r.patient_phone})` },
                      { title: 'Dịch vụ', dataIndex: 'service_name' },
                      { title: 'Bác sĩ', dataIndex: 'doctor_name', render: (v) => v || 'Chưa gán' },
                    ]}
                  />
                </Space>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title={`Gán bác sĩ trống cùng giờ — ${assignModal?.appointment_code || ''} (BR16)`}
        open={!!assignModal}
        onCancel={() => setAssignModal(null)}
        onOk={handleAssignDoctor}
        okText="Gán bác sĩ"
      >
        <Select
          style={{ width: '100%' }}
          placeholder="Chọn bác sĩ tại chi nhánh hiện tại"
          value={assignDocId}
          onChange={setAssignDocId}
          options={doctors
            .filter((d) => d.branch_id === assignModal?.branch_id)
            .map((d) => ({ label: `${d.full_name} — ${d.specialty}`, value: d.id }))}
        />
      </Modal>

      <SlotPickerModal
        open={!!sameDayReq}
        mode="book"
        title={`Đặt thay lịch trong ngày (BR18) — ${sameDayReq?.patient_name || ''}`}
        requestId={sameDayReq?.id}
        defaultBranchId={activeBranchId}
        defaultDate={new Date().toISOString().slice(0, 10)}
        isSameDayWalkin
        onCancel={() => setSameDayReq(null)}
        onSuccess={() => {
          setSameDayReq(null);
          doLookup();
        }}
      />
    </div>
  );
};
