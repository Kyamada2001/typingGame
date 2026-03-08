import { Hono } from 'hono'
import { renderer } from './renderer'
import { Script } from 'vite-ssr-components/hono'

type Role = 'host' | 'player'

type RoomMessage = {
  type: string
  [key: string]: unknown
}

type HostConnection = {
  id: string
  ws: WebSocket
}

type PlayerConnection = {
  id: string
  ws: WebSocket
  name: string
  ready: boolean
  joinedAt: number
}

const app = new Hono()

const safeSend = (ws: WebSocket | undefined, message: RoomMessage): void => {
  if (!ws || ws.readyState !== 1) {
    return
  }
  ws.send(JSON.stringify(message))
}

const normalizeName = (value: unknown, fallback: string): string => {
  if (typeof value !== 'string') {
    return fallback
  }

  const trimmed = value.trim()
  if (!trimmed) {
    return fallback
  }

  return trimmed.slice(0, 24)
}

const parseMessage = (raw: string): RoomMessage | null => {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') {
      return null
    }
    return parsed as RoomMessage
  } catch {
    return null
  }
}

app.use(renderer)

app.get('/', (c) => {
  return c.render(
    <main id="app">
      <noscript>JavaScript を有効にしてください。</noscript>
      <Script src="/src/main.ts" />
    </main>
  )
})

app.get('/ws', async (c) => {
  const roomId = (c.req.query('room') ?? '').trim().toUpperCase()

  if (!roomId) {
    return new Response('room is required', { status: 400 })
  }

  const env = c.env as unknown as {
    ROOMS?: DurableObjectNamespace
  }

  if (!env.ROOMS) {
    return new Response('ROOMS binding not configured', { status: 500 })
  }

  const id = env.ROOMS.idFromName(roomId)
  const stub = env.ROOMS.get(id)

  const url = new URL(c.req.url)
  url.pathname = '/connect'

  const forwardRequest = new Request(url.toString(), c.req.raw)
  return stub.fetch(forwardRequest)
})

export class RoomDurableObject {
  private host?: HostConnection
  private players = new Map<string, PlayerConnection>()

  constructor(_state: DurableObjectState, _env: unknown) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname !== '/connect') {
      return new Response('Not found', { status: 404 })
    }

    const upgradeHeader = request.headers.get('Upgrade')
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
      return new Response('Expected websocket', { status: 426 })
    }

    const role = url.searchParams.get('role') === 'host' ? 'host' : 'player'
    const clientId = (url.searchParams.get('peerId') ?? '').trim()

    if (!clientId) {
      return new Response('peerId is required', { status: 400 })
    }

    const pair = new WebSocketPair()
    const client = pair[0]
    const server = pair[1]

    this.handleSocket(server, role, clientId)

    return new Response(null, {
      status: 101,
      webSocket: client,
    })
  }

  private notifyHostParticipants(): void {
    if (!this.host) {
      return
    }

    const participants = Array.from(this.players.values())
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((player) => ({
        id: player.id,
        name: player.name,
        ready: player.ready,
        joinedAt: player.joinedAt,
      }))

    safeSend(this.host.ws, {
      type: 'participants',
      participants,
    })
  }

  private relaySignal(senderRole: Role, senderId: string, targetId: string, payload: RoomMessage): void {
    if (senderRole === 'host') {
      const target = this.players.get(targetId)
      safeSend(target?.ws, {
        type: 'signal',
        fromId: senderId,
        signalType: payload.signalType,
        data: payload.data,
      })
      return
    }

    if (!this.host) {
      return
    }

    safeSend(this.host.ws, {
      type: 'signal',
      fromId: senderId,
      signalType: payload.signalType,
      data: payload.data,
    })
  }

  private relayMessage(senderRole: Role, senderId: string, targetId: string, payload: RoomMessage): void {
    if (senderRole === 'host') {
      const target = this.players.get(targetId)
      safeSend(target?.ws, {
        type: 'relay',
        fromId: senderId,
        payload,
      })
      return
    }

    if (!this.host) {
      return
    }

    safeSend(this.host.ws, {
      type: 'relay',
      fromId: senderId,
      payload,
    })
  }

  private closeAllPlayers(reason: string, message: string): void {
    for (const player of this.players.values()) {
      safeSend(player.ws, {
        type: 'room-closed',
        message,
      })
      player.ws.close(1001, reason)
    }
    this.players.clear()
  }

  private handleSocket(ws: WebSocket, role: Role, clientId: string): void {
    ws.accept()

    if (role === 'host') {
      if (this.host && this.host.id !== clientId) {
        safeSend(this.host.ws, {
          type: 'room-closed',
          message: '新しいホスト接続に切り替えました。',
        })
        this.host.ws.close(1001, 'host replaced')
      }
      this.host = { id: clientId, ws }
      this.notifyHostParticipants()
    } else {
      const existing = this.players.get(clientId)
      this.players.set(clientId, {
        id: clientId,
        ws,
        name: existing?.name ?? `参加者-${clientId.slice(0, 4)}`,
        ready: existing?.ready ?? true,
        joinedAt: existing?.joinedAt ?? Date.now(),
      })
      this.notifyHostParticipants()
    }

    ws.addEventListener('message', (event) => {
      const payload = parseMessage(String(event.data))
      if (!payload) {
        return
      }

      if (payload.type === 'signal' && typeof payload.targetId === 'string') {
        this.relaySignal(role, clientId, payload.targetId, payload)
        return
      }

      if (payload.type === 'relay' && typeof payload.targetId === 'string' && payload.payload && typeof payload.payload === 'object') {
        this.relayMessage(role, clientId, payload.targetId, payload.payload as RoomMessage)
        return
      }

      if (role === 'player' && payload.type === 'profile') {
        const player = this.players.get(clientId)
        if (!player) {
          return
        }

        player.name = normalizeName(payload.name, player.name)
        if (typeof payload.ready === 'boolean') {
          player.ready = payload.ready
        }

        this.notifyHostParticipants()
      }
    })

    ws.addEventListener('close', () => {
      if (role === 'host') {
        this.host = undefined
        this.closeAllPlayers('host disconnected', 'ホストが退出しました。')
        return
      }

      this.players.delete(clientId)
      this.notifyHostParticipants()
    })

    ws.addEventListener('error', () => {
      if (role === 'host') {
        this.host = undefined
        this.closeAllPlayers('host error', 'ホスト側でエラーが発生しました。')
        return
      }

      this.players.delete(clientId)
      this.notifyHostParticipants()
    })
  }
}

export default app
