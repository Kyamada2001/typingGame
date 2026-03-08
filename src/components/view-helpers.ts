export function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function computeMatchIndex(input: string, prompt: string): number {
  const left = input.toLowerCase()
  const right = prompt.toLowerCase()

  let inputIndex = 0
  let promptIndex = 0

  while (promptIndex < right.length) {
    const promptChar = right[promptIndex]
    if (isIgnorableSpace(promptChar)) {
      promptIndex += 1
      continue
    }

    while (inputIndex < left.length && isIgnorableSpace(left[inputIndex])) {
      inputIndex += 1
    }

    if (inputIndex >= left.length) {
      break
    }

    if (left[inputIndex] !== promptChar) {
      break
    }

    inputIndex += 1
    promptIndex += 1
  }

  while (promptIndex < right.length && isIgnorableSpace(right[promptIndex])) {
    promptIndex += 1
  }

  return promptIndex
}

function isIgnorableSpace(char: string): boolean {
  return char.trim() === ''
}

export function buildPromptMarkup(prompt: string, input: string): string {
  if (!prompt) {
    return '準備中'
  }

  const matched = computeMatchIndex(input, prompt)
  const done = escapeHtml(prompt.slice(0, matched))
  const rest = escapeHtml(prompt.slice(matched))
  return `<span class="prompt-hit">${done}</span><span>${rest}</span>`
}

export function renderPlaceBadge(place: number | null, extraClass = ''): string {
  if (!place) {
    return ''
  }

  const cls = extraClass ? ` ${extraClass}` : ''
  if (place === 1) {
    return `<div class="place-badge first${cls}"><span class="crown-icon" aria-hidden="true"></span><span>1着</span></div>`
  }

  return `<div class="place-badge${cls}">${place}着</div>`
}
