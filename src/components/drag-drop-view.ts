import { escapeHtml } from './view-helpers'
import type { DragItem, DragSymbol } from '../game/drag-drop'

type DragBoardOptions = {
  interactive: boolean
  boardId?: string
  activeItemId?: string | null
  pointerX?: number | null
  pointerY?: number | null
}

const LEFT_X = 22
const RIGHT_X = 78
const TOP_OFFSET = 34
const SLOT_GAP = 68

export function renderDragBoard(items: DragItem[], options: DragBoardOptions): string {
  const boardId = options.boardId ?? ''
  const boardIdAttr = boardId ? ` id="${boardId}"` : ''
  const activeId = options.activeItemId ?? null

  const leftItems = items.filter((item) => item.side === 'left').sort((a, b) => a.slot - b.slot)
  const rightItems = items.filter((item) => item.side === 'right').sort((a, b) => a.slot - b.slot)
  const slotCount = Math.max(1, leftItems.length, rightItems.length)
  const trackHeight = Math.max(320, TOP_OFFSET * 2 + SLOT_GAP * Math.max(0, slotCount - 1))

  const nodes = items
    .filter((item) => !item.done)
    .map((item) => {
      const classes = [
        'drag-node',
        item.side === 'left' ? 'drag-node-left' : 'drag-node-right',
        activeId === item.id ? 'active' : '',
      ]
        .filter(Boolean)
        .join(' ')
      const x = item.side === 'left' ? LEFT_X : RIGHT_X
      const y = TOP_OFFSET + item.slot * SLOT_GAP
      const moving = activeId === item.id && options.pointerX != null && options.pointerY != null
      const drawX = moving ? Math.round(Math.min(1, Math.max(0, options.pointerX)) * 100) : x
      const drawY = moving ? Math.round(Math.min(1, Math.max(0, options.pointerY)) * trackHeight) : y
      const glyph = symbolToGlyph(item.symbol)
      if (options.interactive) {
        return `<button class="${classes}" type="button" style="left:${drawX}%;top:${drawY}px;" data-drag-item-id="${escapeHtml(item.id)}" data-drag-side="${item.side}" data-drag-symbol="${item.symbol}" aria-label="${glyph}" ${item.done ? 'disabled' : ''}><span class="drag-node-symbol">${glyph}</span></button>`
      }
      return `<div class="${classes}" style="left:${drawX}%;top:${drawY}px;"><span class="drag-node-symbol">${glyph}</span></div>`
    })
    .join('')

  return `
    <div class="drag-board${options.interactive ? '' : ' drag-board-mirror'}"${boardIdAttr}>
      <div class="drag-track" style="height:${trackHeight}px;">
        ${nodes}
      </div>
    </div>
  `
}

function symbolToGlyph(symbol: DragSymbol): string {
  if (symbol === 'triangle') {
    return '△'
  }
  if (symbol === 'cross') {
    return '×'
  }
  if (symbol === 'square') {
    return '□'
  }
  return '○'
}
