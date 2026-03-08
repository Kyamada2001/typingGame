import { escapeHtml } from './view-helpers'
import type { ScrollTapTask } from '../game/scroll-tap'

type ScrollBoardOptions = {
  interactive: boolean
  boardId?: string
  mirrorScroll?: number
  activeTaskId?: string | null
}

const LANE_LEFT: Record<0 | 1 | 2, string> = {
  0: '8%',
  1: '39%',
  2: '70%',
}

export function renderScrollBoard(tasks: ScrollTapTask[], options: ScrollBoardOptions): string {
  const boardId = options.boardId ?? ''
  const boardIdAttr = boardId ? ` id="${boardId}"` : ''
  const activeTaskId = options.activeTaskId ?? null
  const scrollY = Math.max(0, Math.floor(options.mirrorScroll ?? 0))
  const trackHeight = Math.max(300, ...tasks.map((task) => task.offset + 140))
  const boardClass = options.interactive ? 'scroll-board' : 'scroll-board scroll-board-mirror'
  const trackStyle = options.interactive
    ? `style="height:${trackHeight}px;"`
    : `style="height:${trackHeight}px;transform:translateY(-${scrollY}px);"`

  const items = tasks
    .map((task) => {
      const symbol = task.kind === 'hold' ? '<span class="scroll-target-symbol" aria-hidden="true">★</span>' : ''
      const className = [
        'scroll-target',
        task.kind === 'hold' ? 'scroll-target-hold' : 'scroll-target-tap',
        task.done ? 'done' : '',
        !task.done && activeTaskId === task.id ? 'active-hold' : '',
      ]
        .filter(Boolean)
        .join(' ')

      const left = LANE_LEFT[task.lane]
      if (options.interactive) {
        const label = task.kind === 'hold' ? '長押し' : 'タップ'
        return `<button class="${className}" type="button" style="top:${task.offset}px;left:${left};" data-task-id="${escapeHtml(task.id)}" data-kind="${task.kind}" aria-label="${label}" ${task.done ? 'disabled' : ''}>${symbol}</button>`
      }

      return `<div class="${className}" style="top:${task.offset}px;left:${left};">${symbol}</div>`
    })
    .join('')

  return `
    <div class="${boardClass}"${boardIdAttr}>
      <div class="scroll-track" ${trackStyle}>
        ${items}
      </div>
    </div>
  `
}
