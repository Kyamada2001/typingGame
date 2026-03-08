export type ScrollTapKind = 'tap' | 'hold'

export type ScrollTapTask = {
  id: string
  kind: ScrollTapKind
  lane: 0 | 1 | 2
  offset: number
  done: boolean
}

export type ScrollTapTaskStatus = {
  id: string
  done: boolean
}

const MIN_DOT_COUNT = 6
const MAX_DOT_COUNT = 60

export function parseDotCount(raw: unknown, fallback = 20): number {
  if (typeof raw !== 'number' && typeof raw !== 'string') {
    return clampInt(fallback, MIN_DOT_COUNT, MAX_DOT_COUNT)
  }
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) {
    return clampInt(fallback, MIN_DOT_COUNT, MAX_DOT_COUNT)
  }
  return clampInt(parsed, MIN_DOT_COUNT, MAX_DOT_COUNT)
}

export function createScrollTapTasks(dotCountRaw: number): ScrollTapTask[] {
  const dotCount = parseDotCount(dotCountRaw)
  const holdCount = Math.max(1, Math.round(dotCount * 0.35))
  const kinds: ScrollTapKind[] = [
    ...Array.from({ length: dotCount }, () => 'tap' as const),
    ...Array.from({ length: holdCount }, () => 'hold' as const),
  ]

  shuffleInPlace(kinds)
  ensureEarlyHold(kinds)

  const tasks: ScrollTapTask[] = []
  let offset = 18
  for (let i = 0; i < kinds.length; i += 1) {
    offset += 120 + Math.floor(Math.random() * 90)
    tasks.push({
      id: `task-${i + 1}`,
      kind: kinds[i],
      lane: Math.floor(Math.random() * 3) as 0 | 1 | 2,
      offset,
      done: false,
    })
  }

  return tasks
}

export function cloneScrollTapTasks(tasks: ScrollTapTask[]): ScrollTapTask[] {
  return tasks.map((task) => ({ ...task }))
}

export function countDoneTasks(tasks: ScrollTapTask[]): number {
  let done = 0
  for (const task of tasks) {
    if (task.done) {
      done += 1
    }
  }
  return done
}

export function parseScrollTapTasks(raw: unknown): ScrollTapTask[] {
  if (!Array.isArray(raw)) {
    return []
  }

  const result: ScrollTapTask[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const rec = item as Record<string, unknown>
    if (typeof rec.id !== 'string') {
      continue
    }
    const laneRaw = typeof rec.lane === 'number' ? Math.floor(rec.lane) : 0
    const lane: 0 | 1 | 2 = laneRaw === 1 ? 1 : laneRaw === 2 ? 2 : 0
    result.push({
      id: rec.id,
      kind: rec.kind === 'hold' ? 'hold' : 'tap',
      lane,
      offset: typeof rec.offset === 'number' ? Math.max(0, Math.floor(rec.offset)) : 0,
      done: Boolean(rec.done),
    })
  }

  return result
}

export function toTaskStatuses(tasks: ScrollTapTask[]): ScrollTapTaskStatus[] {
  return tasks.map((task) => ({
    id: task.id,
    done: task.done,
  }))
}

export function parseTaskStatuses(raw: unknown): ScrollTapTaskStatus[] {
  if (!Array.isArray(raw)) {
    return []
  }

  const result: ScrollTapTaskStatus[] = []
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

export function mergeTaskStatuses(tasks: ScrollTapTask[], statuses: ScrollTapTaskStatus[]): ScrollTapTask[] {
  if (statuses.length === 0) {
    return tasks
  }
  const statusMap = new Map<string, boolean>()
  for (const status of statuses) {
    statusMap.set(status.id, status.done)
  }

  return tasks.map((task) => ({
    ...task,
    done: statusMap.get(task.id) ?? task.done,
  }))
}

function shuffleInPlace<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
}

function ensureEarlyHold(kinds: ScrollTapKind[]): void {
  const earlyWindow = Math.min(4, kinds.length)
  const hasEarlyHold = kinds.slice(0, earlyWindow).some((kind) => kind === 'hold')
  if (hasEarlyHold) {
    return
  }

  const holdIndex = kinds.findIndex((kind) => kind === 'hold')
  if (holdIndex < 0) {
    return
  }

  const swapIndex = Math.floor(Math.random() * earlyWindow)
  const tmp = kinds[swapIndex]
  kinds[swapIndex] = kinds[holdIndex]
  kinds[holdIndex] = tmp
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.floor(value)))
}
