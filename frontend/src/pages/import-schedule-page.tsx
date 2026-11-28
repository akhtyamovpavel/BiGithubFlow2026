import { useId, useRef, useState } from "react"
import { Check, Download, RefreshCw, Upload } from "lucide-react"
import { toast } from "sonner"
import { ApiError, csvImportApi, errorMessage } from "@/lib/api"
import { useAuth } from "@/lib/auth"
import { createIdempotencyKey, formatCsvImportError, isCsvImportBatchResponse } from "@/lib/csv-import"
import type { CsvImportBatchResponse } from "@/lib/models"
import { AccessDenied } from "@/components/auth-guard"
import {
  CsvImportPreviewTable,
  CsvImportReportCard,
  CsvImportSummaryBar,
} from "@/components/csv-import-preview-table"
import { ErrorNotice, LoadingRows } from "@/components/feedback"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

type BusyState = "template" | "preview" | "confirm" | "status" | null

export function ImportSchedulePage() {
  const { canEdit } = useAuth()
  const fileInputId = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const confirmLockRef = useRef(false)
  const [file, setFile] = useState<File | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState("")
  const [batch, setBatch] = useState<CsvImportBatchResponse | null>(null)
  const [busy, setBusy] = useState<BusyState>(null)
  const [error, setError] = useState("")
  const [connectionLost, setConnectionLost] = useState(false)

  if (!canEdit) {
    return <AccessDenied section="Импорт CSV" allowedRoles="только администратору и диспетчеру" />
  }

  async function runPreview(targetFile: File, key: string) {
    setBusy("preview")
    setError("")
    setConnectionLost(false)
    try {
      setBatch(await csvImportApi.preview(targetFile, key))
    } catch (failure) {
      setBatch(null)
      setError(formatCsvImportError(failure))
    } finally {
      setBusy(null)
    }
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0]
    if (!selected) return
    const nextKey = createIdempotencyKey()
    setFile(selected)
    setIdempotencyKey(nextKey)
    setBatch(null)
    void runPreview(selected, nextKey)
  }

  async function handleDownloadTemplate() {
    setBusy("template")
    try {
      await csvImportApi.downloadTemplate()
    } catch (failure) {
      toast.error(errorMessage(failure))
    } finally {
      setBusy(null)
    }
  }

  async function handleConfirm() {
    if (!batch || !batch.can_commit || confirmLockRef.current) return
    confirmLockRef.current = true
    setBusy("confirm")
    setError("")
    setConnectionLost(false)
    try {
      const committed = await csvImportApi.confirm(batch.batch_id)
      setBatch(committed)
      toast.success(`Импорт завершён: добавлено ${committed.created_count} занятий`)
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409 && isCsvImportBatchResponse(failure.data)) {
        setBatch(failure.data)
        const msg = formatCsvImportError(failure)
        setError(msg)
        toast.error(msg)
      } else if (failure instanceof ApiError && failure.status === 0) {
        setConnectionLost(true)
        setError(
          "Связь с сервером прервалась во время подтверждения импорта. Проверь статус пакета или повтори подтверждение — сервер защищён от дубликатов.",
        )
      } else {
        const msg = formatCsvImportError(failure)
        setError(msg)
        toast.error(msg)
      }
    } finally {
      confirmLockRef.current = false
      setBusy(null)
    }
  }

  async function handleCheckStatus() {
    if (!batch) return
    setBusy("status")
    try {
      const latest = await csvImportApi.getStatus(batch.batch_id)
      setBatch(latest)
      setConnectionLost(false)
      if (latest.status === "committed") {
        setError("")
        toast.success(`Импорт завершён: добавлено ${latest.created_count} занятий`)
      } else {
        setError(latest.error_rows > 0 ? "В строках предпросмотра обнаружены ошибки или конфликты." : "")
      }
    } catch (failure) {
      setError(formatCsvImportError(failure))
    } finally {
      setBusy(null)
    }
  }

  function handleReset() {
    setFile(null)
    setIdempotencyKey("")
    setBatch(null)
    setError("")
    setConnectionLost(false)
    if (fileInputRef.current) fileInputRef.current.value = ""
  }

  const isBusy = busy !== null
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <p className="text-sm font-medium text-primary">Планирование занятий</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Импорт расписания из CSV</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Скачай шаблон, загрузи CSV-файл (UTF-8, до 1 МБ и 500 строк), проверь таблицу предпросмотра и подтверди сохранение.
          </p>
        </div>
        <Button type="button" variant="outline" disabled={isBusy} onClick={() => void handleDownloadTemplate()}>
          <Download aria-hidden="true" />
          Скачать шаблон CSV
        </Button>
      </div>

      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-end gap-4">
            <div className="min-w-64 flex-1 space-y-2">
              <Label htmlFor={fileInputId}>CSV-файл с расписанием</Label>
              <Input
                ref={fileInputRef}
                id={fileInputId}
                type="file"
                accept=".csv,text/csv"
                disabled={isBusy}
                onChange={handleFileChange}
              />
            </div>
            {file && !batch && busy !== "preview" && (
              <Button type="button" variant="outline" disabled={isBusy} onClick={() => void runPreview(file, idempotencyKey)}>
                <Upload aria-hidden="true" />
                Повторить проверку
              </Button>
            )}
          </div>
          {file && <p className="text-xs text-muted-foreground">Выбранный файл: {file.name}</p>}
        </CardContent>
      </Card>

      {error && (
        <div className="space-y-3">
          <ErrorNotice message={error} />
          {connectionLost && batch && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={isBusy} onClick={() => void handleCheckStatus()}>
                <RefreshCw aria-hidden="true" />
                {busy === "status" ? "Проверяем..." : "Проверить статус импорта"}
              </Button>
              <Button type="button" disabled={!batch.can_commit || isBusy} onClick={() => void handleConfirm()}>
                <Check aria-hidden="true" />
                Повторить подтверждение
              </Button>
            </div>
          )}
        </div>
      )}

      {busy === "preview" && <LoadingRows />}
      {busy !== "preview" && batch?.status === "committed" && (
        <CsvImportReportCard batch={batch} onReset={handleReset} />
      )}
      {busy !== "preview" && batch && batch.status !== "committed" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CsvImportSummaryBar batch={batch} />
            <Button type="button" disabled={!batch.can_commit || isBusy} onClick={() => void handleConfirm()}>
              <Check aria-hidden="true" />
              {busy === "confirm" ? "Импортируем..." : "Подтвердить импорт"}
            </Button>
          </div>
          {!batch.can_commit && (
            <p className="text-sm text-muted-foreground">
              Исправь ошибки в файле и загрузи его повторно перед подтверждением.
            </p>
          )}
          <CsvImportPreviewTable rows={batch.rows} />
        </div>
      )}
    </div>
  )
}
