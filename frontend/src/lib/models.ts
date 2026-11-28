export interface Metadata {
  id: number
  created_at: string
  updated_at: string
}

export interface GroupInput {
  name: string
  faculty: string
  course_number: number
  student_count: number
  is_active: boolean
}

export interface TeacherInput {
  full_name: string
  email: string
  department: string
  position: string | null
  is_active: boolean
}

export interface ClassroomInput {
  building: string
  room_number: string
  capacity: number
  has_projector: boolean
  has_computers: boolean
  is_active: boolean
}

export interface SubjectInput {
  name: string
  code: string | null
  description: string
}

export type Group = GroupInput & Metadata
export type Teacher = TeacherInput & Metadata
export type Classroom = ClassroomInput & Metadata
export type Subject = SubjectInput & Metadata
export type DirectoryRecord = Group | Teacher | Classroom | Subject
export type Resource = "groups" | "teachers" | "classrooms" | "subjects"

export interface GroupFilters {
  course_number?: number
  faculty?: string
  is_active?: boolean
  skip?: number
  limit?: number
}

export interface TeacherFilters {
  department?: string
  is_active?: boolean
  skip?: number
  limit?: number
}

export interface ClassroomFilters {
  building?: string
  min_capacity?: number
  has_projector?: boolean
  has_computers?: boolean
  is_active?: boolean
  skip?: number
  limit?: number
}

export interface SubjectFilters {
  search?: string
  name?: string
  code?: string
  skip?: number
  limit?: number
}

export interface TimeSlot extends Metadata {
  slot_number: number
  start_time: string
  end_time: string
  day_of_week: number
}

export interface TimeSlotFilters {
  day_of_week?: number
  slot_number?: number
  skip?: number
  limit?: number
}

export type WeekParity = "ALWAYS" | "ODD_WEEK" | "EVEN_WEEK"
export type LessonType = "LECTURE" | "SEMINAR" | "LAB"

export interface LessonInput {
  subject_id: number
  teacher_id: number
  group_id: number
  classroom_id: number
  time_slot_id: number
  lesson_type: LessonType
  parity: WeekParity
  specific_date?: string | null
}

export type OccurrenceExceptionAction = "cancel" | "move"

export interface OccurrenceException {
  occurrence_date: string
  action: OccurrenceExceptionAction
  replacement_lesson_id: number | null
}

export interface LessonExceptionCreateInput {
  occurrence_date: string
  action: OccurrenceExceptionAction
  reason: string
  target_date?: string | null
  time_slot_id?: number | null
  classroom_id?: number | null
}

export interface LessonExceptionRead {
  id: number
  lesson_id: number
  occurrence_date: string
  action: OccurrenceExceptionAction
  replacement_lesson_id: number | null
  author_id: number
  reason: string
  created_at: string
}

export interface Lesson extends Metadata {
  subject_id: number
  teacher_id: number
  group_id: number
  classroom_id: number
  time_slot_id: number
  lesson_type: LessonType
  parity: WeekParity
  specific_date: string | null
  exceptions?: OccurrenceException[]
  subject: { id: number; name: string; code?: string | null; description?: string | null } | null
  teacher: (TeacherInput & { id: number }) | null
  group: (GroupInput & { id: number }) | null
  classroom: {
    id: number
    building: string
    room_number: string
    capacity: number
    has_projector: boolean
    has_computers: boolean
    is_active: boolean
  } | null
  time_slot: {
    id: number
    slot_number: number
    start_time: string
    end_time: string
    day_of_week: number
  } | null
}

export interface DaySchedule {
  day_of_week: number
  lessons: Lesson[]
}

export interface GroupScheduleResponse {
  group_id: number
  days: DaySchedule[]
}

export interface AvailableClassroomFilters {
  time_slot_id: number
  parity?: WeekParity
  date?: string
  min_capacity?: number
  requires_projector?: boolean
  requires_computers?: boolean
  building?: string
}

export interface Readiness {
  status: string
  app_name: string
  version: string
  database: string
}

export type UserRole = "admin" | "dispatcher" | "reader"

export interface User {
  id: number
  username: string
  role: UserRole
  is_active: boolean
}

export interface LoginInput {
  username: string
  password: string
}

export interface TokenResponse {
  access_token: string
  token_type: string
  expires_in: number
}

export interface UserCreateInput {
  username: string
  password: string
  role: UserRole
}

export interface UserUpdateInput {
  role?: UserRole
  is_active?: boolean
}

export type ImportBatchStatus = "preview" | "committed" | "failed"

export interface ImportRowError {
  row: number
  field: string
  code: string
  message: string
}

export interface ImportPreviewRow {
  row: number
  status: "valid" | "error"
  group_name: string
  teacher_email: string
  subject_code: string
  classroom_building: string
  classroom_room: string
  day_of_week: number | null
  slot_number: number | null
  lesson_type: LessonType | null
  parity: WeekParity | null
  specific_date: string | null
  group_id: number | null
  teacher_id: number | null
  subject_id: number | null
  classroom_id: number | null
  time_slot_id: number | null
  errors: ImportRowError[]
}

export interface CsvImportBatchResponse {
  batch_id: string
  status: ImportBatchStatus
  can_commit: boolean
  already_committed: boolean
  filename: string | null
  content_hash: string
  total_rows: number
  valid_rows: number
  error_rows: number
  created_count: number
  created_lesson_ids: number[]
  rows: ImportPreviewRow[]
  errors: ImportRowError[]
  created_at: string
  committed_at: string | null
}
