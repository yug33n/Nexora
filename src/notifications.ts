import type { Note } from './types'

export type ReminderKind = 'event' | 'deadline' | 'reminder' | 'birthday'
export type ReminderSource = 'ai' | 'manual' | 'birthday'
export type ReminderStatus = 'pending' | 'done' | 'dismissed'

export type Person = {
  id: string
  name: string
  birthday?: string
  note?: string
}

export type Reminder = {
  id: string
  title: string
  kind: ReminderKind
  dueDate: string
  dueTime?: string
  noteId?: string
  spaceId?: string
  personId?: string
  source: ReminderSource
  status: ReminderStatus
  createdAt: number
  quote?: string
}

export type AiEvent = {
  title: string
  kind: ReminderKind
  date: string
  time?: string
  quote?: string
}

export type Suggestion = {
  id: string
  noteId: string
  spaceId: string
  noteTitle: string
  event: AiEvent
  source: 'litert-lm' | 'heuristic'
  createdAt: number
  status: 'pending' | 'accepted' | 'dismissed'
}

export type NoteMeta = {
  draft?: boolean
  updatedAt?: number
}

export type NotificationSettings = {
  staleDraftDays: number
  birthdayWindowDays: number
  deviceEnabled?: boolean
}

export type NotificationStore = {
  version: 1
  people: Person[]
  reminders: Reminder[]
  suggestions: Suggestion[]
  noteMeta: Record<string, NoteMeta>
  dismissedDrafts: Record<string, number>
  dismissedBirthdays: Record<string, string>
  settings: NotificationSettings
}

export const KIND_LABELS: Record<ReminderKind, string> = {
  event: 'Событие',
  deadline: 'Дедлайн',
  reminder: 'Напоминание',
  birthday: 'День рождения',
}

const STORE_KEY = 'nexora_notifications_v1'
const DAY = 86_400_000

export function uid(prefix = ''): string {
  const random = globalThis.crypto?.randomUUID?.()
    ?? Math.random().toString(36).slice(2) + Date.now().toString(36)
  return `${prefix}${random}`
}

export function defaultNotificationStore(): NotificationStore {
  return {
    version: 1,
    people: [],
    reminders: [],
    suggestions: [],
    noteMeta: {},
    dismissedDrafts: {},
    dismissedBirthdays: {},
    settings: { staleDraftDays: 7, birthdayWindowDays: 30, deviceEnabled: false },
  }
}

export function loadNotificationStore(): NotificationStore {
  try {
    const raw = localStorage.getItem(STORE_KEY)
    if (!raw) return defaultNotificationStore()
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return defaultNotificationStore()
    const value = parsed as Partial<NotificationStore>
    const settings = value.settings
    return {
      version: 1,
      people: Array.isArray(value.people) ? value.people.filter(isPerson) : [],
      reminders: Array.isArray(value.reminders) ? value.reminders.filter(isReminder) : [],
      suggestions: Array.isArray(value.suggestions) ? value.suggestions.filter(isSuggestion) : [],
      noteMeta: value.noteMeta && typeof value.noteMeta === 'object' ? value.noteMeta : {},
      dismissedDrafts: value.dismissedDrafts && typeof value.dismissedDrafts === 'object' ? value.dismissedDrafts : {},
      dismissedBirthdays: value.dismissedBirthdays && typeof value.dismissedBirthdays === 'object' ? value.dismissedBirthdays : {},
      settings: {
        staleDraftDays: positiveNumber(settings?.staleDraftDays, 7, 1, 365),
        birthdayWindowDays: positiveNumber(settings?.birthdayWindowDays, 30, 1, 365),
        deviceEnabled: settings?.deviceEnabled === true,
      },
    }
  } catch {
    return defaultNotificationStore()
  }
}

export function saveNotificationStore(store: NotificationStore): NotificationStore {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store))
  } catch {
    // The app keeps working in memory if the WebView storage is unavailable.
  }
  return store
}

function positiveNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback
}

function isPerson(value: unknown): value is Person {
  if (!value || typeof value !== 'object') return false
  const person = value as Person
  return typeof person.id === 'string' && typeof person.name === 'string'
}

function isReminder(value: unknown): value is Reminder {
  if (!value || typeof value !== 'object') return false
  const reminder = value as Reminder
  return typeof reminder.id === 'string'
    && typeof reminder.title === 'string'
    && typeof reminder.dueDate === 'string'
    && ['event', 'deadline', 'reminder', 'birthday'].includes(reminder.kind)
    && ['ai', 'manual', 'birthday'].includes(reminder.source)
    && ['pending', 'done', 'dismissed'].includes(reminder.status)
}

function isSuggestion(value: unknown): value is Suggestion {
  if (!value || typeof value !== 'object') return false
  const suggestion = value as Suggestion
  return typeof suggestion.id === 'string' && !!suggestion.event
    && typeof suggestion.event.title === 'string'
    && typeof suggestion.event.date === 'string'
}

export function parseIsoDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null
}

export function toIsoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function todayIso(now = new Date()): string {
  return toIsoDate(now)
}

function dayNumber(iso: string): number {
  const date = parseIsoDate(iso)
  if (!date) return Number.NaN
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY)
}

export function addDays(iso: string, days: number): string {
  const date = parseIsoDate(iso)
  if (!date) return iso
  date.setDate(date.getDate() + days)
  return toIsoDate(date)
}

export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from)
}

export function isValidIsoDate(value: string): boolean {
  return parseIsoDate(value) !== null
}

export function humanDate(iso: string, withYear = false): string {
  const date = parseIsoDate(iso)
  if (!date) return iso
  return date.toLocaleDateString('ru-RU', withYear
    ? { day: 'numeric', month: 'long', year: 'numeric' }
    : { day: 'numeric', month: 'long' })
}

export function humanDue(iso: string, time?: string, now = new Date()): string {
  const today = todayIso(now)
  const diff = daysBetween(today, iso)
  const label = diff === 0 ? 'Сегодня' : diff === 1 ? 'Завтра' : diff === -1 ? 'Вчера' : humanDate(iso, diff > 300)
  return time ? `${label}, ${time}` : label
}

export function dueTimestamp(reminder: Reminder): number {
  const date = parseIsoDate(reminder.dueDate)
  if (!date) return Number.POSITIVE_INFINITY
  const [hours, minutes] = (reminder.dueTime ?? '23:59').split(':').map(Number)
  date.setHours(hours || 0, minutes || 0, 0, 0)
  return date.getTime()
}

export function nextBirthday(birthday: string, from = todayIso()): { date: string; days: number; age?: number } | null {
  const date = parseIsoDate(birthday)
  if (!date) return null
  const fromDate = parseIsoDate(from)
  if (!fromDate) return null
  let year = fromDate.getFullYear()
  let candidate = `${year}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  if (daysBetween(from, candidate) < 0) {
    year += 1
    candidate = `${year}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  }
  return {
    date: candidate,
    days: daysBetween(from, candidate),
    age: date.getFullYear() > 1900 ? year - date.getFullYear() : undefined,
  }
}

export function formatBirthday(birthday?: string): string {
  if (!birthday) return 'Дата не указана'
  const date = parseIsoDate(birthday)
  if (!date) return birthday
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
}

export type StaleDraft = { note: Note; days: number; updatedAt: number }

export function staleDrafts(
  notes: Note[],
  store: NotificationStore,
  now = Date.now(),
): StaleDraft[] {
  const threshold = store.settings.staleDraftDays * DAY
  return notes.flatMap((note) => {
    const meta = store.noteMeta[note.id]
    if (!meta?.draft || !meta.updatedAt) return []
    const age = now - meta.updatedAt
    if (age < threshold) return []
    if ((store.dismissedDrafts[note.id] ?? 0) >= meta.updatedAt) return []
    return [{ note, days: Math.max(1, Math.floor(age / DAY)), updatedAt: meta.updatedAt }]
  }).sort((left, right) => left.updatedAt - right.updatedAt)
}

export type UpcomingBirthday = {
  person: Person
  date: string
  days: number
  age?: number
}

export function upcomingBirthdays(store: NotificationStore, now = new Date()): UpcomingBirthday[] {
  const today = todayIso(now)
  return store.people.flatMap((person) => {
    if (!person.birthday) return []
    const next = nextBirthday(person.birthday, today)
    if (!next || next.days > store.settings.birthdayWindowDays) return []
    if (store.dismissedBirthdays[person.id] === next.date) return []
    return [{ person, date: next.date, days: next.days, age: next.age }]
  }).sort((left, right) => left.days - right.days)
}

export function pendingSuggestions(store: NotificationStore): Suggestion[] {
  return store.suggestions
    .filter((suggestion) => suggestion.status === 'pending')
    .sort((left, right) => right.createdAt - left.createdAt)
}

export function activeReminders(store: NotificationStore): Reminder[] {
  return store.reminders
    .filter((reminder) => reminder.status === 'pending')
    .sort((left, right) => dueTimestamp(left) - dueTimestamp(right))
}

export function notificationCount(
  store: NotificationStore,
  notes: Note[],
  now = Date.now(),
): number {
  const reminders = activeReminders(store).filter((reminder) => dueTimestamp(reminder) <= now + 3 * DAY)
  return pendingSuggestions(store).length
    + reminders.length
    + staleDrafts(notes, store, now).length
    + upcomingBirthdays(store).length
}

export function withNoteMeta(store: NotificationStore, noteId: string, meta: NoteMeta): NotificationStore {
  return {
    ...store,
    noteMeta: { ...store.noteMeta, [noteId]: { ...store.noteMeta[noteId], ...meta } },
  }
}

export function noteMetaOf(store: NotificationStore, noteId: string): NoteMeta {
  return store.noteMeta[noteId] ?? {}
}
