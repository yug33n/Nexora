import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { AiEvent, Reminder, ReminderKind, ReminderSource } from '../notifications'
import { KIND_LABELS, isValidIsoDate } from '../notifications'

export type ReminderInput = Omit<Reminder, 'id' | 'status' | 'createdAt'>

export type ReminderDraft = {
  event: AiEvent
  source: ReminderSource
  reminderId?: string
  noteId?: string
  spaceId?: string
  personId?: string
  suggestionId?: string
  noteTitle?: string
  modelSource?: 'litert-lm' | 'heuristic'
}

export function ReminderDialog({ draft, close, save }: {
  draft: ReminderDraft
  close: () => void
  save: (input: ReminderInput) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    ref.current?.showModal()
  }, [])

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const title = String(data.get('title') ?? '').trim()
    const dueDate = String(data.get('dueDate') ?? '')
    const dueTime = String(data.get('dueTime') ?? '').trim()
    const kind = String(data.get('kind') ?? 'reminder') as ReminderKind
    if (!title) {
      setError('Введите название напоминания.')
      return
    }
    if (!isValidIsoDate(dueDate)) {
      setError('Укажите корректную дату.')
      return
    }
    if (new Date(`${dueDate}T${dueTime || '23:59'}:00`).getTime() <= Date.now()) {
      setError('Укажите время в будущем. Без времени уведомление придёт в 23:59.')
      return
    }
    save({
      title,
      kind,
      dueDate,
      dueTime: dueTime || undefined,
      source: draft.source,
      noteId: draft.noteId,
      spaceId: draft.spaceId,
      personId: draft.personId,
      quote: draft.event.quote,
    })
  }

  return <dialog
    ref={ref}
    aria-labelledby="reminder-title"
    className="reminder-dialog"
    onCancel={(event) => { event.preventDefault(); close() }}
  >
    <div className="dialog-content">
      <h2 id="reminder-title">{draft.reminderId ? 'Изменить напоминание' : 'Создать напоминание'}</h2>
      {draft.modelSource && (
        <p className="ai-source" role="status">
          <span aria-hidden="true">✦</span>
          {draft.modelSource === 'litert-lm'
            ? 'Найдено на устройстве через LiteRT-LM'
            : 'Найдено встроенным разбором дат'}
        </p>
      )}
      <form onSubmit={submit}>
        <label>
          Название
          <input name="title" required maxLength={160} defaultValue={draft.event.title} autoFocus />
        </label>
        <div className="field-grid">
          <label>
            Тип
            <select name="kind" defaultValue={draft.event.kind}>
              {(Object.keys(KIND_LABELS) as ReminderKind[]).map((kind) => (
                <option key={kind} value={kind}>{KIND_LABELS[kind]}</option>
              ))}
            </select>
          </label>
          <label>
            Дата
            <input name="dueDate" type="date" required defaultValue={draft.event.date} />
          </label>
        </div>
        <label>
          Время <span className="quiet">(необязательно)</span>
          <input name="dueTime" type="time" defaultValue={draft.event.time ?? ''} />
        </label>
        <p className="quiet">Если время не указано, уведомление придёт в 23:59.</p>
        {draft.noteTitle && <p className="quiet">Из заметки «{draft.noteTitle}»</p>}
        {draft.event.quote && <blockquote className="note-quote">{draft.event.quote}</blockquote>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={close}>Не сейчас</button>
          <button className="primary">{draft.reminderId ? 'Сохранить' : 'Создать'}</button>
        </div>
      </form>
    </div>
  </dialog>
}
