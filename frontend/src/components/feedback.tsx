import { useEffect, useRef, useState } from "react"
import { AlertCircle, Check, Copy, Inbox } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"

async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fallback below when Clipboard API is blocked or unavailable.
    }
  }
  try {
    const textarea = document.createElement("textarea")
    textarea.value = text
    textarea.setAttribute("readonly", "")
    textarea.style.position = "fixed"
    textarea.style.opacity = "0"
    document.body.appendChild(textarea)
    textarea.select()
    const copied = document.execCommand("copy")
    textarea.remove()
    return copied
  } catch {
    return false
  }
}

export function ErrorNotice({
  message,
  requestId,
  retry,
}: {
  message: string
  requestId?: string
  retry?: () => void
}) {
  const cleanRequestId = requestId?.trim() || ""
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    setCopied(false)
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [cleanRequestId])

  async function handleCopy() {
    if (!cleanRequestId) return
    const ok = await copyText(cleanRequestId)
    if (!ok) return
    setCopied(true)
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
    }
    timerRef.current = window.setTimeout(() => {
      setCopied(false)
      timerRef.current = null
    }, 2000)
  }

  return (
    <div
      role="alert"
      className="flex flex-wrap items-start gap-3 rounded-lg border border-destructive/25 bg-destructive/5 p-4 text-sm"
    >
      <AlertCircle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-2">
        <p>{message}</p>
        {cleanRequestId && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>Код запроса:</span>
            <code
              data-testid="error-request-id"
              className="rounded bg-background/80 px-1.5 py-0.5 font-mono text-foreground select-all"
            >
              {cleanRequestId}
            </code>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              aria-label="Копировать код запроса"
              onClick={() => void handleCopy()}
            >
              {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
              {copied ? "Скопировано" : "Копировать"}
            </Button>
          </div>
        )}
      </div>
      {retry && (
        <Button type="button" variant="outline" size="sm" onClick={retry}>
          Повторить
        </Button>
      )}
    </div>
  )
}

export function LoadingRows() {
  return (
    <div role="status" className="space-y-4 p-6">
      <span className="sr-only">Загрузка данных</span>
      {Array.from({ length: 5 }, (_, index) => (
        <Skeleton key={index} className="h-10 w-full" />
      ))}
    </div>
  )
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center" role="status">
      <Inbox className="size-8 text-muted-foreground" aria-hidden="true" />
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="max-w-md text-sm text-muted-foreground">{description}</p>
    </div>
  )
}
