import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Person, UpcomingBirthday } from '../notifications'
import { formatBirthday } from '../notifications'
import { Title } from './ui'

export function PeopleView({ people, birthdays, onSave, onDelete, onRemind }: {
  people: Person[]
  birthdays: UpcomingBirthday[]
  onSave: (person: Person) => void
  onDelete: (personId: string) => void
  onRemind: (person: Person) => void
}) {
  const [editing, setEditing] = useState<Person | 'new' | null>(null)
  const [confirmId, setConfirmId] = useState('')

  const celebrationFor = (personId: string) => birthdays.find((item) => item.person.id === personId)

  return <>
    <Title description="Важные даты, факты и напоминания о близких.">Люди</Title>
    {people.length
      ? <div className="people-list">
        {people.map((person) => {
          const celebration = celebrationFor(person.id)
          return <article className="person-card" key={person.id}>
            <span className="person-avatar" aria-hidden="true">{(person.name[0] ?? '?').toUpperCase()}</span>
            <div className="person-main">
              <h2>{person.name}</h2>
              <p className="person-birthday">
                {formatBirthday(person.birthday)}
                {celebration && <span className="person-countdown">
                  {celebration.days === 0 ? ' · сегодня' : ` · через ${celebration.days} дн.`}
                </span>}
              </p>
              {person.note && <p className="quiet person-note">{person.note}</p>}
              <div className="person-actions">
                {person.birthday && <button type="button" className="secondary small" onClick={() => onRemind(person)}>Напомнить</button>}
                <button type="button" className="secondary small" onClick={() => setEditing(person)}>Изменить</button>
                <button
                  type="button"
                  className={confirmId === person.id ? 'danger small' : 'text-button small'}
                  onClick={() => {
                    if (confirmId === person.id) {
                      onDelete(person.id)
                      setConfirmId('')
                    } else {
                      setConfirmId(person.id)
                    }
                  }}
                >
                  {confirmId === person.id ? 'Точно удалить' : 'Удалить'}
                </button>
              </div>
            </div>
          </article>
        })}
      </div>
      : <div className="empty">
        <h2>Пока никого нет</h2>
        <p>Добавьте близких, чтобы Nexora напоминала о днях рождения и хранила важные факты.</p>
      </div>}
    <button className="primary wide" onClick={() => setEditing('new')}>＋ Добавить человека</button>
    {editing && <PersonDialog
      person={editing === 'new' ? undefined : editing}
      close={() => setEditing(null)}
      save={(person) => { onSave(person); setEditing(null) }}
    />}
  </>
}

function PersonDialog({ person, close, save }: {
  person?: Person
  close: () => void
  save: (person: Person) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    const birthday = String(data.get('birthday') ?? '').trim()
    const note = String(data.get('note') ?? '').trim()
    if (!name) {
      setError('Введите имя.')
      return
    }
    save({ id: person?.id ?? '', name, birthday: birthday || undefined, note: note || undefined })
  }

  return <dialog ref={ref} aria-labelledby="person-dialog-title" onCancel={(event) => { event.preventDefault(); close() }}>
    <div className="dialog-content">
      <h2 id="person-dialog-title">{person ? 'Изменить человека' : 'Новый человек'}</h2>
      <form onSubmit={submit}>
        <label>
          Имя
          <input name="name" required maxLength={100} defaultValue={person?.name ?? ''} autoFocus />
        </label>
        <label>
          День рождения
          <input name="birthday" type="date" defaultValue={person?.birthday ?? ''} />
        </label>
        <label>
          Заметка
          <textarea name="note" rows={3} maxLength={1000} defaultValue={person?.note ?? ''} placeholder="Что важно помнить об этом человеке" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={close}>Отмена</button>
          <button className="primary">Сохранить</button>
        </div>
      </form>
    </div>
  </dialog>
}
