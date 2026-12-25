import { IconCheck, IconCopy } from "@tabler/icons-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/base-ui/button"
import { i18n } from "@/utils/i18n"

const COPY_FEEDBACK_MS = 1500

function useCopyFeedback() {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    }
  }, [])

  const copy = useCallback((text: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        setCopied(false)
      }, COPY_FEEDBACK_MS)
    })
  }, [])

  return { copied, copy }
}

/** Copies an answer's text, and says so for a moment. */
export function CopyAnswerButton({ text }: { text: string }) {
  const { copied, copy } = useCopyFeedback()
  const label = copied ? i18n.t("action.copied") : i18n.t("action.copy")
  return (
    <Button
      variant="ghost-secondary"
      size="icon-sm"
      aria-label={label}
      title={label}
      onClick={() => copy(text)}
    >
      {copied ? <IconCheck className="text-success" /> : <IconCopy />}
    </Button>
  )
}
