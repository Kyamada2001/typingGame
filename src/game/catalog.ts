export type PromptMode = 'all' | 'en' | 'kata'
export type GameType = 'typing' | 'scroll_tap' | 'drag_drop'

type PromptBuckets = {
  en: string[]
  ja: string[]
  hira: string[]
  kata: string[]
}

type GameDefinition = {
  id: GameType
  label: string
  prompts: PromptBuckets
}

const CLASSIC_PROMPTS: PromptBuckets = {
  en: [
    'good morning everyone',
    'let us type together',
    'practice makes progress',
    'today is a bright day',
    'kind words build trust',
    'slow and steady typing',
    'small steps every day',
    'stay calm and breathe',
  ],
  ja: [
    'きょうも いっしょに がんばろう',
    'ゆっくり ていねいに うってみよう',
    'みんなで たのしく れんしゅうしよう',
    'えがおで たいぴんぐ ちゃれんじ',
    'あせらず こつこつ すすめよう',
    'しんこきゅうして つぎの もじへ',
  ],
  hira: [
    'おはようございます',
    'ゆっくりうってみよう',
    'きょうもたのしくれんしゅう',
    'みんなでいっしょにがんばる',
    'あいうえおかきくけこ',
    'さしすせそたちつてと',
  ],
  kata: [
    'オハヨウゴザイマス',
    'ユックリウッテミヨウ',
    'ミンナデタノシクレンシュウ',
    'アイウエオカキクケコ',
    'サシスセソタチツテト',
    'スマホデタイピングチャレンジ',
  ],
}

const GAME_DEFINITIONS: Record<GameType, GameDefinition> = {
  typing: {
    id: 'typing',
    label: '入力ゲーム',
    prompts: CLASSIC_PROMPTS,
  },
  scroll_tap: {
    id: 'scroll_tap',
    label: 'スクロール&タップ',
    prompts: {
      en: [],
      ja: [],
      hira: [],
      kata: [],
    },
  },
  drag_drop: {
    id: 'drag_drop',
    label: 'ドラッグ&ドロップ',
    prompts: {
      en: [],
      ja: [],
      hira: [],
      kata: [],
    },
  },
}

export const GAME_TYPE_OPTIONS: Array<{ id: GameType; label: string }> = Object.values(GAME_DEFINITIONS).map(
  (game) => ({
    id: game.id,
    label: game.label,
  })
)

export function pickPromptSet(gameType: GameType, mode: PromptMode, count: number): string[] {
  const definition = GAME_DEFINITIONS[gameType] ?? GAME_DEFINITIONS.typing
  const source =
    mode === 'en'
      ? definition.prompts.en
      : mode === 'kata'
        ? definition.prompts.kata
        : [
            ...definition.prompts.en,
            ...definition.prompts.ja,
            ...definition.prompts.hira,
            ...definition.prompts.kata,
          ]

  if (source.length === 0 || count <= 0) {
    return []
  }

  const result: string[] = []
  for (let i = 0; i < count; i += 1) {
    result.push(source[Math.floor(Math.random() * source.length)])
  }

  return result
}

export function parsePromptMode(raw: unknown): PromptMode {
  if (raw === 'en' || raw === 'kata' || raw === 'all') {
    return raw
  }
  return 'all'
}

export function parseGameType(raw: unknown): GameType {
  if (raw === 'scroll_tap' || raw === 'drag_drop') {
    return raw
  }
  if (raw === 'quick' || raw === 'classic' || raw === 'typing') {
    return 'typing'
  }
  return 'typing'
}

export function isTypingGameType(gameType: GameType): boolean {
  return gameType === 'typing'
}
