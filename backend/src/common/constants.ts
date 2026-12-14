export const ROLE_CODES = {
  ADMIN: 'ADMIN',
  CHAIN_MANAGER: 'CHAIN_MANAGER',
  BRANCH_MANAGER: 'BRANCH_MANAGER',
  DOCTOR: 'DOCTOR',
  RECEPTIONIST: 'RECEPTIONIST',
  PATIENT: 'PATIENT',
} as const;

export type RoleCode = (typeof ROLE_CODES)[keyof typeof ROLE_CODES];

export interface AuthUser {
  userId: string;
  email: string;
  phone: string;
  fullName: string;
  roleCode: RoleCode;
  roleName: string;
  branchId: string | null;
  branchName: string | null;
  doctorId: string | null;
  patientId: string | null;
}

export function formatDateISO(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function addDays(base: Date, days: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d;
}

export function generateCode(prefix: string): string {
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${ymd}-${rand}`;
}

export function normalizeIp(ip?: string | null): string | null {
  if (!ip) return null;
  const cleaned = ip.replace(/^::ffff:/, '').split(',')[0].trim();
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(cleaned) || cleaned.includes(':')) {
    return cleaned;
  }
  return '127.0.0.1';
}
