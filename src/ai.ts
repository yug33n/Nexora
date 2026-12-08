import { Capacitor, registerPlugin } from '@capacitor/core'
import type { AiEvent, ReminderKind } from './notifications'
import { addDays, daysBetween, isValidIsoDate, todayIso, toIsoDate } from './notifications'

export type AiStatus = {
  available: boolean
  state: 'ready' | 'no-model' | 'web' | 'error'
  modelName?: string
  modelSize?: number
  message?: string
}

type NativeAiResult = {
  raw?: string
  error?: string
  state?: string
}

interface OnDeviceAiPlugin {
  getStatus(): Promise<AiStatus>
  pickModel(): Promise<AiStatus>
  clearModel(): Promise<AiStatus>
  extractEvents(options: { title: string; text: string; today: string }): Promise<NativeAiResult>
}

const nativeAi = registerPlugin<OnDeviceAiPlugin>('OnDeviceAi')
export const aiSupported = Capacitor.getPlatform() === 'android'

export async function getAiStatus(): Promise<AiStatus> {
  if (!aiSupported) return { available: false, state: 'web' }
  try {
    return await nativeAi.getStatus()
  } catch {
    return { available: false, state: 'error', message: 'Не удалось проверить модель.' }
  }
}

export async function pickAiModel(): Promise<AiStatus> {
  if (!aiSupported) return { available: false, state: 'web' }
  return nativeAi.pickModel()
}

export async function clearAiModel(): Promise<AiStatus> {
  if (!aiSupported) return { available: false, state: 'web' }
  return nativeAi.clearModel()
}

export type ExtractionResult = {
  events: AiEvent[]
  source: 'litert-lm' | 'heuristic'
}

export async function extractEvents(title: string, body: string): Promise<ExtractionResult> {
  const today = todayIso()
  if (aiSupported && (title.trim() || body.trim())) {
    try {
      const result = await nativeAi.extractEvents({ title, text: body, today })
      if (result.raw) {
        const parsed = parseModelEvents(result.raw, today)
        if (parsed !== null && parsed.length > 0) return { events: parsed, source: 'litert-lm' }
      }
    } catch {
      // Fall through to the built-in date parser.
    }
  }
  return { events: heuristicExtract(title, body, today), source: 'heuristic' }
}

export function parseModelEvents(raw: string, today = todayIso()): AiEvent[] | null {
  const cleaned = raw.replace(/```(?:json)?/gi, '').trim()
  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    const start = cleaned.indexOf('[')
    const end = cleaned.lastIndexOf(']')
    if (start < 0 || end <= start) return null
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1))
    } catch {
      return null
    }
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { events?: unknown }).events)
      ? (parsed as { events: unknown[] }).events
      : null
  if (!list) return null

  const events: AiEvent[] = []
  const seen = new Set<string>()
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const value = item as Record<string, unknown>
    const title = firstString(value.title, value.name, value.summary)
    const date = normalizeDate(firstString(value.date, value.when, value.start_date), today)
    if (!title || !date) continue
    const kind = normalizeKind(firstString(value.kind, value.type))
    let normalizedDate = date
    if (kind === 'birthday' && daysBetween(today, normalizedDate) < 0) {
      const [year, month, day] = normalizedDate.split('-').map(Number)
      normalizedDate = `${year + 1}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    }
    if (daysBetween(today, normalizedDate) < 0) continue
    const time = normalizeTime(firstString(value.time, value.at))
    const key = `${normalizedDate}|${title.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    events.push({
      title: title.slice(0, 90),
      kind,
      date: normalizedDate,
      time,
      quote: firstString(value.quote, value.evidence, value.source_text),
    })
    if (events.length >= 6) break
  }
  return events
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

function normalizeKind(value: string): ReminderKind {
  const kind = value.toLowerCase()
  if (kind.includes('birthday') || kind.includes('рожд') || kind.includes('днюх')) return 'birthday'
  if (kind.includes('deadline') || kind.includes('дедлайн') || kind.includes('срок') || kind.includes('due')) return 'deadline'
  if (kind.includes('event') || kind.includes('событ') || kind.includes('встреч') || kind.includes('meeting')) return 'event'
  return 'reminder'
}

function normalizeDate(value: string, today: string): string {
  if (!value) return ''
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (iso) {
    const candidate = `${iso[1]}-${iso[2]}-${iso[3]}`
    return isValidIsoDate(candidate) ? candidate : ''
  }
  const numeric = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?$/.exec(value)
  if (numeric) {
    const day = Number(numeric[1])
    const month = Number(numeric[2])
    const year = numeric[3]
      ? Number(numeric[3].length === 2 ? `20${numeric[3]}` : numeric[3])
      : inferYear(day, month, today)
    const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    return isValidIsoDate(candidate) ? candidate : ''
  }
  return ''
}

function normalizeTime(value: string): string | undefined {
  if (!value) return undefined
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim())
  if (!match) return undefined
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return undefined
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function inferYear(day: number, month: number, today: string): number {
  const year = Number(today.slice(0, 4))
  const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return isValidIsoDate(candidate) && daysBetween(today, candidate) < 0 ? year + 1 : year
}

const MONTH_PATTERN = '(январ[яь]?|янв\\.?|феврал[яь]?|фев\\.?|март[а]?|мар\\.?|апрел[яь]?|апр\\.?|ма[йя]|июн[яь]?|июл[яь]?|август[а]?|авг\\.?|сентябр[яь]?|сент?\\.?|октябр[яь]?|окт\\.?|ноябр[яь]?|ноя\\.?|декабр[яь]?|дек\\.?)'

const WEEKDAYS: Record<string, number> = {
  воскресенье: 0,
  понедельник: 1,
  вторник: 2,
  среда: 3,
  среду: 3,
  четверг: 4,
  пятница: 5,
  пятницу: 5,
  суббота: 6,
  субботу: 6,
}

function monthNumber(token: string): number {
  const value = token.toLowerCase().replace(/\./g, '')
  if (value.startsWith('янв')) return 1
  if (value.startsWith('фев')) return 2
  if (value.startsWith('мар')) return 3
  if (value.startsWith('апр')) return 4
  if (value.startsWith('ма')) return 5
  if (value.startsWith('июн')) return 6
  if (value.startsWith('июл')) return 7
  if (value.startsWith('авг')) return 8
  if (value.startsWith('сен')) return 9
  if (value.startsWith('окт')) return 10
  if (value.startsWith('ноя')) return 11
  if (value.startsWith('дек')) return 12
  return 0
}

function dateFromParts(day: number, month: number, year: number): string {
  const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return isValidIsoDate(candidate) ? candidate : ''
}

type DateHit = { date: string; matched: string }

function findDate(sentence: string, today: string): DateHit | null {
  const lower = sentence.toLowerCase()

  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(sentence)
  if (iso) {
    const candidate = dateFromParts(Number(iso[3]), Number(iso[2]), Number(iso[1]))
    if (candidate) return { date: candidate, matched: iso[0] }
  }

  const numeric = /(?:^|[^\d])(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?!\d)/.exec(sentence)
  if (numeric) {
    const day = Number(numeric[1])
    const month = Number(numeric[2])
    const year = numeric[3]
      ? Number(numeric[3].length === 2 ? `20${numeric[3]}` : numeric[3])
      : inferYear(day, month, today)
    const candidate = dateFromParts(day, month, year)
    if (candidate) return { date: candidate, matched: numeric[0] }
  }

  const named = new RegExp(`(?:^|[^\\d])(\\d{1,2})\\s+${MONTH_PATTERN}(?:\\s+(\\d{4}))?`, 'i').exec(sentence)
  if (named) {
    const day = Number(named[1])
    const month = monthNumber(named[2])
    const year = named[3] ? Number(named[3]) : inferYear(day, month, today)
    const candidate = dateFromParts(day, month, year)
    if (candidate) return { date: candidate, matched: named[0] }
  }

  if (/послезавтра/.test(lower)) return { date: addDays(today, 2), matched: 'послезавтра' }
  if (/(?:^|[^\p{L}])завтра(?:[^\p{L}]|$)/u.test(lower)) return { date: addDays(today, 1), matched: 'завтра' }
  if (/(?:^|[^\p{L}])сегодня(?:[^\p{L}]|$)/u.test(lower)) return { date: today, matched: 'сегодня' }

  const relative = /через\s+(\d{1,2})\s*(день|дня|дней|недел[юи]|неделю|месяц|месяца|год|года)/i.exec(lower)
  if (relative) {
    const amount = Number(relative[1])
    const unit = relative[2]
    if (unit.startsWith('д')) return { date: addDays(today, amount), matched: relative[0] }
    if (unit.startsWith('недел')) return { date: addDays(today, amount * 7), matched: relative[0] }
    if (unit.startsWith('месяц')) {
      const [year, month, day] = today.split('-').map(Number)
      const date = new Date(year, month - 1 + amount, day)
      return { date: toIsoDate(date), matched: relative[0] }
    }
    const [year, month, day] = today.split('-').map(Number)
    return { date: toIsoDate(new Date(year + amount, month - 1, day)), matched: relative[0] }
  }

  const weekday = /(?:^|[^\p{L}])(?:в|во)\s+(воскресенье|понедельник|вторник|среду|среда|четверг|пятницу|пятница|субботу|суббота)(?:[^\p{L}]|$)/u.exec(lower)
  if (weekday) {
    const target = WEEKDAYS[weekday[1]]
    if (target !== undefined) {
      const current = new Date(`${today}T12:00:00`).getDay()
      const ahead = (target - current + 7) % 7
      return { date: addDays(today, ahead), matched: weekday[0] }
    }
  }

  return null
}

function findTime(sentence: string): string | undefined {
  const explicit = /(?:^|[^\d])(\d{1,2}):(\d{2})(?!\d)/.exec(sentence)
  if (explicit) {
    const hours = Number(explicit[1])
    const minutes = Number(explicit[2])
    if (hours <= 23 && minutes <= 59) {
      return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
    }
  }
  const worded = /(?:^|[^\d])(?:в|к|до)\s+(\d{1,2})(?:\s*(?:ч|час(?:а|ов)?))?(?![\d:./])/i.exec(sentence)
  if (worded) {
    const hours = Number(worded[1])
    if (hours <= 23) return `${String(hours).padStart(2, '0')}:00`
  }
  return undefined
}

function detectKind(sentence: string): ReminderKind {
  const text = sentence.toLowerCase()
  if (/день\s+рожд|днюх|родил(?:ся|ась)|дата\s+рожд/.test(text)) return 'birthday'
  if (/дедлайн|срок|сдать|сдач|не\s+позднее|защит[аы]|экзамен|зач[её]т|контрольн|оплат|отчёт|отчет/.test(text)) return 'deadline'
  if (/встреч|созвон|звонок|событи|концерт|лекци|вебинар|поездк|матч|конференц|свидан|тренировк|игра/.test(text)) return 'event'
  return 'reminder'
}

function cleanTitle(sentence: string): string {
  const cleaned = sentence
    .replace(/^[\s\-–—•*]+/u, '')
    .replace(/\s+/g, ' ')
    .replace(/[.;,]+$/u, '')
    .trim()
  return cleaned.length > 90 ? `${cleaned.slice(0, 87).trimEnd()}…` : cleaned
}

export function heuristicExtract(title: string, body: string, today = todayIso()): AiEvent[] {
  const text = [title, body].filter(Boolean).join('\n')
  const chunks = text.split(/\n+|(?<=[.!?;])\s+/u).map((part) => part.trim()).filter(Boolean)
  const events: AiEvent[] = []
  const seen = new Set<string>()

  for (const chunk of chunks) {
    const hit = findDate(chunk, today)
    if (!hit) continue
    const kind = detectKind(chunk)
    let date = hit.date
    if (kind === 'birthday' && daysBetween(today, date) < 0) {
      const [year, month, day] = date.split('-').map(Number)
      date = `${year + 1}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    }
    if (daysBetween(today, date) < 0) continue
    const eventTitle = cleanTitle(chunk)
    if (!eventTitle) continue
    const key = `${date}|${eventTitle.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    events.push({
      title: eventTitle,
      kind,
      date,
      time: findTime(chunk),
      quote: chunk.length > 180 ? `${chunk.slice(0, 177).trimEnd()}…` : chunk,
    })
    if (events.length >= 6) break
  }

  return events
}
