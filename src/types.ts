export type SubjectColor = 'sky' | 'peach' | 'mint' | 'lavender' | 'coral' | 'highlight';

export type DayOfWeek = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat';

export type AttendanceStatus = 'present' | 'absent' | 'cancelled';

export type AbsenceReason = 'medical' | 'od' | 'personal';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  rollNumber: string;
  className: string;
  branch: string;
  semester: number;
  targetPercent: number;
  authProvider?: 'password' | 'google';
  hasPassword?: boolean;
  needsOnboarding?: boolean;
  createdAt: number;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  type: 'Lecture' | 'Lab' | 'Tutorial';
  color: SubjectColor;
  present: number;
  total: number;
  targetOverride?: number;
  weight?: number;
}

export interface TimeSlot {
  id: string;
  start: string;
  end: string;
  label: string;
}

export interface TimetableEntry {
  id: string;
  day: DayOfWeek;
  slotId: string;
  subjectId: string;
  start?: string;
  end?: string;
  label?: string;
}

export interface AttendanceLog {
  id: string;
  date: string;
  slotId: string;
  subjectId: string;
  status: AttendanceStatus;
  note?: string | null;
  reason?: AbsenceReason;
  units?: number;
  timestamp: number;
}

export interface AppSettings {
  studentName: string;
  targetPercent: number;
  notificationsEnabled: boolean;
  includeSaturdayInTrip: boolean;
  geminiApiKey?: string;
}

export interface AppState {
  subjects: Subject[];
  timeSlots: TimeSlot[];
  timetable: TimetableEntry[];
  logs: AttendanceLog[];
  settings: AppSettings;
}

export type TabId = 'today' | 'subjects' | 'timetable' | 'trip';

export interface Holiday {
  id: string;
  date: string; // YYYY-MM-DD
  label: string;
}

export interface StudentDashboardResponse {
  user: AuthUser;
  subjects: Subject[];
  timeSlots: TimeSlot[];
  timetable: TimetableEntry[];
  logs: AttendanceLog[];
  holidays?: Holiday[];
  settings: AppSettings;
}

export interface SharedTimetableInfo {
  code: string;
  title: string;
  joinCount: number;
  subjectCount: number;
  classCount: number;
  updatedAt: number;
}

export interface SharedTimetablePreview {
  code: string;
  title: string;
  joinCount: number;
  updatedAt: number;
  subjectCount: number;
  classCount: number;
  subjects: { code: string; name: string; type: 'Lecture' | 'Lab' | 'Tutorial'; color: SubjectColor }[];
  timetable: { day: DayOfWeek; start: string; end: string; label: string; subjectCode: string }[];
}
