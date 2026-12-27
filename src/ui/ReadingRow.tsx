import { useId, useState, type ReactNode } from 'react'

type Props = {
  expanded?: boolean
  title: string
  badge?: string
  hint?: string
  locate?: () => void
  children: ReactNode
}

export function ReadingRow({ title, badge, hint, locate, children, expanded }: Props) {
  const [open, show] = useState(!!expanded)
  const id = useId()
  const jump = open && locate
  return <div className="ac-thread">
    <div className="ac-thread-head">
      <button className="ac-thread-toggle" aria-label={(open ? '收起' : '展开') + title}
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => show(!open)}>
        <span aria-hidden="true">›</span>
      </button>
      <button className="ac-thread-q" title={jump ? '在画布中定位 · ' + title : title}
        aria-expanded={jump ? undefined : open} aria-controls={open ? id : undefined}
        onClick={jump || (() => show(!open))}>
        {badge && <small>{badge}</small>}
        <b>{title}</b>
        {jump ? <small className="ac-thread-locate"><span>在画布中定位 </span>↗</small> : hint && <small>{hint}</small>}
      </button>
    </div>
    {open && <div id={id} className="ac-thread-answer">{children}</div>}
  </div>
}
