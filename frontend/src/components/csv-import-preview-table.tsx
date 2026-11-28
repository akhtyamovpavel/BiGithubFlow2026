import { CheckCircle2, FileSpreadsheet } from "lucide-react"
import { Link } from "react-router-dom"
import { formatImportRowError, IMPORT_DAY_LABELS } from "@/lib/csv-import"
import type { CsvImportBatchResponse, ImportPreviewRow, LessonType, WeekParity } from "@/lib/models"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

const LESSON_TYPE_LABELS: Record<LessonType, string> = {
  LECTURE: "Лекция",
  SEMINAR: "Семинар",
  LAB: "Практикум",
}

const PARITY_LABELS: Record<WeekParity, string> = {
  ALWAYS: "Каждую неделю",
  ODD_WEEK: "Нечётная",
  EVEN_WEEK: "Чётная",
}

function formatRowTime(row: ImportPreviewRow): string {
  const day = row.day_of_week !== null ? IMPORT_DAY_LABELS[row.day_of_week] || String(row.day_of_week) : "—"
  const slot = row.slot_number !== null ? `${row.slot_number} пара` : "—"
  return row.specific_date ? `${day}, ${slot} (${row.specific_date})` : `${day}, ${slot}`
}

export function CsvImportSummaryBar({ batch }: { batch: CsvImportBatchResponse }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {batch.filename && (
        <Badge variant="outline" className="gap-1.5 font-normal">
          <FileSpreadsheet className="size-3.5" aria-hidden="true" />
          {batch.filename}
        </Badge>
      )}
      <Badge variant="secondary">Всего строк: {batch.total_rows}</Badge>
      <Badge variant="secondary" className="bg-primary/10 text-primary">
        Корректных: {batch.valid_rows}
      </Badge>
      <Badge
        variant="secondary"
        className={cn(batch.error_rows > 0 && "bg-destructive/10 text-destructive")}
      >
        С ошибками: {batch.error_rows}
      </Badge>
    </div>
  )
}

export function CsvImportPreviewTable({ rows }: { rows: ImportPreviewRow[] }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <Table aria-label="Предпросмотр импорта CSV" className="min-w-[960px]">
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Строка</TableHead>
            <TableHead>Статус</TableHead>
            <TableHead>Группа</TableHead>
            <TableHead>Предмет</TableHead>
            <TableHead>Преподаватель</TableHead>
            <TableHead>Аудитория</TableHead>
            <TableHead>Время</TableHead>
            <TableHead>Тип / Чётность</TableHead>
            <TableHead className="pr-4">Ошибки</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const isError = row.status === "error"
            const room =
              row.classroom_building || row.classroom_room
                ? `${row.classroom_building} · ${row.classroom_room}`
                : "—"
            const typeLabel = row.lesson_type ? LESSON_TYPE_LABELS[row.lesson_type] : "—"
            const parityLabel = row.parity ? PARITY_LABELS[row.parity] : "—"
            return (
              <TableRow key={row.row} className={cn(isError && "bg-destructive/5")}>
                <TableCell className="pl-4 font-medium tabular-nums">{row.row}</TableCell>
                <TableCell>
                  <Badge
                    variant="secondary"
                    className={cn(
                      isError ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary",
                    )}
                  >
                    {isError ? "Ошибка" : "Готово"}
                  </Badge>
                </TableCell>
                <TableCell>{row.group_name || "—"}</TableCell>
                <TableCell>{row.subject_code || "—"}</TableCell>
                <TableCell>{row.teacher_email || "—"}</TableCell>
                <TableCell>{room}</TableCell>
                <TableCell>{formatRowTime(row)}</TableCell>
                <TableCell>{`${typeLabel} / ${parityLabel}`}</TableCell>
                <TableCell className="min-w-64 pr-4 whitespace-normal">
                  {row.errors.length === 0 ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <ul className="space-y-1 text-xs text-destructive">
                      {row.errors.map((err, idx) => (
                        <li key={`${err.row}-${err.field}-${err.code}-${idx}`}>
                          {formatImportRowError(err)}
                        </li>
                      ))}
                    </ul>
                  )}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

export function CsvImportReportCard({
  batch,
  onReset,
}: {
  batch: CsvImportBatchResponse
  onReset: () => void
}) {
  return (
    <Card role="status" className="border-primary/30 bg-primary/5">
      <CardContent className="space-y-4 p-6">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">
              {batch.already_committed ? "Импорт уже был выполнен" : "Импорт завершён"}
            </h2>
            <p className="text-sm font-medium text-foreground">
              Добавлено занятий:{" "}
              <span className="tabular-nums text-primary">{batch.created_count}</span>
            </p>
            {batch.filename && (
              <p className="text-xs text-muted-foreground">Файл: {batch.filename}</p>
            )}
            {batch.already_committed && (
              <p className="text-xs text-muted-foreground">
                Повторное подтверждение обработано идемпотентно без создания дубликатов.
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/schedule">Открыть сетку расписания</Link>
          </Button>
          <Button type="button" variant="outline" onClick={onReset}>
            Загрузить другой файл
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
