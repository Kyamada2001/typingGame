export type DragSymbol = 'circle' | 'triangle' | 'cross' | 'square'
export type DragSide = 'left' | 'right'

export type DragItem = {
  id: string
  side: DragSide
  symbol: DragSymbol
  slot: number
  done: boolean
}

export type DragItemStatus = {
  id: string
  done: boolean
}

const MIN_PAIR_COUNT = 4
const MAX_PAIR_COUNT = 6
const SYMBOLS: DragSymbol[] = ['circle', 'triangle', 'cross', 'square']

export function parsePairCount(raw: unknown, fallback = 8): number {
  if (typeof raw !== 'number' && typeof raw !== 'string') {
    return clampInt(fallback, MIN_PAIR_COUNT, MAX_PAIR_COUNT)
  }
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) {
    return clampInt(fallback, MIN_PAIR_COUNT, MAX_PAIR_COUNT)
  }
  return clampInt(parsed, MIN_PAIR_COUNT, MAX_PAIR_COUNT)
}

export function createDragItems(pairCountRaw: number): DragItem[] {
  const pairCount = parsePairCount(pairCountRaw)
  const left: DragItem[] = []
  const right: DragItem[] = []

  for (let i = 0; i < pairCount; i += 1) {
    const symbol = SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)]
    left.push({
      id: `L-${i + 1}`,
      side: 'left',
      symbol,
      slot: i,
      done: false,
    })
    right.push({
      id: `R-${i + 1}`,
      side: 'right',
      symbol,
      slot: i,
      done: false,
    })
  }

  shuffleInPlace(left)
  shuffleInPlace(right)
  left.forEach((item, idx) => {
    item.slot = idx
  })
  right.forEach((item, idx) => {
    item.slot = idx
  })

  return [...left, ...right]
}

export function cloneDragItems(items: DragItem[]): DragItem[] {
  return items.map((item) => ({ ...item }))
}

export function parseDragItems(raw: unknown): DragItem[] {
  if (!Array.isArray(raw)) {
    return []
  }

  const result: DragItem[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const rec = item as Record<string, unknown>
    if (typeof rec.id !== 'string') {
      continue
    }
    const side: DragSide = rec.side === 'right' ? 'right' : 'left'
    const symbol = parseDragSymbol(rec.symbol)
    const slot = typeof rec.slot === 'number' ? Math.max(0, Math.floor(rec.slot)) : 0
    result.push({
      id: rec.id,
      side,
      symbol,
      slot,
      done: Boolean(rec.done),
    })
  }
  return result
}

export function toDragStatuses(items: DragItem[]): DragItemStatus[] {
  return items.map((item) => ({
    id: item.id,
    done: item.done,
  }))
}

export function parseDragStatuses(raw: unknown): DragItemStatus[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const result: DragItemStatus[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const rec = item as Record<string, unknown>
    if (typeof rec.id !== 'string') {
      continue
    }
    result.push({
      id: rec.id,
      done: Boolean(rec.done),
    })
  }
  return result
}

export function mergeDragStatuses(items: DragItem[], statuses: DragItemStatus[]): DragItem[] {
  if (statuses.length === 0) {
    return items
  }
  const statusMap = new Map<string, boolean>()
  for (const status of statuses) {
    statusMap.set(status.id, status.done)
  }

  return items.map((item) => ({
    ...item,
    done: statusMap.get(item.id) ?? item.done,
  }))
}

export function countDonePairs(items: DragItem[]): number {
  const doneItems = items.reduce((acc, item) => acc + (item.done ? 1 : 0), 0)
  return Math.floor(doneItems / 2)
}

export function parseDragSymbol(raw: unknown): DragSymbol {
  if (raw === 'triangle' || raw === 'cross' || raw === 'square' || raw === 'circle') {
    return raw
  }
  return 'circle'
}

function shuffleInPlace<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.floor(value)))
}
