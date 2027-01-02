import {
  AbsenceReason,
  AttendanceStatus,
  AuthUser,
  DayOfWeek,
  SharedTimetableInfo,
  SharedTimetablePreview,
  StudentDashboardResponse,
  Subject,
  TimeSlot,
  TimetableEntry,
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/+$/, '');

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 404 && !data?.error) {
      throw new ApiError(
        'Backend API not reachable (404). Make sure the Node API server is deployed and VITE_API_BASE is configured (or deploy frontend + server together on Render/Railway).',
        404
      );
    }
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

export const api = {
  // Auth
  authConfig: () => request<{ googleClientId: string; aiScanEnabled?: boolean }>('/api/auth/config'),
  me: () => request<{ user: AuthUser }>('/api/auth/me'),
  login: (email: string, password: string) =>
    request<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  loginWithGoogle: (credential: string) =>
    request<{ user: AuthUser }>('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential }),
    }),
  register: (payload: {
    fullName: string;
    email: string;
    password: string;
    rollNumber: string;
    className: string;
    branch: string;
    semester: number;
  }) =>
    request<{ user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  // Personal dashboard & anti-IDOR route
  getMyDashboard: (querySuffix = '') =>
    request<StudentDashboardResponse>(`/api/me/dashboard${querySuffix}`),
  getStudentAttendance: (studentId: string) =>
    request<StudentDashboardResponse>(
      `/api/students/${encodeURIComponent(studentId)}/attendance`
    ),
  updateMySettings: (payload: {
    fullName?: string;
    rollNumber?: string;
    className?: string;
    branch?: string;
    semester?: number;
    targetPercent?: number;
  }) =>
    request<{ user: AuthUser }>('/api/me/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Subjects CRUD
  addSubject: (subject: Omit<Subject, 'id'>) =>
    request<{ subject: Subject }>('/api/me/subjects', {
      method: 'POST',
      body: JSON.stringify(subject),
    }),
  updateSubject: (id: string, patch: Partial<Subject>) =>
    request<{ subject: Subject }>(`/api/me/subjects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteSubject: (id: string) =>
    request<{ ok: boolean }>(`/api/me/subjects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Attendance marking & undo
  markAttendance: (payload: {
    subjectId: string;
    slotId: string;
    date: string;
    status: AttendanceStatus;
    reason?: AbsenceReason | null;
    note?: string | null;
  }) =>
    request<StudentDashboardResponse & { logId: string }>('/api/me/attendance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  undoAttendance: (logId: string) =>
    request<StudentDashboardResponse>(`/api/me/attendance/${encodeURIComponent(logId)}`, {
      method: 'DELETE',
    }),
  markAttendanceBulk: (payload: {
    date: string;
    status: AttendanceStatus;
    entries: { subjectId: string; slotId: string }[];
  }) =>
    request<StudentDashboardResponse>('/api/me/attendance/bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  clearDayAttendance: (date: string, slotIds?: string[]) =>
    request<StudentDashboardResponse>('/api/me/attendance/clear-day', {
      method: 'POST',
      body: JSON.stringify(slotIds ? { date, slotIds } : { date }),
    }),

  // Day-wise timetable CRUD (independent classes & timings per day)
  addDayClass: (payload: {
    day: DayOfWeek;
    subjectId: string;
    start: string;
    end: string;
  }) =>
    request<StudentDashboardResponse>('/api/me/timetable/day-class', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDayClass: (
    entryId: string,
    payload: { day?: DayOfWeek; subjectId?: string; start?: string; end?: string }
  ) =>
    request<StudentDashboardResponse>(
      `/api/me/timetable/day-class/${encodeURIComponent(entryId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),
  deleteDayClass: (entryId: string) =>
    request<StudentDashboardResponse>(
      `/api/me/timetable/day-class/${encodeURIComponent(entryId)}`,
      { method: 'DELETE' }
    ),
  copyDayClasses: (sourceDay: DayOfWeek, targetDays: DayOfWeek[], replace = true) =>
    request<StudentDashboardResponse>('/api/me/timetable/copy-day', {
      method: 'POST',
      body: JSON.stringify({ sourceDay, targetDays, replace }),
    }),

  // Timetable CRUD
  setTimetableCell: (day: DayOfWeek, slotId: string, subjectId: string | null) =>
    request<StudentDashboardResponse>('/api/me/timetable/cell', {
      method: 'PUT',
      body: JSON.stringify({ day, slotId, subjectId }),
    }),
  addTimeSlot: (start: string, end: string) =>
    request<StudentDashboardResponse>('/api/me/timetable/slots', {
      method: 'POST',
      body: JSON.stringify({ start, end }),
    }),
  generateTimeSlots: (slots: { start: string; end: string }[], replaceExisting = false) =>
    request<StudentDashboardResponse>('/api/me/timetable/slots/batch', {
      method: 'POST',
      body: JSON.stringify({ slots, replaceExisting }),
    }),
  deleteTimeSlot: (slotId: string) =>
    request<StudentDashboardResponse>(
      `/api/me/timetable/slots/${encodeURIComponent(slotId)}`,
      { method: 'DELETE' }
    ),
  bulkImportTimetable: (data: {
    subjects: Subject[];
    timeSlots: TimeSlot[];
    timetable: TimetableEntry[];
  }) =>
    request<StudentDashboardResponse>('/api/me/timetable/bulk', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Holidays CRUD
  addHoliday: (date: string, label: string) =>
    request<StudentDashboardResponse>('/api/me/holidays', {
      method: 'POST',
      body: JSON.stringify({ date, label }),
    }),
  deleteHoliday: (holidayId: string) =>
    request<StudentDashboardResponse>(
      `/api/me/holidays/${encodeURIComponent(holidayId)}`,
      { method: 'DELETE' }
    ),

  // Security: change password & delete account
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/api/me/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  deleteAccount: (payload: { password?: string; confirmText?: string }) =>
    request<{ ok: boolean }>('/api/me/account', {
      method: 'DELETE',
      body: JSON.stringify(payload),
    }),

  // Optional server-side OCR
  scanTimetableServer: (base64: string, mimeType: string) =>
    request<{
      slots: { start: string; end: string }[];
      schedule: Record<string, (string | null)[]>;
    }>('/api/me/scan-timetable', {
      method: 'POST',
      body: JSON.stringify({ base64, mimeType }),
    }),

  // Shared section timetable (code-based, metadata only)
  getMySharedTimetable: () =>
    request<{ shared: SharedTimetableInfo | null }>('/api/me/shared-timetable'),
  publishSharedTimetable: (title?: string) =>
    request<{ shared: SharedTimetableInfo }>('/api/me/shared-timetable', {
      method: 'POST',
      body: JSON.stringify(title ? { title } : {}),
    }),
  deleteSharedTimetable: () =>
    request<{ ok: boolean }>('/api/me/shared-timetable', { method: 'DELETE' }),
  previewSharedTimetable: (code: string) =>
    request<{ preview: SharedTimetablePreview }>(
      `/api/shared-timetable/${encodeURIComponent(code)}`
    ),
  joinSharedTimetable: (code: string, replaceExisting = true) =>
    request<StudentDashboardResponse>('/api/me/shared-timetable/join', {
      method: 'POST',
      body: JSON.stringify({ code, replaceExisting }),
    }),

  // Clear personal register
  resetAccount: () =>
    request<StudentDashboardResponse>('/api/me/reset', {
      method: 'POST',
    }),
};
