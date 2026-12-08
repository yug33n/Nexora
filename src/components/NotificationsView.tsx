import type { Note } from '../types'
import type {
  NotificationStore,
  Person,
  Reminder,
  Suggestion,
  UpcomingBirthday,
} from '../notifications'
import {
  KIND_LABELS,
  activeReminders,
  daysBetween,
  dueTimestamp,
  formatBirthday,
  humanDue,
  pendingSuggestions,
  staleDrafts,
  todayIso,
  upcomingBirthdays,
} from '../notifications'
import { Title } from './ui'

export function NotificationsView({
  store,
  notes,
  onAcceptSuggestion,
  onDismissSuggestion,
  onOpenNote,
  onOpenPerson,
  onDismissDraft,
  onToggleReminder,
  onEditReminder,
  onSnoozeReminder,
  onDeleteReminder,
  onDismissBirthday,
  onCreateBirthdayReminder,
  onStaleDaysChange,
  deviceAvailable,
  devicePermission,
  deviceBusy,
  deviceError,
  onToggleDevice,
  now = Date.now(),
}: {
  store: NotificationStore
  notes: Note[]
  now?: number
  onAcceptSuggestion: (suggestion: Suggestion) => void
  onDismissSuggestion: (suggestionId: string) => void
  onOpenNote: (note: Note) => void
  onOpenPerson: (personId: string) => void
  onDismissDraft: (noteId: string, updatedAt: number) => void
  onToggleReminder: (reminderId: string) => void
  onEditReminder: (reminder: Reminder) => void
  onSnoozeReminder: (reminderId: string) => void
  onDeleteReminder: (reminderId: string) => void
  onDismissBirthday: (personId: string, date: string) => void
  onCreateBirthdayReminder: (person: Person) => void
  onStaleDaysChange: (days: number) => void
  deviceAvailable: boolean
  devicePermission: boolean
  deviceBusy: boolean
  deviceError: string
  onToggleDevice: () => void
}) {
  const suggestions = pendingSuggestions(store)
  const reminders = activeReminders(store)
  const drafts = staleDrafts(notes, store, now)
  const birthdays = upcomingBirthdays(store, new Date(now))
  const total = suggestions.length + reminders.length + drafts.length + birthdays.length
  const findNote = (noteId?: string) => noteId ? notes.find((note) => note.id === noteId) : undefined

  return <>
    <Title description="ИИ-предложения, напоминания и важные даты в одном месте.">Уведомления</Title>

    <section className="notice-settings" aria-labelledby="device-notifications-title">
      <h2 id="device-notifications-title">Уведомления на устройстве</h2>
      <p className="quiet">{!deviceAvailable
        ? 'Системные уведомления доступны в приложении на телефоне.'
        : store.settings.deviceEnabled && devicePermission
          ? 'Включены. Напоминания появятся в уведомлениях телефона в назначенное время.'
          : store.settings.deviceEnabled
            ? 'Уведомления заблокированы в настройках телефона. Разрешите их для Nexora.'
            : 'Выключены. Напоминания видны только в приложении.'}</p>
      {deviceAvailable && <button type="button" className="secondary" disabled={deviceBusy} onClick={onToggleDevice}>
        {deviceBusy ? 'Проверяем…' : store.settings.deviceEnabled ? 'Выключить уведомления' : 'Включить уведомления'}
      </button>}
      {deviceError && <p className="error" role="alert">{deviceError}</p>}
    </section>

    {total === 0 && <div className="empty notifications-empty">
      <h2>Пока тихо</h2>
      <p>Сохраните заметку с датой — ИИ предложит создать напоминание. Здесь же появятся забытые черновики и дни рождения из раздела «Люди».</p>
    </div>}

    {suggestions.length > 0 && <section className="notice-group" aria-labelledby="suggestions-title">
      <div className="section-head">
        <h2 id="suggestions-title">Предложения ИИ</h2>
        <span className="group-count">{suggestions.length}</span>
      </div>
      <div className="notice-list">
        {suggestions.map((suggestion) => <SuggestionCard
          key={suggestion.id}
          suggestion={suggestion}
          note={findNote(suggestion.noteId)}
          onAccept={() => onAcceptSuggestion(suggestion)}
          onDismiss={() => onDismissSuggestion(suggestion.id)}
          onOpenNote={onOpenNote}
        />)}
      </div>
    </section>}

    {reminders.length > 0 && <section className="notice-group" aria-labelledby="reminders-title">
      <div className="section-head">
        <h2 id="reminders-title">Напоминания</h2>
        <span className="group-count">{reminders.length}</span>
      </div>
      <div className="notice-list">
        {reminders.map((reminder) => <ReminderCard
          key={reminder.id}
          reminder={reminder}
          note={findNote(reminder.noteId)}
          now={now}
          onToggle={() => onToggleReminder(reminder.id)}
          onEdit={() => onEditReminder(reminder)}
          onSnooze={() => onSnoozeReminder(reminder.id)}
          onDelete={() => onDeleteReminder(reminder.id)}
          onOpenNote={onOpenNote}
        />)}
      </div>
    </section>}

    {drafts.length > 0 && <section className="notice-group" aria-labelledby="drafts-title">
      <div className="section-head">
        <h2 id="drafts-title">Давние черновики</h2>
        <span className="group-count">{drafts.length}</span>
      </div>
      <div className="notice-list">
        {drafts.map(({ note, days, updatedAt }) => <article className="notice notice-draft" key={note.id}>
          <span className="notice-icon" aria-hidden="true">✎</span>
          <div className="notice-main">
            <div className="notice-head">
              <strong>{note.title}</strong>
              <span className="notice-tag">Черновик</span>
            </div>
            <p className="notice-meta">Не менялся {days} {plural(days, 'день', 'дня', 'дней')}</p>
            <p className="notice-preview">{note.body}</p>
            <div className="notice-actions">
              <button type="button" className="primary small" onClick={() => onOpenNote(note)}>Открыть</button>
              <button type="button" className="secondary small" onClick={() => onDismissDraft(note.id, updatedAt)}>Скрыть</button>
            </div>
          </div>
        </article>)}
      </div>
    </section>}

    {birthdays.length > 0 && <section className="notice-group" aria-labelledby="birthdays-title">
      <div className="section-head">
        <h2 id="birthdays-title">Дни рождения</h2>
        <span className="group-count">{birthdays.length}</span>
      </div>
      <div className="notice-list">
        {birthdays.map((birthday) => <BirthdayCard
          key={birthday.person.id}
          birthday={birthday}
          onRemind={() => onCreateBirthdayReminder(birthday.person)}
          onDismiss={() => onDismissBirthday(birthday.person.id, birthday.date)}
          onOpenPerson={() => onOpenPerson(birthday.person.id)}
        />)}
      </div>
    </section>}

    <section className="notice-settings" aria-labelledby="notice-settings-title">
      <h2 id="notice-settings-title">Настройки напоминаний</h2>
      <label>
        Напоминать о черновике, если он не менялся
        <select
          value={store.settings.staleDraftDays}
          onChange={(event) => onStaleDaysChange(Number(event.target.value))}
        >
          {[1, 3, 7, 14, 30].map((days) => <option key={days} value={days}>
            {days} {plural(days, 'день', 'дня', 'дней')}
          </option>)}
        </select>
      </label>
      <p className="quiet">Дни рождения показываются за {store.settings.birthdayWindowDays} дней до даты.</p>
    </section>
  </>
}

function SuggestionCard({ suggestion, note, onAccept, onDismiss, onOpenNote }: {
  suggestion: Suggestion
  note?: Note
  onAccept: () => void
  onDismiss: () => void
  onOpenNote: (note: Note) => void
}) {
  return <article className="notice notice-suggestion">
    <span className="notice-icon" aria-hidden="true">✦</span>
    <div className="notice-main">
      <div className="notice-head">
        <strong>{suggestion.event.title}</strong>
        <span className="notice-tag ai-tag">{suggestion.source === 'litert-lm' ? 'LiteRT-LM' : 'ИИ'}</span>
      </div>
      <p className="notice-meta">
        {KIND_LABELS[suggestion.event.kind]} · {humanDue(suggestion.event.date, suggestion.event.time)}
        {' '}· из заметки «{suggestion.noteTitle}»
      </p>
      {suggestion.event.quote && <blockquote className="note-quote">{suggestion.event.quote}</blockquote>}
      <div className="notice-actions">
        <button type="button" className="primary small" onClick={onAccept}>Создать напоминание</button>
        {note && <button type="button" className="secondary small" onClick={() => onOpenNote(note)}>Заметка</button>}
        <button type="button" className="text-button small" onClick={onDismiss}>Пропустить</button>
      </div>
    </div>
  </article>
}

function ReminderCard({ reminder, note, now, onToggle, onEdit, onSnooze, onDelete, onOpenNote }: {
  reminder: Reminder
  note?: Note
  now: number
  onToggle: () => void
  onEdit: () => void
  onSnooze: () => void
  onDelete: () => void
  onOpenNote: (note: Note) => void
}) {
  const timestamp = dueTimestamp(reminder)
  const overdue = timestamp < now
  const today = daysBetween(todayIso(new Date(now)), reminder.dueDate) === 0
  return <article className={`notice reminder-card kind-${reminder.kind}${overdue ? ' overdue' : ''}`}>
    <button type="button" className="reminder-check" aria-label="Отметить выполненным" onClick={onToggle}>
      <span aria-hidden="true">✓</span>
    </button>
    <div className="notice-main">
      <div className="notice-head">
        <strong>{reminder.title}</strong>
        <span className="notice-tag">{KIND_LABELS[reminder.kind]}</span>
      </div>
      <p className="notice-meta">
        {humanDue(reminder.dueDate, reminder.dueTime)}
        {overdue && <span className="overdue-label"> · просрочено</span>}
        {today && !overdue && <span className="today-label"> · сегодня</span>}
        {reminder.source === 'ai' && ' · создано по заметке'}
        {reminder.source === 'birthday' && ' · день рождения'}
      </p>
      {reminder.quote && <blockquote className="note-quote">{reminder.quote}</blockquote>}
      <div className="notice-actions">
        <button type="button" className="text-button small" onClick={onEdit}>Изменить</button>
        <button type="button" className="text-button small" onClick={onSnooze}>+1 день</button>
        {note && <button type="button" className="text-button small" onClick={() => onOpenNote(note)}>Заметка</button>}
        <button type="button" className="text-button small danger-text" onClick={onDelete}>Удалить</button>
      </div>
    </div>
  </article>
}

function BirthdayCard({ birthday, onRemind, onDismiss, onOpenPerson }: {
  birthday: UpcomingBirthday
  onRemind: () => void
  onDismiss: () => void
  onOpenPerson: () => void
}) {
  const { person, days, age, date } = birthday
  return <article className="notice notice-birthday">
    <span className="notice-icon birthday-icon" aria-hidden="true">🎂</span>
    <div className="notice-main">
      <div className="notice-head">
        <strong>{person.name}</strong>
        <span className="notice-tag">День рождения</span>
      </div>
      <p className="notice-meta">
        {formatBirthday(person.birthday)} · {days === 0 ? 'сегодня' : `через ${days} ${plural(days, 'день', 'дня', 'дней')}`}
        {age ? ` · ${age} ${plural(age, 'год', 'года', 'лет')}` : ''}
      </p>
      <div className="notice-actions">
        <button type="button" className="primary small" onClick={onRemind}>Напомнить</button>
        <button type="button" className="secondary small" onClick={onOpenPerson}>Профиль</button>
        <button type="button" className="text-button small" onClick={onDismiss}>Скрыть</button>
      </div>
    </div>
  </article>
}

export function plural(value: number, one: string, few: string, many: string): string {
  const mod10 = value % 10
  const mod100 = value % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}
