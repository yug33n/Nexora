import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { LocalNotifications } from '@capacitor/local-notifications'
import { extractEvents } from './ai'
import { Auth } from './components/Auth'
import { NotificationsView } from './components/NotificationsView'
import { PeopleView } from './components/PeopleView'
import { ReminderDialog } from './components/ReminderDialog'
import type { ReminderDraft, ReminderInput } from './components/ReminderDialog'
import { deleteNote, openNotesFolder, pickNotesFolder, request, updateNote, usesNotesFolder } from './storage'
import type { Editor, Note, Space, Tab } from './types'
import { tabs } from './types'
import {
  addDays,
  loadNotificationStore,
  nextBirthday,
  noteMetaOf,
  notificationCount,
  saveNotificationStore,
  todayIso,
  uid,
  upcomingBirthdays,
  withNoteMeta,
} from './notifications'
import type { NotificationStore, Person, Reminder, Suggestion } from './notifications'
import { Profile } from './components/Profile'
import { SpaceMap } from './components/SpaceMap'
import { deviceNotificationsAvailable, notificationPermission, requestNotificationPermission, syncDeviceNotifications } from './device-notifications'
import './styles.css'

type HomeEditor =
  | { kind: 'space' }
  | { kind: 'note'; space?: Space }
  | { kind: 'read'; note: Note }

function Icon({ path }: { path: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
}

function Title({ children, description }: { children: ReactNode; description?: string }) {
  return <header className="page-title"><h1>{children}</h1>{description && <p>{description}</p>}</header>
}

function App() {
  const [signedIn, setSignedIn] = useState(false)
  const [notificationOpenCount, setNotificationOpenCount] = useState(0)
  const [email, setEmail] = useState('')
  const [folder, setFolder] = useState<'checking' | 'required' | 'ready'>(usesNotesFolder ? 'checking' : 'ready')
  const [picking, setPicking] = useState(false)
  const [folderError, setFolderError] = useState('')

  useEffect(() => {
    if (!usesNotesFolder) return
    openNotesFolder()
      .then((ready) => setFolder(ready ? 'ready' : 'required'))
      .catch(() => {
        setFolderError('Не удалось открыть хранилище. Восстановите доступ к папке или выберите другую.')
        setFolder('required')
      })
  }, [])

  useEffect(() => {
    if (!deviceNotificationsAvailable) return
    let active = true
    const listener = LocalNotifications.addListener('localNotificationActionPerformed', () => {
      if (active) setNotificationOpenCount((count) => count + 1)
    })
    return () => { active = false; void listener.then((handle) => handle.remove()) }
  }, [])

  const chooseFolder = async () => {
    setPicking(true)
    try {
      if (await pickNotesFolder()) setFolder('ready')
    } catch {
      setFolderError('Не удалось открыть или создать файл заметок. Проверьте доступ к папке или выберите другую.')
    } finally {
      setPicking(false)
    }
  }

  if (folder !== 'ready') return <main className="auth">
    <section className="auth-card" aria-labelledby="storage-title">
      <div className="wordmark"><span className="brand-mark">N</span> Nexora</div>
      <header className="page-title">
        <h1 id="storage-title">Папка для заметок</h1>
        <p>Выберите папку на телефоне. В ней Nexora создаст отдельную папку с заметками для каждого пространства.</p>
      </header>
      {folderError && <p className="error" role="alert">{folderError}</p>}
      {folder === 'checking'
        ? <p className="quiet" role="status">Открываем хранилище…</p>
        : <button className="primary" onClick={chooseFolder} disabled={picking}>Выбрать папку</button>}
    </section>
  </main>

  return signedIn
    ? <Workspace email={email} notificationOpenCount={notificationOpenCount} />
    : <Auth onSuccess={(enteredEmail) => { setEmail(enteredEmail); setSignedIn(true) }} />
}

function Workspace({ email, notificationOpenCount }: { email: string; notificationOpenCount: number }) {
  const viewRef = useRef<HTMLElement>(null)
  const [section, setSection] = useState<Tab>(notificationOpenCount ? 'notifications' : 'home')
  const [spaces, setSpaces] = useState<Space[] | null>(null)
  const [space, setSpace] = useState<Space | null>(null)
  const [notes, setNotes] = useState<Note[] | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [removingNoteId, setRemovingNoteId] = useState('')
  const [actionNoteId, setActionNoteId] = useState('')
  const [recentSpaceId, setRecentSpaceId] = useState('')
  const [recent, setRecent] = useState<Note[] | null>(null)
  const [allNotes, setAllNotes] = useState<Note[] | null>(null)
  const [notifications, setNotifications] = useState<NotificationStore>(() => loadNotificationStore())
  const [devicePermission, setDevicePermission] = useState(false)
  const [deviceBusy, setDeviceBusy] = useState(false)
  const [deviceError, setDeviceError] = useState('')
  const [reminderDraft, setReminderDraft] = useState<ReminderDraft | null>(null)
  const [aiNotice, setAiNotice] = useState('')
  const [analyzingNoteId, setAnalyzingNoteId] = useState('')
  const recentSpace = spaces?.find((item) => item.id === recentSpaceId) ?? spaces?.[0]

  const updateNotifications = (update: (store: NotificationStore) => NotificationStore) => {
    setNotifications((previous) => saveNotificationStore(update(previous)))
  }
  const unread = allNotes ? notificationCount(notifications, allNotes) : 0

  useEffect(() => {
    if (!notificationOpenCount) return
    setSection('notifications')
    viewRef.current?.scrollTo(0, 0)
  }, [notificationOpenCount])

  useEffect(() => {
    void syncDeviceNotifications(notifications).catch(() => setDeviceError('Не удалось обновить уведомления на телефоне.'))
  }, [notifications])

  useEffect(() => {
    if (!deviceNotificationsAvailable) return
    const refreshPermission = () => {
      void notificationPermission().then(setDevicePermission).catch(() => setDevicePermission(false))
      void syncDeviceNotifications(loadNotificationStore()).catch(() => {})
    }
    refreshPermission()
    const onVisible = () => { if (!document.hidden) refreshPermission() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  const toggleDeviceNotifications = async () => {
    setDeviceBusy(true)
    setDeviceError('')
    try {
      if (notifications.settings.deviceEnabled) {
        updateNotifications((store) => ({ ...store, settings: { ...store.settings, deviceEnabled: false } }))
      } else if (await requestNotificationPermission()) {
        setDevicePermission(true)
        updateNotifications((store) => ({ ...store, settings: { ...store.settings, deviceEnabled: true } }))
      } else {
        setDevicePermission(false)
        setDeviceError('Разрешите уведомления для Nexora в настройках телефона.')
      }
    } catch {
      setDeviceError('Не удалось изменить настройки уведомлений.')
    } finally {
      setDeviceBusy(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    request('/spaces', '', { signal: controller.signal })
      .then((items) => { if (!controller.signal.aborted) setSpaces(items as Space[]) })
      .catch(() => { if (!controller.signal.aborted) setError('Не удалось загрузить пространства.') })
    return () => controller.abort()
  }, [refresh])

  useEffect(() => {
    if (!space) return
    const controller = new AbortController()
    const path = `/spaces/${space.id}/${query.trim() ? `search?q=${encodeURIComponent(query.trim())}` : 'notes'}`
    setNotes(null)
    setError('')
    request(path, '', { signal: controller.signal })
      .then((items) => { if (!controller.signal.aborted) setNotes(items as Note[]) })
      .catch(() => { if (!controller.signal.aborted) setError('Не удалось загрузить заметки.') })
    return () => controller.abort()
  }, [space?.id, query, refresh])

  useEffect(() => {
    if (!spaces) return
    if (!spaces.length) {
      setAllNotes([])
      setRecent([])
      return
    }
    const controller = new AbortController()
    Promise.all(
      spaces.map((item) =>
        request(`/spaces/${item.id}/notes`, '', { signal: controller.signal })
          .then((items) => (items as Note[]).map((note) => ({ ...note, spaceId: note.spaceId || item.id })))
      )
    )
      .then((groups) => {
        if (controller.signal.aborted) return
        const notes = groups.flat()
        setAllNotes(notes)
        setRecent([...notes].slice(-5).reverse())
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAllNotes([])
          setRecent([])
        }
      })
    return () => controller.abort()
  }, [spaces, refresh])

  useEffect(() => {
    if (!actionNoteId) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Element && !target.closest(`[data-note-actions="${actionNoteId}"]`)) {
        setActionNoteId('')
      }
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActionNoteId('')
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [actionNoteId])

  const openSpace = (selected: Space) => {
    setSpace(selected)
    setSection('notes')
    setQuery('')
    viewRef.current?.scrollTo(0, 0)
  }

  const flashAiNotice = (message: string) => {
    setAiNotice(message)
    window.setTimeout(() => setAiNotice((current) => current === message ? '' : current), 4500)
  }

  const analyzeSavedNote = async (note: Note) => {
    setAnalyzingNoteId(note.id)
    setAiNotice('ИИ ищет в заметке событие с датой…')
    try {
      const result = await extractEvents(note.title, note.body)
      if (!result.events.length) {
        flashAiNotice('ИИ не нашёл в заметке событий с датой.')
        return
      }
      const suggested = result.events
        .filter((event) => {
          const key = `${note.id}|${event.date}|${event.title.toLowerCase()}`
          const existsSuggestion = notifications.suggestions.some((item) =>
            item.status === 'pending'
            && `${item.noteId}|${item.event.date}|${item.event.title.toLowerCase()}` === key)
          const existsReminder = notifications.reminders.some((item) =>
            item.status === 'pending'
            && item.noteId === note.id
            && item.dueDate === event.date
            && item.title.toLowerCase() === event.title.toLowerCase())
          return !existsSuggestion && !existsReminder
        })
        .map((event): Suggestion => ({
          id: uid('sug-'),
          noteId: note.id,
          spaceId: note.spaceId,
          noteTitle: note.title,
          event,
          source: result.source,
          createdAt: Date.now(),
          status: 'pending',
        }))
      if (!suggested.length) {
        flashAiNotice('Такое напоминание уже есть.')
        return
      }
      updateNotifications((store) => ({
        ...store,
        suggestions: [...store.suggestions, ...suggested],
      }))
      setAiNotice('')
      setReminderDraft({
        event: suggested[0].event,
        source: 'ai',
        noteId: note.id,
        spaceId: note.spaceId,
        suggestionId: suggested[0].id,
        noteTitle: note.title,
        modelSource: result.source,
      })
      if (suggested.length > 1) {
        flashAiNotice(`ИИ нашёл ${suggested.length} события. Остальные ждут в «Уведомлениях».`)
      }
    } catch {
      flashAiNotice('Не удалось разобрать заметку. Попробуйте ещё раз.')
    } finally {
      setAnalyzingNoteId('')
    }
  }

  const save = async (data: FormData) => {
    let savedNote: Note | undefined
    if (editor?.kind === 'space') {
      const name = String(data.get('title')).trim()
      if (!name) throw new Error('Введите название пространства.')
      const items = await request('/spaces', '', { data: { name } })
      const created = items[items.length - 1] as Space
      setSpaces(items as Space[])
      openSpace(created)
    }
    if (editor?.kind === 'note') {
      const targetSpaceId = editor.space?.id ?? String(data.get('spaceId') ?? '').trim()
      const title = String(data.get('title')).trim()
      const body = String(data.get('body')).trim()
      if (!targetSpaceId) throw new Error('Выберите пространство.')
      if (!title || !body) throw new Error('Введите заголовок и текст заметки.')
      const items = await request(`/spaces/${targetSpaceId}/notes`, '', { data: { title, body } })
      savedNote = items[items.length - 1] as Note | undefined
      if (savedNote) {
        const draft = data.get('draft') === 'on'
        updateNotifications((store) => withNoteMeta(store, savedNote!.id, { draft, updatedAt: Date.now() }))
      }
      setQuery('')
      setRefresh((value) => value + 1)
    }
    if (editor?.kind === 'edit') {
      const title = String(data.get('title')).trim()
      const body = String(data.get('body')).trim()
      if (!title || !body) throw new Error('Введите заголовок и текст заметки.')
      savedNote = await updateNote({ ...editor.note, title, body })
      updateNotifications((store) => withNoteMeta(store, savedNote!.id, {
        draft: data.get('draft') === 'on',
        updatedAt: Date.now(),
      }))
      setRefresh((value) => value + 1)
    }
    setEditor(null)
    if (savedNote) void analyzeSavedNote(savedNote)
  }

  const remove = async (note: Note) => {
    await deleteNote(note.spaceId, note.id)
    updateNotifications((store) => {
      const noteMeta = { ...store.noteMeta }
      const dismissedDrafts = { ...store.dismissedDrafts }
      delete noteMeta[note.id]
      delete dismissedDrafts[note.id]
      return {
        ...store,
        noteMeta,
        dismissedDrafts,
        suggestions: store.suggestions.filter((suggestion) => suggestion.noteId !== note.id),
      }
    })
    setEditor(null)
    setRemovingNoteId(note.id)
    window.setTimeout(() => {
      setRemovingNoteId('')
      setRefresh((value) => value + 1)
    }, 180)
  }

  const saveReminder = (input: ReminderInput) => {
    const suggestionId = reminderDraft?.suggestionId
    const existing = notifications.reminders.find((item) => item.id === reminderDraft?.reminderId)
    const reminder: Reminder = {
      ...input,
      id: existing?.id ?? uid('rem-'),
      status: 'pending',
      createdAt: existing?.createdAt ?? Date.now(),
    }
    updateNotifications((store) => ({
      ...store,
      reminders: existing ? store.reminders.map((item) => item.id === existing.id ? reminder : item) : [...store.reminders, reminder],
      suggestions: suggestionId
        ? store.suggestions.map((suggestion) =>
          suggestion.id === suggestionId ? { ...suggestion, status: 'accepted' } : suggestion)
        : store.suggestions,
    }))
    setReminderDraft(null)
    flashAiNotice(existing ? 'Напоминание изменено.' : 'Напоминание создано.')
  }

  const editReminder = (reminder: Reminder) => {
    setReminderDraft({
      reminderId: reminder.id,
      event: { title: reminder.title, kind: reminder.kind, date: reminder.dueDate, time: reminder.dueTime, quote: reminder.quote },
      source: reminder.source,
      noteId: reminder.noteId,
      spaceId: reminder.spaceId,
      personId: reminder.personId,
    })
  }

  const acceptSuggestion = (suggestion: Suggestion) => {
    setReminderDraft({
      event: suggestion.event,
      source: 'ai',
      noteId: suggestion.noteId,
      spaceId: suggestion.spaceId,
      suggestionId: suggestion.id,
      noteTitle: suggestion.noteTitle,
      modelSource: suggestion.source,
    })
  }

  const dismissSuggestion = (suggestionId: string) => {
    updateNotifications((store) => ({
      ...store,
      suggestions: store.suggestions.map((suggestion) =>
        suggestion.id === suggestionId ? { ...suggestion, status: 'dismissed' } : suggestion),
    }))
  }

  const openNoteFromNotification = (note: Note) => {
    const targetSpace = spaces?.find((item) => item.id === note.spaceId)
    if (targetSpace) {
      setSpace(targetSpace)
      setSection('notes')
      setQuery('')
    }
    setEditor({ kind: noteMetaOf(notifications, note.id).draft ? 'edit' : 'read', note })
    viewRef.current?.scrollTo(0, 0)
  }

  const savePerson = (person: Person) => {
    updateNotifications((store) => {
      if (!person.id) {
        return { ...store, people: [...store.people, { ...person, id: uid('person-') }] }
      }
      return {
        ...store,
        people: store.people.map((item) => item.id === person.id ? { ...item, ...person } : item),
      }
    })
  }

  const deletePerson = (personId: string) => {
    updateNotifications((store) => {
      const dismissedBirthdays = { ...store.dismissedBirthdays }
      delete dismissedBirthdays[personId]
      return {
        ...store,
        people: store.people.filter((person) => person.id !== personId),
        dismissedBirthdays,
        reminders: store.reminders.filter((reminder) =>
          reminder.personId !== personId || reminder.status !== 'pending'),
      }
    })
  }

  const createBirthdayReminder = (person: Person) => {
    const next = person.birthday ? nextBirthday(person.birthday, todayIso()) : null
    if (!next) {
      flashAiNotice('У этого человека не указана дата рождения.')
      return
    }
    setReminderDraft({
      event: {
        title: `День рождения: ${person.name}`,
        kind: 'birthday',
        date: next.date,
        quote: person.note,
      },
      source: 'birthday',
      personId: person.id,
    })
  }

  const renderNote = (note: Note) => {
    const actionsOpen = actionNoteId === note.id
    return <div className={`row note${removingNoteId === note.id ? ' removing' : ''}`} key={note.id} data-note-actions={note.id}>
      <button type="button" className="note-open" onClick={() => { setActionNoteId(''); setEditor({ kind: 'read', note }) }}>
        <strong>{note.title}</strong>
        {spaces?.find((item) => item.id === note.spaceId)?.name && <span className="note-badge">{spaces.find((item) => item.id === note.spaceId)?.name}</span>}
        <span>{note.body}</span>
      </button>
      <div className="note-actions-popover">
        <button
          type="button"
          className="note-actions-trigger"
          aria-label={`Действия с заметкой «${note.title}»`}
          aria-haspopup="menu"
          aria-expanded={actionsOpen}
          onClick={() => setActionNoteId(actionsOpen ? '' : note.id)}
        >
          <span aria-hidden="true">⋮</span>
        </button>
        {actionsOpen && <div className="note-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => { setActionNoteId(''); setEditor({ kind: 'edit', note }) }}>Редактировать</button>
          <button type="button" role="menuitem" className="delete-action" onClick={() => { setActionNoteId(''); setEditor({ kind: 'delete', note }) }}>Удалить</button>
        </div>}
      </div>
    </div>
  }

  const retry = <div className="empty"><p role="alert">{error}</p><button className="secondary" onClick={() => setRefresh((value) => value + 1)}>Повторить</button></div>

  return <main className="app-shell">
    <header className="topbar"><div className="wordmark"><span className="brand-mark">N</span> Nexora</div></header>
    <section className="view" ref={viewRef}>
      {section === 'home' && <>
        <Title description="Личное место для записей.">Главная</Title>
        <section className="recent">
          <div className="section-head">
            <h2>Недавние{recentSpace ? ` · ${recentSpace.name}` : ' заметки'}</h2>
            <button className="text-button" onClick={() => { setSection('notes'); setSpace(null) }}>Все заметки</button>
          </div>
          {recent === null ? <p className="quiet" role="status">Загрузка заметок…</p> : recent.length
            ? <div className="rows">{recent.map((note) => renderNote(note))}</div>
            : <div className="empty recent-empty"><p>Пока нет заметок. Нажмите «+» в правом нижнем углу, чтобы создать первую.</p></div>}
        </section>
      </>}

      {section === 'notes' && !space && <>
        <Title description="Заметки сгруппированы по пространствам.">Пространства</Title>
        {error ? retry : spaces === null ? <p className="quiet" role="status">Загрузка пространств…</p> : spaces.length
          ? <div className="rows">{spaces.map((item) => <button className="row" key={item.id} onClick={() => openSpace(item)}><span className="tile"><Icon path={tabs[1].path} /></span><strong>{item.name}</strong><span aria-hidden="true">›</span></button>)}</div>
          : <div className="empty"><h2>Здесь пока пусто</h2><p>Создайте пространство для учёбы, проекта или личных записей.</p></div>}
        {spaces !== null && <button className="primary wide" onClick={() => setEditor({ kind: 'space' })}>＋ Новое пространство</button>}
      </>}

      {section === 'notes' && space && <>
        <button className="text-button back" onClick={() => { setSpace(null); setQuery('') }}>‹ Пространства</button>
        <Title>{space.name}</Title>
        <div className="tools">
          <input aria-label="Поиск по заметкам" type="search" value={query} placeholder="Поиск по заметкам" onChange={(event) => setQuery(event.target.value)} />
          <button className="primary" onClick={() => setEditor({ kind: 'note', space })}>＋ Заметка</button>
        </div>
        {error ? retry : notes === null ? <p className="quiet" role="status">Загрузка заметок…</p> : notes.length
          ? <div className="rows">{notes.map(renderNote)}</div>
          : <div className="empty"><h2>{query.trim() ? 'Ничего не найдено' : 'Пока нет заметок'}</h2><p>{query.trim() ? 'Попробуйте другой запрос.' : 'Добавьте первую запись в это пространство.'}</p></div>}
      </>}

      {section === 'notifications' && <>
        <button type="button" className="text-button back" onClick={() => { setSection('profile'); viewRef.current?.scrollTo(0, 0) }}>‹ Профиль</button>
        <NotificationsView
        store={notifications}
        notes={allNotes ?? []}
        now={Date.now()}
        onAcceptSuggestion={acceptSuggestion}
        onDismissSuggestion={dismissSuggestion}
        onOpenNote={openNoteFromNotification}
        onOpenPerson={() => setSection('people')}
        onDismissDraft={(noteId, updatedAt) => updateNotifications((store) => ({
          ...store,
          dismissedDrafts: { ...store.dismissedDrafts, [noteId]: updatedAt },
        }))}
        onToggleReminder={(reminderId) => updateNotifications((store) => ({
          ...store,
          reminders: store.reminders.map((reminder) =>
            reminder.id === reminderId ? { ...reminder, status: 'done' } : reminder),
        }))}
        onEditReminder={editReminder}
        onSnoozeReminder={(reminderId) => updateNotifications((store) => ({
          ...store,
          reminders: store.reminders.map((reminder) => {
            if (reminder.id !== reminderId) return reminder
            const base = reminder.dueDate < todayIso() ? todayIso() : reminder.dueDate
            return { ...reminder, dueDate: addDays(base, 1) }
          }),
        }))}
        onDeleteReminder={(reminderId) => updateNotifications((store) => ({
          ...store,
          reminders: store.reminders.filter((reminder) => reminder.id !== reminderId),
        }))}
        onDismissBirthday={(personId, date) => updateNotifications((store) => ({
          ...store,
          dismissedBirthdays: { ...store.dismissedBirthdays, [personId]: date },
        }))}
        onCreateBirthdayReminder={createBirthdayReminder}
        onStaleDaysChange={(days) => updateNotifications((store) => ({
          ...store,
          settings: { ...store.settings, staleDraftDays: days },
        }))}
        deviceAvailable={deviceNotificationsAvailable}
        devicePermission={devicePermission}
        deviceBusy={deviceBusy}
        deviceError={deviceError}
        onToggleDevice={() => { void toggleDeviceNotifications() }}
        />
      </>}

      {section === 'people' && <PeopleView
        people={notifications.people}
        birthdays={upcomingBirthdays(notifications)}
        onSave={savePerson}
        onDelete={deletePerson}
        onRemind={createBirthdayReminder}
      />}

      {section === 'map' && <>
        <Title description="Нажмите на узел, чтобы открыть заметки.">Карта пространств</Title>
        {error ? retry : spaces === null ? <p className="quiet" role="status">Загрузка пространств…</p>
          : spaces.length ? <SpaceMap spaces={spaces} openSpace={openSpace} />
          : <div className="empty"><h2>Пока нет пространств</h2><p>Создайте первое пространство, чтобы увидеть его на графе.</p><button className="primary wide" onClick={() => setEditor({ kind: 'space' })}>＋ Новое пространство</button></div>}
      </>}

      {section === 'profile' && <Profile onImport={() => setRefresh((value) => value + 1)} email={email} showSpaces={() => { setSection('notes'); setSpace(null); }} onOpenNotifications={() => { setSection('notifications'); viewRef.current?.scrollTo(0, 0) }} unread={unread} />}
    </section>

    {section === 'home' && (
      <div className="fab-wrap">
        <button
          type="button"
          className="fab"
          aria-label="Создать заметку"
          onClick={() => setEditor({ kind: 'note' })}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>
    )}

    <nav className="bottom-nav" aria-label="Разделы приложения">
      {tabs.map((item) => <button key={item.id} aria-current={(section === item.id || (section === 'notifications' && item.id === 'profile')) ? 'page' : undefined} onClick={() => { setSection(item.id); if (item.id === 'notes') { setSpace(null); setQuery('') } viewRef.current?.scrollTo(0, 0) }}>
        <span><Icon path={item.path} /></span>{item.label}
      </button>)}
    </nav>
    {aiNotice && <p className={`ai-toast${analyzingNoteId ? ' analyzing' : ''}`} role="status">
      {analyzingNoteId && <span className="ai-spinner" aria-hidden="true" />}
      {aiNotice}
    </p>}
{editor && (
  <EditorDialog
    editor={editor}
    spaces={spaces ?? []}
    draftDefault={editor.kind === 'edit' ? !!notifications.noteMeta[editor.note.id]?.draft : false}
    close={() => setEditor(null)}
    save={save}
    remove={remove}
    createSpace={() => setEditor({ kind: 'space' })}
  />
)}
{reminderDraft && <ReminderDialog
  draft={reminderDraft}
  close={() => setReminderDraft(null)}
  save={saveReminder}
/>}
</main>
}

function EditorDialog({
  editor,
  spaces = [],
  draftDefault = false,
  close,
  save,
  remove,
  createSpace,
}: {
  editor: Editor
  spaces?: Space[]
  draftDefault?: boolean
  close: () => void
  save: (data: FormData) => Promise<void>
  remove: (note: Note) => Promise<void>
  createSpace?: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { ref.current?.showModal() }, [])
  useEffect(() => {
    setBusy(false)
    setError('')
  }, [editor.kind])
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try { await save(new FormData(event.currentTarget)) }
    catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось сохранить.')
      setBusy(false)
    }
  }
  const confirmRemove = async () => {
    if (editor.kind !== 'delete') return
    setBusy(true)
    setError('')
    try { await remove(editor.note) }
    catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось удалить заметку.')
      setBusy(false)
    }
  }
  const needsSpaceSelect = editor.kind === 'note' && !editor.space

  const title = editor.kind === 'read' ? editor.note.title
    : editor.kind === 'space' ? 'Новое пространство'
      : editor.kind === 'note' ? 'Новая заметка'
        : editor.kind === 'edit' ? 'Редактировать заметку'
          : 'Удалить заметку'

  const contentKey = `${editor.kind}-${'note' in editor ? editor.note.id : ''}`

  return (
    <dialog
      ref={ref}
      aria-labelledby="editor-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="dialog-content" key={contentKey}>
        <h2 id="editor-title">{title}</h2>

        {editor.kind === 'read' && (
          <>
            <p className="note-body">{editor.note.body}</p>
            <div className="dialog-actions">
              <button type="button" className="primary" onClick={close}>
                Закрыть
              </button>
            </div>
          </>
        )}

        {editor.kind === 'delete' && (
          <>
            <p className="confirm-copy">
              Вы уверены, что хотите удалить заметку «{editor.note.title}»? Отменить это действие будет невозможно.
            </p>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="dialog-actions">
              <button type="button" className="secondary" onClick={close} disabled={busy}>
                Отмена
              </button>
              <button type="button" className="danger" onClick={confirmRemove} disabled={busy}>
                {busy ? 'Удаляем…' : 'Удалить'}
              </button>
            </div>
          </>
        )}

        {needsSpaceSelect && spaces.length === 0 && (
          <>
            <p className="quiet">
              Сначала создайте хотя бы одно пространство, чтобы сохранять в него заметки.
            </p>
            <div className="dialog-actions">
              <button type="button" className="secondary" onClick={close}>
                Отмена
              </button>
              {createSpace && (
                <button type="button" className="primary" onClick={createSpace}>
                  Создать пространство
                </button>
              )}
            </div>
          </>
        )}

        {(editor.kind === 'space' || editor.kind === 'note' || editor.kind === 'edit') &&
          !(needsSpaceSelect && spaces.length === 0) && (
            <form onSubmit={submit}>
              {editor.kind === 'note' && editor.space && (
                <p className="quiet">{editor.space.name}</p>
              )}

              {needsSpaceSelect && (
                <label>
                  Пространство
                  <select name="spaceId" defaultValue={spaces[0]?.id} required>
                    {spaces.map((item) => (
                      <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                  </select>
                </label>
              )}

              <label>
                {editor.kind === 'space' ? 'Название' : 'Заголовок'}
                <input
                  name="title"
                  required
                  maxLength={editor.kind === 'space' ? 80 : 160}
                  defaultValue={editor.kind === 'edit' ? editor.note.title : ''}
                />
              </label>

              {(editor.kind === 'note' || editor.kind === 'edit') && (
                <label>
                  Текст
                  <textarea
                    name="body"
                    rows={5}
                    required
                    defaultValue={editor.kind === 'edit' ? editor.note.body : ''}
                  />
                </label>
              )}

              {(editor.kind === 'note' || editor.kind === 'edit') && (
                <label className="checkbox-row">
                  <input name="draft" type="checkbox" defaultChecked={draftDefault} />
                  <span>Черновик — напомнить, если текст долго не менялся</span>
                </label>
              )}

              {error && <p className="error" role="alert">{error}</p>}

              <div className="dialog-actions">
                <button type="button" className="secondary" onClick={close} disabled={busy}>
                  Отмена
                </button>
                <button className="primary" disabled={busy}>
                  {busy ? 'Сохраняем…' : 'Сохранить'}
                </button>
              </div>
            </form>
          )}
      </div>
    </dialog>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
