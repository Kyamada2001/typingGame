import {
  GAME_TYPE_OPTIONS,
  isTypingGameType,
  parseGameType,
  parsePromptMode,
  pickPromptSet,
  type GameType,
  type PromptMode,
} from './game/catalog'
import { buildPromptMarkup, computeMatchIndex, escapeHtml, renderPlaceBadge } from './components/view-helpers'
import { renderScrollBoard } from './components/scroll-tap-view'
import { renderDragBoard } from './components/drag-drop-view'
import {
  cloneScrollTapTasks,
  countDoneTasks,
  createScrollTapTasks,
  mergeTaskStatuses,
  parseDotCount,
  parseScrollTapTasks,
  parseTaskStatuses,
  toTaskStatuses,
  type ScrollTapTask,
} from './game/scroll-tap'
import {
  cloneDragItems,
  countDonePairs,
  createDragItems,
  mergeDragStatuses,
  parseDragItems,
  parseDragStatuses,
  parsePairCount,
  toDragStatuses,
  type DragItem,
} from './game/drag-drop'

type View = 'landing' | 'host' | 'player'
type SignalType = 'offer' | 'answer' | 'candidate'

type HostParticipant = {
  id: string
  name: string
  ready: boolean
  joinedAt: number
  connected: boolean
  progress: number
  typed: string
  done: boolean
  currentQuestion: number
  totalQuestions: number
  place: number | null
  finishedAt?: number
  scrollTasks: ScrollTapTask[]
  scrollPosition: number
  activeTaskId: string | null
  dragItems: DragItem[]
  dragPointerX: number | null
  dragPointerY: number | null
}

type HostPeer = {
  pc: RTCPeerConnection
  channel: RTCDataChannel | null
}

type HostRuntime = {
  roomId: string
  hostId: string
  ws: WebSocket | null
  wsConnected: boolean
  mode: PromptMode
  gameType: GameType
  questionCount: 5 | 10
  dotCount: number
  pairCount: number
  prompt: string
  prompts: string[]
  scrollTasks: ScrollTapTask[]
  dragItems: DragItem[]
  currentQuestion: number
  totalQuestions: number
  startedAt: number | null
  participants: Map<string, HostParticipant>
  peers: Map<string, HostPeer>
  notice: string
}

type PlayerRuntime = {
  roomId: string
  playerId: string
  hostId: string | null
  ws: WebSocket | null
  wsConnected: boolean
  connected: boolean
  pc: RTCPeerConnection | null
  channel: RTCDataChannel | null
  name: string
  ready: boolean
  prompt: string
  prompts: string[]
  mode: PromptMode
  gameType: GameType
  dotCount: number
  pairCount: number
  currentQuestion: number
  totalQuestions: number
  startedAt: number | null
  input: string
  progress: number
  finished: boolean
  place: number | null
  statusText: string
  scrollTasks: ScrollTapTask[]
  scrollPosition: number
  activeTaskId: string | null
  dragItems: DragItem[]
  dragActiveItemId: string | null
  dragPointerX: number | null
  dragPointerY: number | null
  dragScrollTop: number
}

type JsonRecord = Record<string, unknown>

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
}

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

const root = document.getElementById('app')
if (!root) {
  throw new Error('app root not found')
}

let currentView: View = 'landing'
let hostRuntime: HostRuntime | null = null
let playerRuntime: PlayerRuntime | null = null
let renderQueued = false

const query = new URLSearchParams(window.location.search)
const joinFromQuery = query.get('join')
const hostFromQuery = query.get('host')

if (hostFromQuery) {
  startHost(hostFromQuery.trim().toUpperCase())
} else if (joinFromQuery) {
  startPlayer(joinFromQuery.trim().toUpperCase(), undefined)
} else {
  scheduleRender()
}

function scheduleRender(): void {
  if (renderQueued) {
    return
  }

  renderQueued = true
  window.requestAnimationFrame(() => {
    renderQueued = false
    render()
  })
}

function render(): void {
  if (currentView === 'landing') {
    renderLanding()
    return
  }

  if (currentView === 'host') {
    renderHost()
    return
  }

  renderPlayer()
}

function renderLanding(): void {
  root.innerHTML = `
    <div class="app">
      <h1>みんなでタイピング</h1>
      <div class="panel">
        <h2>ホスト</h2>
        <button id="create-host" class="btn">ホストを作成</button>
      </div>
      <div class="panel">
        <h2>参加</h2>
        <label for="join-room">ルームID</label>
        <input id="join-room" class="text-input" maxlength="8" placeholder="AB12CD" />
        <label for="join-name">名前</label>
        <input id="join-name" class="text-input" maxlength="24" placeholder="お名前" />
        <button id="join-player" class="btn">参加する</button>
      </div>
    </div>
  `

  const createHostButton = document.getElementById('create-host') as HTMLButtonElement | null
  const joinButton = document.getElementById('join-player') as HTMLButtonElement | null

  createHostButton?.addEventListener('click', () => {
    startHost()
  })

  joinButton?.addEventListener('click', () => {
    const roomInput = document.getElementById('join-room') as HTMLInputElement | null
    const nameInput = document.getElementById('join-name') as HTMLInputElement | null

    const roomId = roomInput?.value.trim().toUpperCase() ?? ''
    if (!roomId) {
      window.alert('ルームIDを入力してください。')
      return
    }

    startPlayer(roomId, nameInput?.value)
  })
}

function renderHost(): void {
  const host = hostRuntime
  if (!host) {
    return
  }

  const joinUrl = `${window.location.origin}/?join=${encodeURIComponent(host.roomId)}`
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(joinUrl)}`

  const participants = Array.from(host.participants.values()).sort((a, b) => a.joinedAt - b.joinedAt)
  const participantCount = Math.max(1, participants.length)
  const rows = Math.max(1, Math.ceil(participantCount / 3))
  const tileScale = rows >= 6 ? 0.46 : rows === 5 ? 0.52 : rows === 4 ? 0.6 : rows === 3 ? 0.72 : rows === 2 ? 0.84 : 1
  const roundPrepared = host.totalQuestions > 0
  const roundActive = roundPrepared
  const gameState = roundActive ? '開始' : '準備中'
  const isTyping = isTypingGameType(host.gameType)
  const isScrollTap = host.gameType === 'scroll_tap'
  const isDragDrop = host.gameType === 'drag_drop'
  const leaderDone = isScrollTap
    ? participants.reduce((max, participant) => Math.max(max, countDoneTasks(participant.scrollTasks)), 0)
    : isDragDrop
      ? participants.reduce((max, participant) => Math.max(max, countDonePairs(participant.dragItems)), 0)
      : host.currentQuestion

  const participantCards =
    participants.length === 0
      ? '<div class="empty-state">参加者を待っています</div>'
      : participants.map((participant) => renderHostParticipantCard(host, participant)).join('')

  if (!roundPrepared) {
    root.innerHTML = `
      <div class="app">
        <h1>ホスト</h1>
        <div class="panel">
          <div class="room-id">ルームID: ${escapeHtml(host.roomId)}</div>
          <div class="qr-wrap">
            <img class="qr-image" src="${qrUrl}" alt="参加用QRコード" />
            <div class="qr-caption">QRを読み取るとこのルームへ参加します</div>
          </div>
          <div class="state-line">状態: ${gameState}</div>
          <label for="game-type">ゲーム種類</label>
          <select id="game-type" class="text-input">
            ${GAME_TYPE_OPTIONS.map(
              (option) =>
                `<option value="${option.id}" ${host.gameType === option.id ? 'selected' : ''}>${option.label}</option>`
            ).join('')}
          </select>
          ${
            isTyping
              ? `
          <label for="question-count">問題数</label>
          <select id="question-count" class="text-input">
            <option value="5" ${host.questionCount === 5 ? 'selected' : ''}>5問</option>
            <option value="10" ${host.questionCount === 10 ? 'selected' : ''}>10問</option>
          </select>
          <label for="prompt-mode">出題モード</label>
          <select id="prompt-mode" class="text-input">
            <option value="all" ${host.mode === 'all' ? 'selected' : ''}>全て</option>
            <option value="en" ${host.mode === 'en' ? 'selected' : ''}>英語のみ</option>
            <option value="kata" ${host.mode === 'kata' ? 'selected' : ''}>日本語カタカナのみ</option>
          </select>
          <div class="prompt-box">
            <div class="prompt-title">お題</div>
            <div class="prompt-text">開始すると表示されます</div>
          </div>
          `
              : isScrollTap
                ? `
          <label for="dot-count">丸い点の数</label>
          <input id="dot-count" class="text-input" type="number" min="6" max="60" step="1" value="${host.dotCount}" />
          <div class="prompt-box">
            <div class="prompt-title">操作</div>
            <div class="prompt-text">丸はタップ、星は長押し</div>
          </div>
          `
                : `
          <label for="pair-count">記号ペア数</label>
          <input id="pair-count" class="text-input" type="number" min="4" max="6" step="1" value="${host.pairCount}" />
          <div class="prompt-box">
            <div class="prompt-title">操作</div>
            <div class="prompt-text">同じ記号を左右でドラッグ接続</div>
          </div>
          `
          }
          <div class="button-row">
            <button id="start-game" class="btn" ${participants.length === 0 ? 'disabled' : ''}>開始</button>
            <button id="back-home" class="btn">ラウンド終了</button>
          </div>
          <div class="summary-line">参加者: ${participants.length}人</div>
          <div class="notice-text">${escapeHtml(host.notice)}</div>
        </div>
        <section class="participants-grid">
          ${participantCards}
        </section>
      </div>
    `
  } else {
    root.innerHTML = `
      <div class="app host-live">
        <div class="host-live-bar">
          <div class="host-live-main">
            <div class="state-line">状態: ${gameState}</div>
            <div class="summary-line">${
              isScrollTap || isDragDrop
                ? `操作 (${leaderDone}/${host.totalQuestions})`
                : `お題 (${host.currentQuestion}/${host.totalQuestions})`
            }</div>
            <div class="host-live-prompt">${
              isScrollTap ? '丸をタップ、星を長押し' : isDragDrop ? '同じ記号を左右でつなぐ' : escapeHtml(host.prompt)
            }</div>
          </div>
          <div class="host-live-side">
            <div class="summary-line">参加者: ${participants.length}人</div>
            <button id="back-home" class="btn">ラウンド終了</button>
          </div>
        </div>
        <section class="participants-grid live-grid" style="--rows:${rows};--tile-scale:${tileScale};">
          ${participantCards}
        </section>
      </div>
    `
  }

  const gameTypeSelect = document.getElementById('game-type') as HTMLSelectElement | null
  const countSelect = document.getElementById('question-count') as HTMLSelectElement | null
  const modeSelect = document.getElementById('prompt-mode') as HTMLSelectElement | null
  const dotCountInput = document.getElementById('dot-count') as HTMLInputElement | null
  const pairCountInput = document.getElementById('pair-count') as HTMLInputElement | null
  const startButton = document.getElementById('start-game') as HTMLButtonElement | null
  const backButton = document.getElementById('back-home') as HTMLButtonElement | null

  gameTypeSelect?.addEventListener('change', () => {
    if (!hostRuntime || hostRuntime !== host) {
      return
    }
    hostRuntime.gameType = parseGameType(gameTypeSelect.value)
    scheduleRender()
  })

  countSelect?.addEventListener('change', () => {
    if (!hostRuntime || hostRuntime !== host) {
      return
    }
    hostRuntime.questionCount = countSelect.value === '10' ? 10 : 5
  })

  modeSelect?.addEventListener('change', () => {
    if (!hostRuntime || hostRuntime !== host) {
      return
    }
    hostRuntime.mode = modeSelect.value === 'en' || modeSelect.value === 'kata' ? modeSelect.value : 'all'
  })

  dotCountInput?.addEventListener('change', () => {
    if (!hostRuntime || hostRuntime !== host) {
      return
    }
    hostRuntime.dotCount = parseDotCount(dotCountInput.value, hostRuntime.dotCount)
    dotCountInput.value = String(hostRuntime.dotCount)
  })

  pairCountInput?.addEventListener('change', () => {
    if (!hostRuntime || hostRuntime !== host) {
      return
    }
    hostRuntime.pairCount = parsePairCount(pairCountInput.value, hostRuntime.pairCount)
    pairCountInput.value = String(hostRuntime.pairCount)
  })

  startButton?.addEventListener('click', () => {
    startRound()
  })

  backButton?.addEventListener('click', () => {
    if (!hostRuntime || hostRuntime !== host) {
      return
    }
    endRound(host)
  })
}

function renderHostParticipantCard(host: HostRuntime, participant: HostParticipant): string {
  const progressLabel = `${Math.round(participant.progress * 100)}%`
  const started = participant.totalQuestions > 0
  const phase = participant.done ? '完了' : started ? '開始' : '準備中'
  const placeBadge = renderPlaceBadge(participant.place)

  if (participant.place) {
    return `
      <article class="participant-card mirror-card participant-finished">
        ${renderResultScreen(participant.place, participant.name, 'finish-screen-mirror')}
      </article>
    `
  }

  if (host.gameType === 'scroll_tap' && started) {
    const total = participant.scrollTasks.length || participant.totalQuestions
    const done = countDoneTasks(participant.scrollTasks)
    const board = renderScrollBoard(participant.scrollTasks, {
      interactive: false,
      mirrorScroll: participant.scrollPosition,
      activeTaskId: participant.activeTaskId,
    })

    return `
      <article class="participant-card mirror-card">
        <div class="mirror-meta">
          <div class="player-name">${escapeHtml(participant.name)}</div>
          <div class="countdown">${phase}</div>
        </div>
        ${placeBadge}
        <div class="summary-line">操作: ${done}/${total}</div>
        ${board}
        <div class="bar-wrap">
          <div class="bar-fill" style="width:${progressLabel};"></div>
        </div>
        <div class="progress-label">進捗: ${progressLabel}</div>
      </article>
    `
  }

  if (host.gameType === 'drag_drop' && started) {
    const total = participant.totalQuestions
    const done = countDonePairs(participant.dragItems)
    const board = renderDragBoard(participant.dragItems, {
      interactive: false,
      activeItemId: participant.activeTaskId,
      pointerX: participant.dragPointerX,
      pointerY: participant.dragPointerY,
    })

    return `
      <article class="participant-card mirror-card">
        <div class="mirror-meta">
          <div class="player-name">${escapeHtml(participant.name)}</div>
          <div class="countdown">${phase}</div>
        </div>
        ${placeBadge}
        <div class="summary-line">接続: ${done}/${total}</div>
        ${board}
        <div class="bar-wrap">
          <div class="bar-fill" style="width:${progressLabel};"></div>
        </div>
        <div class="progress-label">進捗: ${progressLabel}</div>
      </article>
    `
  }

  const questionIndex = Math.max(1, Math.min(participant.currentQuestion, Math.max(1, participant.totalQuestions)))
  const prompt = started ? host.prompts[questionIndex - 1] ?? '' : ''
  const promptMarkup = started ? buildPromptMarkup(prompt, participant.typed) : '準備中'

  return `
    <article class="participant-card mirror-card">
      <div class="mirror-meta">
        <div class="player-name">${escapeHtml(participant.name)}</div>
        <div class="countdown">${phase}</div>
      </div>
      ${placeBadge}
      <div class="summary-line">${started ? `問題: ${questionIndex}/${participant.totalQuestions}問` : '準備中'}</div>
      <div class="prompt-text prompt-live mirror-prompt">${promptMarkup}</div>
      <textarea class="typing-input mirror-input" readonly>${escapeHtml(participant.typed)}</textarea>
      <div class="bar-wrap">
        <div class="bar-fill" style="width:${progressLabel};"></div>
      </div>
      <div class="progress-label">進捗: ${progressLabel}</div>
    </article>
  `
}

function renderPlayer(): void {
  const player = playerRuntime
  if (!player) {
    return
  }

  if (player.place) {
    root.innerHTML = `
      <div class="app player-app player-result-app">
        <div class="panel player-focus result-panel">
          ${renderResultScreen(player.place, player.name, 'finish-screen-player')}
        </div>
      </div>
    `
    return
  }

  const started = player.totalQuestions > 0
  const scrollMode = started && player.gameType === 'scroll_tap'
  const dragMode = started && player.gameType === 'drag_drop'
  const online = player.connected || player.wsConnected
  const canType = !scrollMode && !dragMode && Boolean(player.prompt) && online && !player.finished
  const scrollDone = countDoneTasks(player.scrollTasks)
  const dragDone = countDonePairs(player.dragItems)

  root.innerHTML = `
    <div class="app player-app">
      <div class="panel player-focus">
        ${
          started
            ? ''
            : `<label for="player-name">名前</label>
        <input id="player-name" class="text-input" maxlength="24" value="${escapeHtml(player.name)}" />`
        }
        ${renderPlaceBadge(player.place, 'player-place')}
        ${
          scrollMode
            ? `
        <div class="summary-line">操作: ${scrollDone}/${player.scrollTasks.length}</div>
        ${renderScrollBoard(player.scrollTasks, {
          interactive: true,
          boardId: 'scroll-board',
          activeTaskId: player.activeTaskId,
        })}
        `
            : dragMode
              ? `
        <div class="summary-line">接続: ${dragDone}/${player.totalQuestions}</div>
        ${renderDragBoard(player.dragItems, {
          interactive: true,
          boardId: 'drag-board',
          activeItemId: player.dragActiveItemId,
          pointerX: player.dragPointerX,
          pointerY: player.dragPointerY,
        })}
        `
            : `
        <div id="player-prompt" class="prompt-text prompt-live">${
          started ? buildPromptMarkup(player.prompt, player.input) : '準備中'
        }</div>
        <textarea id="player-input" class="typing-input" autocorrect="off" autocomplete="off" autocapitalize="off" spellcheck="false" ${canType ? '' : 'readonly'}>${escapeHtml(player.input)}</textarea>
        `
        }
      </div>
    </div>
  `

  const nameInput = document.getElementById('player-name') as HTMLInputElement | null
  const typingInput = document.getElementById('player-input') as HTMLTextAreaElement | null
  if (nameInput && !started) {
    const syncName = (): void => {
      if (!playerRuntime) {
        return
      }
      const nextName = normalizeName(nameInput.value, playerRuntime.name)
      nameInput.value = nextName
      if (nextName === playerRuntime.name) {
        return
      }
      playerRuntime.name = nextName
      sendPlayerProfile(playerRuntime)
      sendChannel(playerRuntime.channel, {
        type: 'hello',
        name: playerRuntime.name,
      })
    }

    nameInput.addEventListener('change', syncName)
    nameInput.addEventListener('blur', syncName)
    nameInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') {
        return
      }
      event.preventDefault()
      syncName()
      nameInput.blur()
    })
  }

  if (scrollMode) {
    setupPlayerScrollBoard(player)
    return
  }

  if (dragMode) {
    setupPlayerDragBoard(player)
    return
  }

  if (typingInput && canType) {
    window.requestAnimationFrame(() => {
      typingInput.focus()
      const caret = typingInput.value.length
      typingInput.setSelectionRange(caret, caret)
    })
  }

  typingInput?.addEventListener('input', () => {
    if (!playerRuntime) {
      return
    }
    if (!playerRuntime.prompt || playerRuntime.totalQuestions <= 0) {
      return
    }

    playerRuntime.input = typingInput.value

    const matchIndex = computeMatchIndex(playerRuntime.input, playerRuntime.prompt)
    const promptLength = playerRuntime.prompt.length
    const currentProgress = promptLength > 0 ? Math.min(1, matchIndex / promptLength) : 0
    const completedBefore = Math.max(0, playerRuntime.currentQuestion - 1)
    playerRuntime.progress = clamp(
      (completedBefore + currentProgress) / Math.max(1, playerRuntime.totalQuestions),
      0,
      1
    )
    playerRuntime.finished = false

    sendToHost(playerRuntime, {
      type: 'progress',
      typed: playerRuntime.input,
      index: matchIndex,
      currentQuestion: playerRuntime.currentQuestion,
      totalQuestions: playerRuntime.totalQuestions,
      progress: playerRuntime.progress,
      done: false,
    })
    updatePlayerPromptUI(playerRuntime)

    if (promptLength > 0 && matchIndex >= promptLength) {
      if (playerRuntime.currentQuestion >= playerRuntime.totalQuestions) {
        playerRuntime.progress = 1
        playerRuntime.finished = true
        playerRuntime.statusText = '全問完了です。'
        sendToHost(playerRuntime, {
          type: 'progress',
          typed: playerRuntime.input,
          index: matchIndex,
          currentQuestion: playerRuntime.currentQuestion,
          totalQuestions: playerRuntime.totalQuestions,
          progress: 1,
          done: true,
        })
        return
      }

      const nextQuestion = playerRuntime.currentQuestion + 1
      playerRuntime.currentQuestion = nextQuestion
      playerRuntime.prompt = playerRuntime.prompts[nextQuestion - 1] ?? ''
      playerRuntime.input = ''
      playerRuntime.progress = clamp(
        (nextQuestion - 1) / Math.max(1, playerRuntime.totalQuestions),
        0,
        1
      )
      typingInput.value = ''
      sendToHost(playerRuntime, {
        type: 'progress',
        typed: '',
        index: 0,
        currentQuestion: playerRuntime.currentQuestion,
        totalQuestions: playerRuntime.totalQuestions,
        progress: playerRuntime.progress,
        done: false,
      })
      scheduleRender()
    }
  })

  if (!started || !player.connected) {
    return
  }

  updatePlayerPromptUI(player)
}

function renderResultScreen(place: number, name: string, extraClass = ''): string {
  const cls = extraClass ? ` ${extraClass}` : ''
  const crown = place === 1 ? '<span class="crown-icon finish-crown" aria-hidden="true"></span>' : ''
  return `
    <div class="finish-screen${cls}">
      <div class="finish-name">${escapeHtml(name)}</div>
      <div class="finish-rank">${crown}<span>${place}着</span></div>
      <div class="finish-text">ゴール！</div>
    </div>
  `
}

function setupPlayerScrollBoard(player: PlayerRuntime): void {
  const board = document.getElementById('scroll-board') as HTMLDivElement | null
  if (!board) {
    return
  }

  board.scrollTop = player.scrollPosition

  let scrollRaf = 0
  board.addEventListener('scroll', () => {
    player.scrollPosition = board.scrollTop
    if (scrollRaf) {
      return
    }
    scrollRaf = window.requestAnimationFrame(() => {
      scrollRaf = 0
      sendScrollProgress(player, null)
    })
  })

  const buttons = board.querySelectorAll<HTMLButtonElement>('.scroll-target')
  for (const button of Array.from(buttons)) {
    const taskId = button.dataset.taskId
    const kind = button.dataset.kind === 'hold' ? 'hold' : 'tap'
    if (!taskId) {
      continue
    }

    if (kind === 'tap') {
      button.addEventListener('click', (event) => {
        event.preventDefault()
        completeScrollTask(player, taskId, 'tap')
      })
      continue
    }

    let holdTimer = 0
    const startHold = (event: Event): void => {
      event.preventDefault()
      if (holdTimer || player.finished) {
        return
      }
      const target = player.scrollTasks.find((task) => task.id === taskId)
      if (!target || target.done) {
        return
      }
      player.activeTaskId = taskId
      sendScrollProgress(player, null)
      scheduleRender()
      holdTimer = window.setTimeout(() => {
        holdTimer = 0
        completeScrollTask(player, taskId, 'hold')
      }, 520)
    }

    const cancelHold = (event: Event): void => {
      event.preventDefault()
      if (holdTimer) {
        window.clearTimeout(holdTimer)
        holdTimer = 0
      }
      if (player.activeTaskId === taskId) {
        player.activeTaskId = null
        sendScrollProgress(player, null)
        scheduleRender()
      }
    }

    button.addEventListener('pointerdown', startHold)
    button.addEventListener('pointerup', cancelHold)
    button.addEventListener('pointercancel', cancelHold)
    button.addEventListener('pointerleave', cancelHold)
  }
}

function completeScrollTask(player: PlayerRuntime, taskId: string, actionKind: 'tap' | 'hold'): void {
  const task = player.scrollTasks.find((item) => item.id === taskId)
  if (!task || task.done) {
    return
  }

  task.done = true
  player.activeTaskId = null

  const done = countDoneTasks(player.scrollTasks)
  const total = player.scrollTasks.length
  player.currentQuestion = done
  player.totalQuestions = total
  player.progress = total > 0 ? clamp(done / total, 0, 1) : 0
  player.finished = total > 0 && done >= total

  sendScrollProgress(player, actionKind)
  scheduleRender()
}

function sendScrollProgress(player: PlayerRuntime, actionKind: 'tap' | 'hold' | null): void {
  if (player.gameType !== 'scroll_tap') {
    return
  }

  const done = countDoneTasks(player.scrollTasks)
  const total = player.scrollTasks.length
  player.currentQuestion = done
  player.totalQuestions = total
  player.progress = total > 0 ? clamp(done / total, 0, 1) : 0
  player.finished = total > 0 && done >= total

  sendToHost(player, {
    type: 'scroll-progress',
    statuses: toTaskStatuses(player.scrollTasks),
    scrollPosition: player.scrollPosition,
    activeTaskId: player.activeTaskId,
    actionKind,
    progress: player.progress,
    currentQuestion: player.currentQuestion,
    totalQuestions: player.totalQuestions,
    done: player.finished,
  })
}

function setupPlayerDragBoard(player: PlayerRuntime): void {
  const board = document.getElementById('drag-board') as HTMLDivElement | null
  if (!board) {
    return
  }
  const track = board.querySelector('.drag-track') as HTMLDivElement | null
  if (!track) {
    return
  }

  board.scrollTop = player.dragScrollTop

  let moveRaf = 0
  let holdTimer = 0
  let pendingItemId: string | null = null
  let pendingPointerId: number | null = null

  const applyActiveNodePosition = (): void => {
    const activeId = player.dragActiveItemId
    if (!activeId || player.dragPointerX == null || player.dragPointerY == null) {
      return
    }
    const node = board.querySelector<HTMLElement>(`[data-drag-item-id="${activeId}"]`)
    if (!node) {
      return
    }
    const trackHeight = Math.max(1, track.getBoundingClientRect().height)
    const drawX = Math.round(Math.min(1, Math.max(0, player.dragPointerX)) * 100)
    const drawY = Math.round(Math.min(1, Math.max(0, player.dragPointerY)) * trackHeight)
    node.style.left = `${drawX}%`
    node.style.top = `${drawY}px`
  }

  const updatePointer = (clientX: number, clientY: number): void => {
    const rect = board.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
      return
    }
    const trackHeight = Math.max(1, track.getBoundingClientRect().height)
    const relativeX = clamp((clientX - rect.left) / rect.width, 0, 1)
    const relativeY = clamp((board.scrollTop + (clientY - rect.top)) / trackHeight, 0, 1)
    player.dragPointerX = relativeX
    player.dragPointerY = relativeY
  }

  const clearActive = (options?: { render?: boolean; sync?: boolean }): void => {
    const shouldRender = options?.render ?? true
    const shouldSync = options?.sync ?? true
    if (holdTimer) {
      window.clearTimeout(holdTimer)
      holdTimer = 0
    }
    pendingItemId = null
    pendingPointerId = null
    player.dragActiveItemId = null
    player.dragPointerX = null
    player.dragPointerY = null
    if (shouldSync) {
      sendDragProgress(player, null)
    }
    if (shouldRender) {
      player.dragScrollTop = board.scrollTop
      scheduleRender()
    }
  }

  const attemptDrop = (event: PointerEvent): void => {
    const activeId = player.dragActiveItemId
    if (!activeId) {
      clearActive()
      return
    }

    const activeElement = board.querySelector<HTMLElement>(`[data-drag-item-id="${activeId}"]`)
    if (activeElement) {
      activeElement.style.visibility = 'hidden'
    }
    const element = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null
    if (activeElement) {
      activeElement.style.visibility = ''
    }
    const targetElement = element?.closest<HTMLElement>('[data-drag-item-id]')
    const targetId = targetElement?.dataset.dragItemId ?? null

    const active = player.dragItems.find((item) => item.id === activeId)
    const target = targetId ? player.dragItems.find((item) => item.id === targetId) : null
    if (!active || !target || active.id === target.id) {
      clearActive()
      return
    }

    const valid = !active.done && !target.done && active.side !== target.side && active.symbol === target.symbol
    if (!valid) {
      clearActive()
      return
    }

    active.done = true
    target.done = true
    player.dragActiveItemId = null
    player.dragPointerX = null
    player.dragPointerY = null
    player.dragScrollTop = board.scrollTop
    sendDragProgress(player, 'match')
    scheduleRender()
  }

  board.addEventListener('scroll', () => {
    player.dragScrollTop = board.scrollTop
  })

  board.addEventListener('pointermove', (event) => {
    if (!player.dragActiveItemId && !pendingItemId) {
      return
    }
    updatePointer(event.clientX, event.clientY)
    if (moveRaf) {
      return
    }
    moveRaf = window.requestAnimationFrame(() => {
      moveRaf = 0
      player.dragScrollTop = board.scrollTop
      sendDragProgress(player, null)
      applyActiveNodePosition()
    })
  })

  board.addEventListener('pointerup', (event) => {
    event.preventDefault()
    if (pendingPointerId != null && event.pointerId !== pendingPointerId) {
      return
    }
    if (!player.dragActiveItemId) {
      clearActive()
      return
    }
    attemptDrop(event)
  })

  board.addEventListener('pointercancel', (event) => {
    event.preventDefault()
    clearActive()
  })

  const nodes = board.querySelectorAll<HTMLElement>('.drag-node')
  for (const node of Array.from(nodes)) {
    const id = node.dataset.dragItemId
    if (!id) {
      continue
    }
    node.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      const item = player.dragItems.find((entry) => entry.id === id)
      if (!item || item.done || player.finished) {
        return
      }
      clearActive({ render: false, sync: false })
      pendingItemId = id
      pendingPointerId = event.pointerId
      updatePointer(event.clientX, event.clientY)
      holdTimer = window.setTimeout(() => {
        holdTimer = 0
        if (!pendingItemId || pendingItemId !== id) {
          return
        }
        player.dragActiveItemId = id
        player.dragScrollTop = board.scrollTop
        sendDragProgress(player, null)
        scheduleRender()
      }, 340)
      if (board.setPointerCapture) {
        board.setPointerCapture(event.pointerId)
      }
    })
  }
}

function sendDragProgress(player: PlayerRuntime, actionKind: 'match' | null): void {
  if (player.gameType !== 'drag_drop') {
    return
  }

  const totalPairs = Math.max(1, player.pairCount || Math.floor(player.dragItems.length / 2))
  const donePairs = countDonePairs(player.dragItems)
  player.currentQuestion = donePairs
  player.totalQuestions = totalPairs
  player.progress = clamp(donePairs / totalPairs, 0, 1)
  player.finished = donePairs >= totalPairs

  sendToHost(player, {
    type: 'drag-progress',
    statuses: toDragStatuses(player.dragItems),
    activeItemId: player.dragActiveItemId,
    pointerX: player.dragPointerX,
    pointerY: player.dragPointerY,
    actionKind,
    progress: player.progress,
    currentQuestion: player.currentQuestion,
    totalQuestions: player.totalQuestions,
    done: player.finished,
  })
}

function startHost(roomIdValue?: string): void {
  cleanupPlayer()
  cleanupHost()

  const roomId = roomIdValue || createRoomId()
  hostRuntime = {
    roomId,
    hostId: createPeerId('H'),
    ws: null,
    wsConnected: false,
    mode: 'all',
    gameType: 'typing',
    questionCount: 5,
    dotCount: 20,
    pairCount: 6,
    prompt: '',
    prompts: [],
    scrollTasks: [],
    dragItems: [],
    currentQuestion: 0,
    totalQuestions: 0,
    startedAt: null,
    participants: new Map(),
    peers: new Map(),
    notice: '参加者を待機中です。',
  }

  currentView = 'host'
  updateUrl({ host: roomId })
  connectHostSignaling(hostRuntime)
  scheduleRender()
}

function startPlayer(roomIdValue: string, nameValue?: string): void {
  cleanupHost()
  cleanupPlayer()

  const roomId = roomIdValue.trim().toUpperCase()
  if (!roomId) {
    currentView = 'landing'
    scheduleRender()
    return
  }

  const defaultName = normalizeName(nameValue, `参加者-${Math.floor(Math.random() * 900 + 100)}`)

  playerRuntime = {
    roomId,
    playerId: createPeerId('P'),
    hostId: null,
    ws: null,
    wsConnected: false,
    connected: false,
    pc: null,
    channel: null,
    name: defaultName,
    ready: true,
    prompt: '',
    prompts: [],
    mode: 'all',
    gameType: 'typing',
    dotCount: 20,
    pairCount: 6,
    currentQuestion: 0,
    totalQuestions: 0,
    startedAt: null,
    input: '',
    progress: 0,
    finished: false,
    place: null,
    statusText: '準備中',
    scrollTasks: [],
    scrollPosition: 0,
    activeTaskId: null,
    dragItems: [],
    dragActiveItemId: null,
    dragPointerX: null,
    dragPointerY: null,
    dragScrollTop: 0,
  }

  currentView = 'player'
  updateUrl({ join: roomId })
  connectPlayerSignaling(playerRuntime)
  scheduleRender()
}

function goLanding(): void {
  cleanupHost()
  cleanupPlayer()
  currentView = 'landing'
  updateUrl({})
  scheduleRender()
}

function connectHostSignaling(host: HostRuntime): void {
  const ws = new WebSocket(buildWsUrl('host', host.roomId, host.hostId))
  host.ws = ws

  ws.addEventListener('open', () => {
    if (!hostRuntime || hostRuntime !== host) {
      return
    }
    host.wsConnected = true
    host.notice = 'シグナリング接続が完了しました。'
    scheduleRender()
  })

  ws.addEventListener('message', (event) => {
    if (!hostRuntime || hostRuntime !== host) {
      return
    }

    const payload = parseJson(event.data)
    if (!payload || typeof payload.type !== 'string') {
      return
    }

    if (payload.type === 'participants' && Array.isArray(payload.participants)) {
      syncHostParticipants(host, payload.participants)
      scheduleRender()
      return
    }

    if (payload.type === 'signal') {
      handleHostSignal(host, payload)
      return
    }

    if (payload.type === 'relay' && typeof payload.fromId === 'string' && isRecord(payload.payload)) {
      handleHostParticipantPayload(host, payload.fromId, payload.payload)
      return
    }

    if (payload.type === 'room-error') {
      host.notice = typeof payload.message === 'string' ? payload.message : 'ルームエラーが発生しました。'
      scheduleRender()
      return
    }
  })

  ws.addEventListener('close', () => {
    if (!hostRuntime || hostRuntime !== host) {
      return
    }
    host.wsConnected = false
    host.notice = 'シグナリングが切断されました。ページ再読込で再接続してください。'
    scheduleRender()
  })
}

function connectPlayerSignaling(player: PlayerRuntime): void {
  const ws = new WebSocket(buildWsUrl('player', player.roomId, player.playerId))
  player.ws = ws

  ws.addEventListener('open', () => {
    if (!playerRuntime || playerRuntime !== player) {
      return
    }

    player.wsConnected = true
    player.statusText = '準備中'
    sendPlayerProfile(player)
    scheduleRender()
  })

  ws.addEventListener('message', (event) => {
    if (!playerRuntime || playerRuntime !== player) {
      return
    }

    const payload = parseJson(event.data)
    if (!payload || typeof payload.type !== 'string') {
      return
    }

    if (payload.type === 'signal') {
      handlePlayerSignal(player, payload)
      return
    }

    if (payload.type === 'relay' && typeof payload.fromId === 'string' && isRecord(payload.payload)) {
      player.hostId = payload.fromId
      handlePlayerGamePayload(player, payload.payload)
      return
    }

    if (payload.type === 'renamed' && typeof payload.name === 'string') {
      player.name = normalizeName(payload.name, player.name)
      player.statusText = `ホストが名前を「${player.name}」に更新しました。`
      scheduleRender()
      return
    }

    if (payload.type === 'room-closed') {
      player.statusText = typeof payload.message === 'string' ? payload.message : 'ホストが退出しました。'
      player.connected = false
      player.wsConnected = false
      scheduleRender()
      return
    }

    if (payload.type === 'room-error') {
      player.statusText = typeof payload.message === 'string' ? payload.message : '接続エラーです。'
      scheduleRender()
    }
  })

  ws.addEventListener('close', () => {
    if (!playerRuntime || playerRuntime !== player) {
      return
    }

    player.wsConnected = false
    player.statusText = 'シグナリング接続が切れました。'
    scheduleRender()
  })
}

function syncHostParticipants(host: HostRuntime, rawParticipants: unknown[]): void {
  const seen = new Set<string>()

  for (const item of rawParticipants) {
    if (!isRecord(item) || typeof item.id !== 'string') {
      continue
    }

    const id = item.id
    seen.add(id)

    const existing = host.participants.get(id)
    const participant: HostParticipant = {
      id,
      name: normalizeName(item.name, existing?.name ?? `参加者-${id.slice(0, 4)}`),
      ready: typeof item.ready === 'boolean' ? item.ready : existing?.ready ?? false,
      joinedAt: typeof item.joinedAt === 'number' ? item.joinedAt : existing?.joinedAt ?? Date.now(),
      connected: existing?.connected ?? false,
      progress: existing?.progress ?? 0,
      typed: existing?.typed ?? '',
      done: existing?.done ?? false,
      currentQuestion: existing?.currentQuestion ?? 0,
      totalQuestions: existing?.totalQuestions ?? 0,
      place: existing?.place ?? null,
      finishedAt: existing?.finishedAt,
      scrollTasks: existing?.scrollTasks ?? [],
      scrollPosition: existing?.scrollPosition ?? 0,
      activeTaskId: existing?.activeTaskId ?? null,
      dragItems: existing?.dragItems ?? [],
      dragPointerX: existing?.dragPointerX ?? null,
      dragPointerY: existing?.dragPointerY ?? null,
    }

    host.participants.set(id, participant)

    if (!host.peers.has(id)) {
      setupHostPeer(host, id)
    }

    if (!existing && host.startedAt && host.totalQuestions > 0) {
      if (host.gameType === 'scroll_tap') {
        participant.scrollTasks = cloneScrollTapTasks(host.scrollTasks)
        participant.currentQuestion = 0
      } else if (host.gameType === 'drag_drop') {
        participant.dragItems = cloneDragItems(host.dragItems)
        participant.activeTaskId = null
        participant.dragPointerX = null
        participant.dragPointerY = null
        participant.currentQuestion = 0
      } else {
        participant.currentQuestion = 1
      }
      participant.totalQuestions = host.totalQuestions
      sendRoundStartToParticipant(host, id)
    }
  }

  for (const participantId of Array.from(host.participants.keys())) {
    if (!seen.has(participantId)) {
      host.participants.delete(participantId)

      const peer = host.peers.get(participantId)
      peer?.channel?.close()
      peer?.pc.close()
      host.peers.delete(participantId)
    }
  }
}

function setupHostPeer(host: HostRuntime, participantId: string): void {
  const peerConnection = new RTCPeerConnection(ICE_CONFIG)
  const channel = peerConnection.createDataChannel('typing')

  const peer: HostPeer = {
    pc: peerConnection,
    channel,
  }

  host.peers.set(participantId, peer)

  channel.addEventListener('open', () => {
    const participant = host.participants.get(participantId)
    if (participant) {
      participant.connected = true
      host.notice = `${participant.name} とP2P接続しました。`
      if (host.startedAt && host.totalQuestions > 0) {
        if (host.gameType === 'scroll_tap') {
          participant.scrollTasks = cloneScrollTapTasks(host.scrollTasks)
          participant.currentQuestion = 0
        } else if (host.gameType === 'drag_drop') {
          participant.dragItems = cloneDragItems(host.dragItems)
          participant.activeTaskId = null
          participant.dragPointerX = null
          participant.dragPointerY = null
          participant.currentQuestion = 0
        } else {
          participant.currentQuestion = 1
        }
        participant.totalQuestions = host.totalQuestions
        sendRoundStartToParticipant(host, participantId)
      }
      scheduleRender()
    }
  })

  channel.addEventListener('close', () => {
    const participant = host.participants.get(participantId)
    if (participant) {
      participant.connected = false
      scheduleRender()
    }
  })

  channel.addEventListener('message', (event) => {
    const payload = parseJson(event.data)
    if (!payload || typeof payload.type !== 'string') {
      return
    }
    handleHostParticipantPayload(host, participantId, payload)
  })

  peerConnection.addEventListener('icecandidate', (event) => {
    if (!event.candidate) {
      return
    }

    sendWs(host.ws, {
      type: 'signal',
      targetId: participantId,
      signalType: 'candidate',
      data: event.candidate.toJSON(),
    })
  })

  peerConnection.addEventListener('connectionstatechange', () => {
    const participant = host.participants.get(participantId)
    if (!participant) {
      return
    }

    participant.connected =
      peerConnection.connectionState === 'connected' || peerConnection.connectionState === 'connecting'

    if (peerConnection.connectionState === 'failed') {
      host.notice = `${participant.name} とのP2P接続に失敗しました。再参加を案内してください。`
    }

    scheduleRender()
  })

  void (async () => {
    const offer = await peerConnection.createOffer()
    await peerConnection.setLocalDescription(offer)
    sendWs(host.ws, {
      type: 'signal',
      targetId: participantId,
      signalType: 'offer',
      data: offer,
    })
  })().catch(() => {
    host.notice = 'オファー作成中にエラーが発生しました。'
    scheduleRender()
  })
}

function handleHostParticipantPayload(host: HostRuntime, participantId: string, payload: JsonRecord): void {
  const participant = host.participants.get(participantId)
  if (!participant) {
    return
  }

  if (payload.type === 'hello' && typeof payload.name === 'string') {
    participant.name = normalizeName(payload.name, participant.name)
    scheduleRender()
    return
  }

  if (payload.type === 'ready' && typeof payload.ready === 'boolean') {
    participant.ready = payload.ready
    scheduleRender()
    return
  }

  if (payload.type === 'progress') {
    if (host.gameType !== 'typing') {
      return
    }
    participant.typed = typeof payload.typed === 'string' ? payload.typed : participant.typed
    participant.progress = typeof payload.progress === 'number' ? clamp(payload.progress, 0, 1) : participant.progress
    participant.done = typeof payload.done === 'boolean' ? payload.done : participant.done
    participant.currentQuestion =
      typeof payload.currentQuestion === 'number'
        ? Math.max(1, Math.floor(payload.currentQuestion))
        : participant.currentQuestion
    participant.totalQuestions =
      typeof payload.totalQuestions === 'number'
        ? Math.max(0, Math.floor(payload.totalQuestions))
        : participant.totalQuestions
    participant.finishedAt = participant.done ? (participant.finishedAt ?? Date.now()) : undefined
    if (host.totalQuestions > 0 && participant.currentQuestion > host.currentQuestion) {
      host.currentQuestion = Math.min(participant.currentQuestion, host.totalQuestions)
      host.prompt = host.prompts[host.currentQuestion - 1] ?? host.prompt
    }
    updatePlacements(host)
    scheduleRender()
    return
  }

  if (payload.type === 'scroll-progress') {
    if (host.gameType !== 'scroll_tap') {
      return
    }
    participant.scrollTasks = mergeTaskStatuses(participant.scrollTasks, parseTaskStatuses(payload.statuses))
    participant.scrollPosition =
      typeof payload.scrollPosition === 'number' ? Math.max(0, Math.floor(payload.scrollPosition)) : participant.scrollPosition
    participant.activeTaskId = typeof payload.activeTaskId === 'string' ? payload.activeTaskId : null

    const doneCount = countDoneTasks(participant.scrollTasks)
    const total = participant.scrollTasks.length || participant.totalQuestions
    participant.currentQuestion = doneCount
    participant.totalQuestions = total
    participant.progress =
      typeof payload.progress === 'number' ? clamp(payload.progress, 0, 1) : total > 0 ? clamp(doneCount / total, 0, 1) : 0
    participant.done = typeof payload.done === 'boolean' ? payload.done : total > 0 && doneCount >= total
    participant.finishedAt = participant.done ? (participant.finishedAt ?? Date.now()) : undefined

    host.currentQuestion = Math.max(host.currentQuestion, doneCount)
    host.prompt = '丸をタップ、星を長押し'
    updatePlacements(host)
    scheduleRender()
    return
  }

  if (payload.type === 'drag-progress') {
    if (host.gameType !== 'drag_drop') {
      return
    }
    participant.dragItems = mergeDragStatuses(participant.dragItems, parseDragStatuses(payload.statuses))
    participant.activeTaskId = typeof payload.activeItemId === 'string' ? payload.activeItemId : null
    participant.dragPointerX = typeof payload.pointerX === 'number' ? clamp(payload.pointerX, 0, 1) : null
    participant.dragPointerY = typeof payload.pointerY === 'number' ? clamp(payload.pointerY, 0, 1) : null

    const donePairs = countDonePairs(participant.dragItems)
    const total = participant.totalQuestions || Math.floor(participant.dragItems.length / 2)
    participant.currentQuestion = donePairs
    participant.totalQuestions = total
    participant.progress =
      typeof payload.progress === 'number' ? clamp(payload.progress, 0, 1) : total > 0 ? clamp(donePairs / total, 0, 1) : 0
    participant.done = typeof payload.done === 'boolean' ? payload.done : total > 0 && donePairs >= total
    participant.finishedAt = participant.done ? (participant.finishedAt ?? Date.now()) : undefined
    host.currentQuestion = Math.max(host.currentQuestion, donePairs)
    host.prompt = '同じ記号を左右でつなぐ'
    updatePlacements(host)
    scheduleRender()
  }
}

function handleHostSignal(host: HostRuntime, payload: JsonRecord): void {
  if (typeof payload.fromId !== 'string' || typeof payload.signalType !== 'string') {
    return
  }

  const participantId = payload.fromId
  const signalType = payload.signalType
  const data = payload.data

  const peer = host.peers.get(participantId)
  if (!peer) {
    return
  }

  if (signalType === 'answer' && isRecord(data)) {
    void peer.pc
      .setRemoteDescription(data as RTCSessionDescriptionInit)
      .catch(() => {
        host.notice = `${participantId} のanswer処理に失敗しました。`
        scheduleRender()
      })
    return
  }

  if (signalType === 'candidate' && isRecord(data)) {
    void peer.pc
      .addIceCandidate(data as RTCIceCandidateInit)
      .catch(() => {
        host.notice = `${participantId} のICE candidate処理に失敗しました。`
        scheduleRender()
      })
  }
}

function handlePlayerSignal(player: PlayerRuntime, payload: JsonRecord): void {
  if (typeof payload.fromId !== 'string' || typeof payload.signalType !== 'string') {
    return
  }

  const hostId = payload.fromId
  const signalType = payload.signalType as SignalType
  const data = payload.data

  player.hostId = hostId

  const peer = ensurePlayerPeer(player, hostId)

  if (signalType === 'offer' && isRecord(data)) {
    void (async () => {
      await peer.setRemoteDescription(data as RTCSessionDescriptionInit)
      const answer = await peer.createAnswer()
      await peer.setLocalDescription(answer)
      sendWs(player.ws, {
        type: 'signal',
        targetId: hostId,
        signalType: 'answer',
        data: answer,
      })
    })().catch(() => {
      player.statusText = 'オファー受信処理に失敗しました。再参加してください。'
      scheduleRender()
    })
    return
  }

  if (signalType === 'candidate' && isRecord(data)) {
    void peer.addIceCandidate(data as RTCIceCandidateInit).catch(() => {
      player.statusText = 'ICE candidate処理に失敗しました。'
      scheduleRender()
    })
  }
}

function ensurePlayerPeer(player: PlayerRuntime, hostId: string): RTCPeerConnection {
  if (player.pc) {
    return player.pc
  }

  const peerConnection = new RTCPeerConnection(ICE_CONFIG)
  player.pc = peerConnection

  peerConnection.addEventListener('icecandidate', (event) => {
    if (!event.candidate) {
      return
    }

    sendWs(player.ws, {
      type: 'signal',
      targetId: hostId,
      signalType: 'candidate',
      data: event.candidate.toJSON(),
    })
  })

  peerConnection.addEventListener('datachannel', (event) => {
    const channel = event.channel
    player.channel = channel

    channel.addEventListener('open', () => {
      player.connected = true
      player.statusText = '準備中'
      sendChannel(channel, {
        type: 'hello',
        name: player.name,
      })
      sendChannel(channel, {
        type: 'ready',
        ready: player.ready,
      })
      scheduleRender()
    })

    channel.addEventListener('close', () => {
      player.connected = false
      player.statusText = 'P2P接続が切断されました。'
      scheduleRender()
    })

    channel.addEventListener('message', (messageEvent) => {
      const payload = parseJson(messageEvent.data)
      if (!payload || typeof payload.type !== 'string') {
        return
      }
      handlePlayerGamePayload(player, payload)
    })
  })

  peerConnection.addEventListener('connectionstatechange', () => {
    if (peerConnection.connectionState === 'failed') {
      player.statusText = 'P2P接続に失敗しました。再参加してください。'
    }

    player.connected =
      peerConnection.connectionState === 'connected' || peerConnection.connectionState === 'connecting'

    scheduleRender()
  })

  return peerConnection
}

function handlePlayerGamePayload(player: PlayerRuntime, payload: JsonRecord): void {
  if (payload.type === 'round-reset') {
    player.gameType = parseGameType(payload.gameType)
    player.startedAt = null
    player.place = null
    player.statusText = '準備中'
    player.prompt = ''
    player.prompts = []
    player.totalQuestions = 0
    player.currentQuestion = 0
    player.input = ''
    player.progress = 0
    player.finished = false
    player.scrollTasks = []
    player.scrollPosition = 0
    player.activeTaskId = null
    player.dragItems = []
    player.dragScrollTop = 0
    player.dragActiveItemId = null
    player.dragPointerX = null
    player.dragPointerY = null
    scheduleRender()
    return
  }

  if (payload.type === 'round-start') {
    const gameType = parseGameType(payload.gameType)
    player.gameType = gameType
    player.mode = parsePromptMode(payload.mode)
    player.startedAt = typeof payload.startedAt === 'number' ? payload.startedAt : Date.now()
    player.place = null
    player.statusText = '開始'
    player.activeTaskId = null
    player.scrollPosition = 0
    player.dragScrollTop = 0
    player.dragActiveItemId = null
    player.dragPointerX = null
    player.dragPointerY = null

    if (gameType === 'scroll_tap') {
      const tasks = parseScrollTapTasks(payload.tasks).map((task) => ({ ...task, done: false }))
      if (tasks.length === 0) {
        return
      }
      player.dotCount = parseDotCount(payload.dotCount, player.dotCount)
      player.scrollTasks = tasks
      player.dragItems = []
      player.prompts = []
      player.prompt = ''
      player.input = ''
      player.totalQuestions = tasks.length
      player.currentQuestion = 0
      player.progress = 0
      player.finished = false
      scheduleRender()
      sendScrollProgress(player, null)
      return
    }

    if (gameType === 'drag_drop') {
      const items = parseDragItems(payload.items).map((item) => ({ ...item, done: false }))
      if (items.length === 0) {
        return
      }
      const pairCount = parsePairCount(payload.pairCount, player.pairCount)
      player.pairCount = pairCount
      player.dragItems = items
      player.scrollTasks = []
      player.prompts = []
      player.prompt = ''
      player.input = ''
      player.totalQuestions = pairCount
      player.currentQuestion = 0
      player.progress = 0
      player.finished = false
      scheduleRender()
      sendDragProgress(player, null)
      return
    }

    if (!Array.isArray(payload.prompts)) {
      return
    }
    const prompts = payload.prompts.filter((item): item is string => typeof item === 'string' && item.length > 0)
    if (prompts.length === 0) {
      return
    }

    player.scrollTasks = []
    player.dragItems = []
    player.prompts = prompts
    player.totalQuestions = prompts.length
    player.currentQuestion = 1
    player.prompt = prompts[0]
    player.input = ''
    player.progress = 0
    player.finished = false
    scheduleRender()
    return
  }

  if (payload.type === 'prompt' && typeof payload.prompt === 'string') {
    player.scrollTasks = []
    player.dragItems = []
    player.dragScrollTop = 0
    player.dragActiveItemId = null
    player.dragPointerX = null
    player.dragPointerY = null
    player.prompts = [payload.prompt]
    player.totalQuestions = 1
    player.currentQuestion = 1
    player.prompt = payload.prompt
    player.mode = parsePromptMode(payload.mode)
    player.gameType = parseGameType(payload.gameType)
    player.startedAt = typeof payload.startedAt === 'number' ? payload.startedAt : Date.now()
    player.input = ''
    player.progress = 0
    player.finished = false
    player.place = null
    player.statusText = '開始'
    scheduleRender()
    return
  }

  if (payload.type === 'placement' && typeof payload.place === 'number') {
    player.place = Math.max(1, Math.floor(payload.place))
    scheduleRender()
    return
  }

  if (payload.type === 'rename' && typeof payload.name === 'string') {
    player.name = normalizeName(payload.name, player.name)
    player.statusText = `名前が「${player.name}」に更新されました。`
    sendPlayerProfile(player)
    scheduleRender()
  }
}

function startRound(): void {
  const host = hostRuntime
  if (!host) {
    return
  }

  if (host.gameType === 'scroll_tap') {
    startScrollTapRound(host)
    return
  }

  if (host.gameType === 'drag_drop') {
    startDragDropRound(host)
    return
  }

  startTypingRound(host)
}

function endRound(host: HostRuntime): void {
  host.startedAt = null
  host.prompts = []
  host.scrollTasks = []
  host.dragItems = []
  host.prompt = ''
  host.currentQuestion = 0
  host.totalQuestions = 0
  host.notice = 'ゲームを終了しました。次のゲームを開始できます。'

  for (const participant of host.participants.values()) {
    participant.progress = 0
    participant.typed = ''
    participant.done = false
    participant.currentQuestion = 0
    participant.totalQuestions = 0
    participant.place = null
    participant.finishedAt = undefined
    participant.scrollTasks = []
    participant.scrollPosition = 0
    participant.activeTaskId = null
    participant.dragItems = []
    participant.dragPointerX = null
    participant.dragPointerY = null

    sendToParticipant(host, participant.id, {
      type: 'round-reset',
      gameType: host.gameType,
    })
  }

  scheduleRender()
}

function startTypingRound(host: HostRuntime): void {
  const prompts = pickPromptSet(host.gameType, host.mode, host.questionCount)
  if (prompts.length === 0) {
    host.notice = 'お題がありません。'
    scheduleRender()
    return
  }

  const startedAt = Date.now()

  host.scrollTasks = []
  host.dragItems = []
  host.prompts = prompts
  host.totalQuestions = prompts.length
  host.currentQuestion = 1
  host.prompt = prompts[0]
  host.startedAt = startedAt
  host.notice = `開始しました（${host.totalQuestions}問）。`

  for (const participant of host.participants.values()) {
    participant.progress = 0
    participant.done = false
    participant.typed = ''
    participant.currentQuestion = 1
    participant.totalQuestions = host.totalQuestions
    participant.place = null
    participant.finishedAt = undefined
    participant.scrollTasks = []
    participant.scrollPosition = 0
    participant.activeTaskId = null
    participant.dragItems = []
    participant.dragPointerX = null
    participant.dragPointerY = null
  }

  for (const participantId of host.participants.keys()) {
    if (!host.peers.has(participantId)) {
      setupHostPeer(host, participantId)
    }
    sendRoundStartToParticipant(host, participantId)
  }

  scheduleRender()
}

function startScrollTapRound(host: HostRuntime): void {
  const tasks = createScrollTapTasks(host.dotCount)
  if (tasks.length === 0) {
    host.notice = 'タスクを作成できませんでした。'
    scheduleRender()
    return
  }

  const startedAt = Date.now()
  host.prompts = []
  host.scrollTasks = cloneScrollTapTasks(tasks)
  host.dragItems = []
  host.totalQuestions = tasks.length
  host.currentQuestion = 0
  host.prompt = '丸をタップ、星を長押し'
  host.startedAt = startedAt
  host.notice = `開始しました（丸${host.dotCount}個 + 星${tasks.length - host.dotCount}個）。`

  for (const participant of host.participants.values()) {
    participant.progress = 0
    participant.done = false
    participant.typed = ''
    participant.currentQuestion = 0
    participant.totalQuestions = host.totalQuestions
    participant.place = null
    participant.finishedAt = undefined
    participant.scrollTasks = cloneScrollTapTasks(tasks)
    participant.scrollPosition = 0
    participant.activeTaskId = null
    participant.dragItems = []
    participant.dragPointerX = null
    participant.dragPointerY = null
  }

  for (const participantId of host.participants.keys()) {
    if (!host.peers.has(participantId)) {
      setupHostPeer(host, participantId)
    }
    sendRoundStartToParticipant(host, participantId)
  }

  scheduleRender()
}

function startDragDropRound(host: HostRuntime): void {
  const pairCount = parsePairCount(host.pairCount, host.pairCount)
  host.pairCount = pairCount
  const items = createDragItems(pairCount)
  if (items.length === 0) {
    host.notice = '記号を作成できませんでした。'
    scheduleRender()
    return
  }

  const startedAt = Date.now()
  host.prompts = []
  host.scrollTasks = []
  host.dragItems = cloneDragItems(items)
  host.totalQuestions = pairCount
  host.currentQuestion = 0
  host.prompt = '同じ記号を左右でつなぐ'
  host.startedAt = startedAt
  host.notice = `開始しました（${pairCount}ペア）。`

  for (const participant of host.participants.values()) {
    participant.progress = 0
    participant.done = false
    participant.typed = ''
    participant.currentQuestion = 0
    participant.totalQuestions = host.totalQuestions
    participant.place = null
    participant.finishedAt = undefined
    participant.scrollTasks = []
    participant.scrollPosition = 0
    participant.activeTaskId = null
    participant.dragItems = cloneDragItems(items)
    participant.dragPointerX = null
    participant.dragPointerY = null
  }

  for (const participantId of host.participants.keys()) {
    if (!host.peers.has(participantId)) {
      setupHostPeer(host, participantId)
    }
    sendRoundStartToParticipant(host, participantId)
  }

  scheduleRender()
}

function sendRoundStartToParticipant(host: HostRuntime, participantId: string): void {
  if (!host.startedAt) {
    return
  }

  if (host.gameType === 'scroll_tap') {
    sendToParticipant(host, participantId, {
      type: 'round-start',
      gameType: host.gameType,
      startedAt: host.startedAt,
      dotCount: host.dotCount,
      tasks: host.scrollTasks.map((task) => ({
        id: task.id,
        kind: task.kind,
        lane: task.lane,
        offset: task.offset,
        done: false,
      })),
    })
    return
  }

  if (host.gameType === 'drag_drop') {
    sendToParticipant(host, participantId, {
      type: 'round-start',
      gameType: host.gameType,
      startedAt: host.startedAt,
      pairCount: host.pairCount,
      items: host.dragItems.map((item) => ({
        id: item.id,
        side: item.side,
        symbol: item.symbol,
        slot: item.slot,
        done: false,
      })),
    })
    return
  }

  sendToParticipant(host, participantId, {
    type: 'round-start',
    prompts: host.prompts,
    mode: host.mode,
    gameType: host.gameType,
    startedAt: host.startedAt,
  })
}

function sendPlayerProfile(player: PlayerRuntime): void {
  sendWs(player.ws, {
    type: 'profile',
    name: player.name,
    ready: player.ready,
  })
}

function updatePlacements(host: HostRuntime): void {
  const finished = Array.from(host.participants.values())
    .filter((participant) => participant.done && typeof participant.finishedAt === 'number')
    .sort((a, b) => (a.finishedAt ?? Number.MAX_SAFE_INTEGER) - (b.finishedAt ?? Number.MAX_SAFE_INTEGER) || a.joinedAt - b.joinedAt)

  const placementById = new Map<string, number>()
  finished.forEach((participant, index) => {
    placementById.set(participant.id, index + 1)
  })

  for (const participant of host.participants.values()) {
    const nextPlace = placementById.get(participant.id) ?? null
    if (participant.place === nextPlace) {
      continue
    }
    participant.place = nextPlace
    if (nextPlace) {
      sendToParticipant(host, participant.id, {
        type: 'placement',
        place: nextPlace,
      })
    }
  }
}

function updatePlayerPromptUI(player: PlayerRuntime): void {
  const promptEl = document.getElementById('player-prompt')
  if (!promptEl) {
    return
  }

  promptEl.innerHTML = buildPromptMarkup(player.prompt, player.input)
}

function createRoomId(): string {
  let value = ''
  for (let i = 0; i < 6; i += 1) {
    value += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)]
  }
  return value
}

function createPeerId(prefix: string): string {
  const uuid =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

  return `${prefix}${uuid}`
}

function buildWsUrl(role: 'host' | 'player', roomId: string, peerId: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const params = new URLSearchParams({
    room: roomId,
    role,
    peerId,
  })
  return `${protocol}//${window.location.host}/ws?${params.toString()}`
}

function sendWs(ws: WebSocket | null, payload: JsonRecord): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    return
  }
  ws.send(JSON.stringify(payload))
}

function sendChannel(channel: RTCDataChannel | null, payload: JsonRecord): void {
  if (!channel || channel.readyState !== 'open') {
    return
  }
  channel.send(JSON.stringify(payload))
}

function sendRelay(ws: WebSocket | null, targetId: string | null, payload: JsonRecord): void {
  if (!targetId) {
    return
  }
  sendWs(ws, {
    type: 'relay',
    targetId,
    payload,
  })
}

function sendToParticipant(host: HostRuntime, participantId: string, payload: JsonRecord): void {
  const peer = host.peers.get(participantId)
  if (peer?.channel && peer.channel.readyState === 'open') {
    sendChannel(peer.channel, payload)
    return
  }
  sendRelay(host.ws, participantId, payload)
}

function sendToHost(player: PlayerRuntime, payload: JsonRecord): void {
  if (player.channel && player.channel.readyState === 'open') {
    sendChannel(player.channel, payload)
    return
  }
  sendRelay(player.ws, player.hostId, payload)
}

function parseJson(data: unknown): JsonRecord | null {
  try {
    const parsed = JSON.parse(String(data)) as unknown
    if (!isRecord(parsed)) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

function normalizeName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback
  }
  const trimmed = value.trim()
  if (!trimmed) {
    return fallback
  }
  return trimmed.slice(0, 24)
}

function updateUrl(params: { host?: string; join?: string }): void {
  const next = new URLSearchParams()
  if (params.host) {
    next.set('host', params.host)
  }
  if (params.join) {
    next.set('join', params.join)
  }

  const queryString = next.toString()
  const nextUrl = queryString ? `${window.location.pathname}?${queryString}` : window.location.pathname
  window.history.replaceState({}, '', nextUrl)
}

function cleanupHost(): void {
  if (!hostRuntime) {
    return
  }

  hostRuntime.ws?.close(1000, 'cleanup')

  for (const peer of hostRuntime.peers.values()) {
    peer.channel?.close()
    peer.pc.close()
  }

  hostRuntime.peers.clear()
  hostRuntime.participants.clear()
  hostRuntime = null
}

function cleanupPlayer(): void {
  if (!playerRuntime) {
    return
  }

  playerRuntime.channel?.close()
  playerRuntime.pc?.close()
  playerRuntime.ws?.close(1000, 'cleanup')
  playerRuntime = null
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null
}
