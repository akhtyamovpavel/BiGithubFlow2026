import { ApiError, errorMessage } from "@/lib/api"
import type { CsvImportBatchResponse, ImportRowError } from "@/lib/models"

export const CSV_FIELD_LABELS: Record<string, string> = {
  group_name: "Группа",
  teacher_email: "Преподаватель",
  subject_code: "Предмет",
  classroom_building: "Корпус",
  classroom_room: "Аудитория",
  day_of_week: "День недели",
  slot_number: "Пара",
  lesson_type: "Тип занятия",
  parity: "Чётность",
  specific_date: "Дата",
  file: "Файл",
}

export const IMPORT_DAY_LABELS: Record<number, string> = {
  1: "Пн",
  2: "Вт",
  3: "Ср",
  4: "Чт",
  5: "Пт",
  6: "Сб",
  7: "Вс",
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  return `csv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function isCsvImportBatchResponse(value: unknown): value is CsvImportBatchResponse {
  if (!value || typeof value !== "object") {
    return false
  }
  const obj = value as Record<string, unknown>
  return (
    typeof obj.batch_id === "string" &&
    typeof obj.status === "string" &&
    typeof obj.can_commit === "boolean" &&
    Array.isArray(obj.rows) &&
    Array.isArray(obj.errors)
  )
}

const ROW_ERROR_TEXT: Record<string, string> = {
  REQUIRED: "обязательное поле не заполнено",
  UNKNOWN_GROUP: "учебная группа не найдена",
  UNKNOWN_TEACHER: "преподаватель с таким email не найден",
  UNKNOWN_SUBJECT: "дисциплина не найдена",
  AMBIGUOUS_SUBJECT: "найдено несколько дисциплин с таким названием, укажи код",
  UNKNOWN_CLASSROOM: "аудитория не найдена",
  UNKNOWN_TIME_SLOT: "временной слот не найден",
  INVALID_INT: "должно быть целым числом",
  OUT_OF_RANGE: "значение вне допустимого диапазона (1–7)",
  INVALID_LESSON_TYPE: "допустимы значения LECTURE, SEMINAR, LAB",
  INVALID_PARITY: "допустимы значения ALWAYS, ODD_WEEK, EVEN_WEEK",
  INVALID_DATE: "некорректная дата (нужен формат ГГГГ-ММ-ДД)",
  DATE_WEEKDAY_MISMATCH: "день недели даты не совпадает с указанным днём",
  TEACHER_BUSY: "преподаватель уже занят в этом слоте",
  CLASSROOM_BUSY: "аудитория уже занята в этом слоте",
  CAPACITY_EXCEEDED: "вместимость аудитории меньше размера группы",
  GROUP_BUSY: "учебная группа уже занята в этом слоте",
}

const FILE_CONFLICT_LABELS: Record<string, string> = {
  FILE_TEACHER_CONFLICT: "конфликт преподавателя в файле",
  FILE_CLASSROOM_CONFLICT: "конфликт аудитории в файле",
  FILE_GROUP_CONFLICT: "конфликт группы в файле",
}

export function formatImportRowError(err: ImportRowError): string {
  const field = CSV_FIELD_LABELS[err.field] || err.field
  const fileConflict = FILE_CONFLICT_LABELS[err.code]
  if (fileConflict) {
    const match = err.message.match(/row (\d+)/i)
    return `${field}: ${fileConflict}${match ? ` со строкой ${match[1]}` : ""}`
  }
  return `${field}: ${ROW_ERROR_TEXT[err.code] || err.message}`
}

export function formatCsvImportError(error: unknown): string {
  if (!(error instanceof ApiError)) {
    return errorMessage(error)
  }
  const detail =
    error.data && typeof error.data === "object" && "detail" in error.data
      ? (error.data as { detail?: unknown }).detail
      : undefined
  if (error.status === 413) {
    return "Размер CSV-файла превышает допустимый лимит (1 МБ)."
  }
  if (error.status === 404) {
    return "Пакет импорта не найден. Загрузи CSV-файл повторно."
  }
  if (error.status === 409) {
    if (isCsvImportBatchResponse(error.data)) {
      return "Не удалось подтвердить импорт: обнаружены ошибки или конфликты в расписании. Ни одно занятие не добавлено."
    }
    if (typeof detail === "string" && detail.includes("Idempotency-Key")) {
      return "Ключ идемпотентности уже использован для другого файла. Выбери файл заново."
    }
  }
  if (error.status === 422 && typeof detail === "string") {
    if (detail.includes("empty")) return "CSV-файл пуст."
    if (detail.includes("UTF-8")) return "CSV-файл должен быть в кодировке UTF-8."
    if (detail.includes("header row is missing")) return "В CSV-файле отсутствует строка заголовков."
    if (detail.startsWith("Missing required CSV columns:")) {
      const cols = detail.replace("Missing required CSV columns:", "").trim()
      return `В CSV-файле не хватает обязательных колонок: ${cols}.`
    }
    if (detail.includes("extra columns")) return "В одной из строк CSV обнаружены лишние столбцы."
    if (detail.includes("maximum allowed limit")) {
      return "Превышен лимит строк в файле (максимум 500 строк данных)."
    }
    if (detail.includes("no data rows")) return "В CSV-файле нет строк с данными."
  }
  return error.message
}
