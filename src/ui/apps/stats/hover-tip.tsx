import { RefObject, useEffect, useState } from 'react'

type Tip = { text: string; left: number; top: number }

// Shows the `data-tip` of the hovered descendant without re-rendering the container.
export default function HoverTip({ containerRef }: { containerRef: RefObject<HTMLElement | null> }) {
  const [tip, setTip] = useState<Tip | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return undefined
    const over = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tip]') : null
      if (!target) {
        setTip(null)
        return
      }
      const box = container.getBoundingClientRect()
      const rect = target.getBoundingClientRect()
      setTip({ text: target.dataset.tip!, left: rect.left + rect.width / 2 - box.left, top: rect.top - box.top })
    }
    const leave = () => setTip(null)
    container.addEventListener('pointerover', over)
    container.addEventListener('pointerleave', leave)
    return () => {
      container.removeEventListener('pointerover', over)
      container.removeEventListener('pointerleave', leave)
    }
  }, [containerRef])

  return tip && (
    <div
      aria-hidden
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-md border bg-popover px-2 py-1 text-xs whitespace-nowrap text-popover-foreground shadow-md"
      style={{ left: tip.left, top: tip.top - 6 }}
    >
      {tip.text}
    </div>
  )
}
