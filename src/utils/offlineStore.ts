import { AbsenceReason, AttendanceStatus, StudentDashboardResponse } from '../types';

export interface QueuedAttendanceMark {
  id: string;
  subjectId: string;
  slotId: string;
  date: string;
  status: AttendanceStatus;
  reason?: AbsenceReason | null;
  note?: string | null;
  queuedAt: number;
}

const cacheKey = (userId: string) => `dinchariya-cache:${userId}`;
const queueKey = (userId: string) => `dinchariya-queue:${userId}`;

export function saveCachedDashboard(userId: string, data: StudentDashboardResponse): void {
  try {
    window.localStorage.setItem(cacheKey(userId), JSON.stringify({ data, savedAt: Date.now() }));
  } catch {
    // Ignore quota/storage errors
  }
}

export function loadCachedDashboard(userId: string): StudentDashboardResponse | null {
  try {
    const raw = window.localStorage.getItem(cacheKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.data ?? null;
  } catch {
    return null;
  }
}

export function getQueuedMarks(userId: string): QueuedAttendanceMark[] {
  try {
    const raw = window.localStorage.getItem(queueKey(userId));
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function setQueuedMarks(userId: string, items: QueuedAttendanceMark[]): void {
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(queueKey(userId));
    } else {
      window.localStorage.setItem(queueKey(userId), JSON.stringify(items));
    }
  } catch {
    // ignore
  }
}

export function enqueueAttendanceMark(
  userId: string,
  item: Omit<QueuedAttendanceMark, 'id' | 'queuedAt'>
): QueuedAttendanceMark[] {
  const existing = getQueuedMarks(userId);
  const filtered = item.slotId.startsWith('extra-')
    ? existing
    : existing.filter((x) => !(x.date === item.date && x.slotId === item.slotId));
  const next = [
    ...filtered,
    { ...item, id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, queuedAt: Date.now() },
  ];
  setQueuedMarks(userId, next);
  return next;
}

export function clearUserOfflineData(userId?: string): void {
  try {
    if (userId) {
      window.localStorage.removeItem(cacheKey(userId));
      window.localStorage.removeItem(queueKey(userId));
    }
  } catch {
    // ignore
  }
}
