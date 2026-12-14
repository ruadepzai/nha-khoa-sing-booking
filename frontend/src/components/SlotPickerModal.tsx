import React, { useEffect, useState } from 'react';
import { Alert, Button, Col, DatePicker, Empty, Input, Modal, Row, Select, Space, Spin, Tag, Typography, message } from 'antd';
import { CalendarOutlined, CheckCircleFilled, EnvironmentOutlined, MedicineBoxOutlined } from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';
import { api, getErrMsg } from '../api/client';

interface SlotPickerModalProps {
  open: boolean;
  mode: 'book' | 'reschedule';
  title?: string;
  requestId?: string;
  appointmentId?: string;
  defaultBranchId?: string;
  defaultDoctorId?: string | null;
  defaultDate?: string;
  isSameDayWalkin?: boolean;
  onCancel: () => void;
  onSuccess: () => void;
}

export const SlotPickerModal: React.FC<SlotPickerModalProps> = ({
  open,
  mode,
  title,
  requestId,
  appointmentId,
  defaultBranchId,
  defaultDoctorId,
  defaultDate,
  isSameDayWalkin,
  onCancel,
  onSuccess,
}) => {
  const [branches, setBranches] = useState<any[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [branchId, setBranchId] = useState<string | undefined>(defaultBranchId);
  const [doctorId, setDoctorId] = useState<string | undefined>(defaultDoctorId || undefined);
  const [date, setDate] = useState<Dayjs>(defaultDate ? dayjs(defaultDate) : dayjs().add(1, 'day'));
  const [slots, setSlots] = useState<any[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<any>(null);
  const [selectedDoctorForSlot, setSelectedDoctorForSlot] = useState<string | undefined>(undefined);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setBranchId(defaultBranchId);
    setDoctorId(defaultDoctorId || undefined);
    setDate(defaultDate ? dayjs(defaultDate) : dayjs().add(1, 'day'));
    setSelectedSlot(null);
    setSelectedDoctorForSlot(defaultDoctorId || undefined);
    setReason('');

    api.get('/branches', { params: { onlyActive: true } }).then((r) => {
      setBranches(r.data);
      if (!defaultBranchId && r.data[0]) setBranchId(r.data[0].id);
    });
  }, [open, defaultBranchId, defaultDoctorId, defaultDate]);

  useEffect(() => {
    if (!open || !branchId) return;
    api.get('/doctors', { params: { branchId, status: 'ACTIVE' } }).then((r) => setDoctors(r.data));
  }, [open, branchId]);

  useEffect(() => {
    if (!open || !branchId || !date) return;
    setLoadingSlots(true);
    setSelectedSlot(null);
    api
      .get('/slots/available', {
        params: { branchId, date: date.format('YYYY-MM-DD'), doctorId: doctorId || undefined },
      })
      .then((r) => setSlots(r.data.slots || []))
      .catch((e) => message.error(getErrMsg(e)))
      .finally(() => setLoadingSlots(false));
  }, [open, branchId, date, doctorId]);

  const handleConfirm = async () => {
    if (!selectedSlot || !branchId) {
      message.warning('Vui lòng chọn một khung giờ trống.');
      return;
    }
    setSubmitting(true);
    try {
      const chosenDoc =
        selectedDoctorForSlot !== undefined
          ? selectedDoctorForSlot || null
          : doctorId || selectedSlot.availableDoctors?.[0]?.doctorId || null;

      if (mode === 'book') {
        await api.post('/appointments', {
          requestId,
          branchId,
          doctorId: chosenDoc,
          appointmentDate: date.format('YYYY-MM-DD'),
          timeSlotId: selectedSlot.timeSlotId,
          isSameDayWalkin,
        });
        message.success('Đặt lịch tái khám thành công (BR06 — chống trùng nguyên tử)! Email xác nhận đã được gửi.');
      } else {
        await api.patch(`/appointments/${appointmentId}/reschedule`, {
          branchId,
          doctorId: chosenDoc,
          appointmentDate: date.format('YYYY-MM-DD'),
          timeSlotId: selectedSlot.timeSlotId,
          reason: reason || 'Thay đổi khung giờ tái khám',
        });
        message.success('Thay đổi lịch hẹn thành công! Slot cũ đã được giải phóng và gửi Email thông báo.');
      }
      onSuccess();
    } catch (e) {
      message.error(getErrMsg(e));
    } finally {
      setSubmitting(false);
    }
  };

  const availCount = slots.filter((s) => s.status === 'AVAILABLE').length;

  return (
    <Modal
      title={title || (mode === 'book' ? 'Chọn khung giờ trống & Đặt lịch tái khám (FR10–FR11)' : 'Thay đổi lịch hẹn tái khám (FR12)')}
      open={open}
      onCancel={onCancel}
      width={720}
      okText={mode === 'book' ? 'Xác nhận đặt lịch' : 'Xác nhận đổi lịch'}
      cancelText="Hủy"
      confirmLoading={submitting}
      onOk={handleConfirm}
    >
      <Space direction="vertical" style={{ width: '100%' }} size={14}>
        <Alert
          type="info"
          showIcon
          message="Tra cứu lịch trống liên thông 4 chi nhánh (FR10 — ẩn hoàn toàn PII bệnh nhân khác). Hệ thống kiểm tra chống trùng nguyên tử (BR06) khi xác nhận."
        />

        <Row gutter={[10, 10]}>
          <Col xs={24} sm={9}>
            <Typography.Text strong style={{ fontSize: 12 }}>
              <EnvironmentOutlined /> 1. Chọn chi nhánh
            </Typography.Text>
            <Select
              style={{ width: '100%', marginTop: 4 }}
              value={branchId}
              onChange={(v) => {
                setBranchId(v);
                setDoctorId(undefined);
              }}
              options={branches.map((b) => ({ label: b.name, value: b.id }))}
            />
          </Col>
          <Col xs={12} sm={7}>
            <Typography.Text strong style={{ fontSize: 12 }}>
              <CalendarOutlined /> 2. Chọn ngày khám
            </Typography.Text>
            <DatePicker
              style={{ width: '100%', marginTop: 4 }}
              value={date}
              format="YYYY-MM-DD"
              disabledDate={(cur) => cur && cur < dayjs().startOf('day')}
              onChange={(d) => d && setDate(d)}
            />
          </Col>
          <Col xs={12} sm={8}>
            <Typography.Text strong style={{ fontSize: 12 }}>
              <MedicineBoxOutlined /> Lọc bác sĩ (tùy chọn)
            </Typography.Text>
            <Select
              allowClear
              placeholder="Tất cả bác sĩ trống"
              style={{ width: '100%', marginTop: 4 }}
              value={doctorId}
              onChange={setDoctorId}
              options={doctors.map((d) => ({ label: d.full_name, value: d.id }))}
            />
          </Col>
        </Row>

        <div>
          <Space style={{ justifyContent: 'space-between', width: '100%', marginBottom: 8 }}>
            <Typography.Text strong>3. Chọn khung giờ trống ({availCount} khung giờ khả dụng):</Typography.Text>
            <Space size={6}>
              <Tag color="green">Còn trống</Tag>
              <Tag color="default">Đã kín / Nghỉ</Tag>
            </Space>
          </Space>

          {loadingSlots ? (
            <div style={{ textAlign: 'center', padding: 30 }}>
              <Spin />
            </div>
          ) : slots.length === 0 ? (
            <Empty description="Không có dữ liệu khung giờ cho ngày đã chọn" />
          ) : (
            <Row gutter={[8, 8]}>
              {slots.map((s) => {
                const isAvail = s.status === 'AVAILABLE';
                const isSel = selectedSlot?.timeSlotId === s.timeSlotId;
                return (
                  <Col xs={8} sm={6} key={s.timeSlotId}>
                    <Button
                      block
                      disabled={!isAvail}
                      type={isSel ? 'primary' : 'default'}
                      className="nks-slot-btn"
                      onClick={() => {
                        setSelectedSlot(s);
                        setSelectedDoctorForSlot(doctorId || s.availableDoctors?.[0]?.doctorId || undefined);
                      }}
                    >
                      <div>
                        {isSel && <CheckCircleFilled style={{ marginRight: 4 }} />}
                        {s.startTime} – {s.endTime}
                      </div>
                      <div style={{ fontSize: 10, fontWeight: 400, opacity: 0.85 }}>
                        {isAvail ? `${s.availableDoctors.length} BS trống` : 'Hết lịch'}
                      </div>
                    </Button>
                  </Col>
                );
              })}
            </Row>
          )}
        </div>

        {selectedSlot && (
          <div style={{ background: '#f3f8f9', padding: 12, borderRadius: 8 }}>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              Bác sĩ phụ trách khung giờ {selectedSlot.startTime} – {selectedSlot.endTime}:
            </Typography.Text>
            <Select
              allowClear
              placeholder="Để trống nếu đặt linh hoạt (Lễ tân gán sau — BR16)"
              style={{ width: '100%' }}
              value={selectedDoctorForSlot}
              onChange={(v) => setSelectedDoctorForSlot(v || '')}
              options={[
                { label: '— Đặt linh hoạt (Chờ lễ tân gán bác sĩ) —', value: '' },
                ...(selectedSlot.availableDoctors || []).map((d: any) => ({
                  label: `${d.doctorName} (${d.specialty})`,
                  value: d.doctorId,
                })),
              ]}
            />
          </div>
        )}

        {mode === 'reschedule' && (
          <div>
            <Typography.Text strong style={{ fontSize: 12 }}>
              Lý do thay đổi lịch (bắt buộc nếu Bác sĩ chủ động đổi):
            </Typography.Text>
            <Input
              style={{ marginTop: 4 }}
              placeholder="VD: Bệnh nhân bận công tác, đề nghị dời sang ngày hôm sau..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
        )}
      </Space>
    </Modal>
  );
};
