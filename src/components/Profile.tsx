import { useEffect, useRef, useState } from 'react'
import { clearAiModel, getAiStatus, pickAiModel } from '../ai'
import type { AiStatus } from '../ai'
import { exportNotesZip, importNotesZip, moveNotesFolder, usesNotesFolder } from '../storage'
import { Title } from './ui'

function formatBytes(bytes?: number): string {
  if (!bytes) return ''
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} ГБ`
  return `${Math.round(bytes / 1024 ** 2)} МБ`
}

export function Profile({ email, showSpaces, onImport, onOpenNotifications, unread = 0 }: { email: string; showSpaces: () => void; onImport: () => void; onOpenNotifications?: () => void; unread?: number }) {
  const [storageOpen, setStorageOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [importing, setImporting] = useState(false)
  const importInput = useRef<HTMLInputElement>(null)
  const [archiveStatus, setArchiveStatus] = useState('')
  const [archiveError, setArchiveError] = useState('')
  const [aiStatus, setAiStatus] = useState<AiStatus>({ available: false, state: 'web' })
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState('')

  useEffect(() => {
    getAiStatus().then(setAiStatus).catch(() => {})
  }, [])

  const chooseModel = async () => {
    setAiBusy(true)
    setAiError('')
    try {
      setAiStatus(await pickAiModel())
    } catch {
      setAiError('Не удалось выбрать модель. Убедитесь, что файл .litertlm доступен.')
    } finally {
      setAiBusy(false)
    }
  }

  const removeModel = async () => {
    setAiBusy(true)
    setAiError('')
    try {
      setAiStatus(await clearAiModel())
    } catch {
      setAiError('Не удалось удалить модель.')
    } finally {
      setAiBusy(false)
    }
  }

  const profileName = email ? email.split('@')[0] : 'Профиль Nexora'
  const avatarLetter = (profileName[0] || email[0] || 'N').toUpperCase()

  const exportNotes = async () => {
    setExporting(true)
    setArchiveStatus('')
    setArchiveError('')
    try {
      const result = await exportNotesZip()
      if (result === 'saved') setArchiveStatus('ZIP-архив сохранён.')
      if (result === 'download') setArchiveStatus('Скачивание ZIP-архива запущено.')
    } catch {
      setArchiveError('Не удалось экспортировать заметки. Повторите попытку.')
    } finally {
      setExporting(false)
    }
  }

  const importNotes = async (file: File) => {
    setImporting(true)
    setArchiveStatus('')
    setArchiveError('')
    try {
      const { spaces, notes } = await importNotesZip(file)
      setArchiveStatus(spaces || notes
        ? `Добавлено пространств: ${spaces}. Добавлено заметок: ${notes}.`
        : 'В архиве нет новых заметок или пространств.')
    } catch (error) {
      setArchiveError(error instanceof Error ? error.message : 'Не удалось импортировать заметки.')
    } finally {
      onImport()
      setImporting(false)
    }
  }

  if (storageOpen) return <StorageSettings back={() => setStorageOpen(false)} />

  return <>
    <Title>Профиль</Title>
    <section className="profile-card" aria-label="Профиль">
      <span className="profile-avatar" aria-hidden="true">{avatarLetter}</span>
      <h2>{profileName}</h2>
      <p className="quiet">Личный профиль</p>
    </section>

    <h2 className="profile-heading">Аккаунт</h2>
    <div className="rows">
      <dl className="profile-details">
        <div className="row"><dt>Почта</dt><dd>{email || 'Не указана'}</dd></div>
        <div className="row"><dt>Параметры входа</dt><dd>{email ? 'Почта и пароль' : 'Без входа в аккаунт'}</dd></div>
      </dl>
    </div>

    <h2 className="profile-heading">Настройки и данные</h2>
    <div className="rows">
      {onOpenNotifications && <button type="button" className="row profile-storage" onClick={onOpenNotifications}>
        <span>Уведомления</span>
        <span>{unread > 0 ? `Новых: ${unread} ` : ''}<span aria-hidden="true">›</span></span>
      </button>}
      <button type="button" className="row profile-storage" onClick={() => setStorageOpen(true)}>
        <span>Хранилище</span>
        <span>{usesNotesFolder ? 'Папка на телефоне' : 'В браузере'} <span aria-hidden="true">›</span></span>
      </button>
      <dl className="profile-details">
        <div className="row"><dt>Поиск</dt><dd>По словам</dd></div>
        <div className="row"><dt>Модель ИИ</dt><dd>{aiStatus.state === 'ready' ? 'LiteRT-LM на устройстве' : 'Встроенный разбор дат'}</dd></div>
        <div className="row"><dt>Оформление</dt><dd>Тёмная тема</dd></div>
      </dl>
    </div>

    <h2 className="profile-heading">Искусственный интеллект</h2>
    <section className="storage-settings" aria-labelledby="on-device-ai-title">
      <h2 id="on-device-ai-title">LiteRT-LM на устройстве</h2>
      <p className="quiet">
        Модель работает локально и не отправляет заметки в сеть. Скачайте файл <code>.litertlm</code> из
        сообщества litert-community на Hugging Face и выберите его здесь.
      </p>
      <p role="status" className="ai-model-status">
        {aiStatus.state === 'ready'
          ? <>Модель: <strong>{aiStatus.modelName ?? 'выбрана'}</strong>{aiStatus.modelSize ? ` · ${formatBytes(aiStatus.modelSize)}` : ''}</>
          : aiStatus.state === 'web'
            ? 'Выбор модели доступен в Android-приложении.'
            : aiStatus.state === 'error'
              ? aiStatus.message ?? 'Модель недоступна.'
              : 'Модель не выбрана. Пока работает встроенный разбор дат.'}
      </p>
      <div className="ai-actions">
        <button type="button" className="secondary" onClick={chooseModel} disabled={aiBusy || aiStatus.state === 'web'}>
          {aiBusy ? 'Выбираем…' : aiStatus.state === 'ready' ? 'Заменить модель' : 'Выбрать модель'}
        </button>
        {aiStatus.state === 'ready' && <button type="button" className="text-button" onClick={removeModel} disabled={aiBusy}>Удалить</button>}
      </div>
      {aiError && <p className="error" role="alert">{aiError}</p>}
    </section>

    <h2 className="profile-heading">Резервная копия</h2>
    <div className="rows">
      <button type="button" className="row profile-storage" onClick={exportNotes} disabled={exporting || importing}>
        <span>{exporting ? 'Экспортируем заметки…' : 'Экспортировать заметки'}</span>
        <span>Скачать ZIP <span aria-hidden="true">›</span></span>
      </button>
      <button type="button" className="row profile-storage" onClick={() => importInput.current?.click()} disabled={exporting || importing}>
        <span>{importing ? 'Импортируем заметки…' : 'Импортировать заметки'}</span>
        <span>Выбрать файл <span aria-hidden="true">›</span></span>
      </button>
      <input ref={importInput} type="file" accept=".zip,application/zip" hidden onChange={(event) => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) void importNotes(file)
      }} />
    </div>
    {archiveStatus && <p role="status">{archiveStatus}</p>}
    {archiveError && <p className="error" role="alert">{archiveError}</p>}
    <button className="secondary wide" onClick={showSpaces}>Мои пространства</button>
  </>
}

function StorageSettings({ back }: { back: () => void }) {
  const [moving, setMoving] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  const changeFolder = async () => {
    setMoving(true)
    setStatus('')
    setError('')
    try {
      if (await moveNotesFolder()) setStatus('Папка изменена. Заметки и пространства перенесены.')
    } catch (cause) {
      const code = (cause as { code?: string } | undefined)?.code
      setError(code === 'FOLDER_CONFLICT'
        ? 'В этой папке уже есть другие данные Nexora. Выберите другую папку.'
        : 'Не удалось перенести данные. Проверьте доступ к папкам и повторите попытку.')
    } finally {
      setMoving(false)
    }
  }

  return <>
    <button type="button" className="text-button back" onClick={back} autoFocus>‹ Профиль</button>
    <Title>Хранилище</Title>
    <section className="storage-settings" aria-labelledby="local-storage-title">
      <h2 id="local-storage-title">Локальное хранилище</h2>
      {usesNotesFolder ? <>
        <p className="quiet">При смене папки Nexora перенесёт заметки и пространства. В прежней папке останется копия.</p>
        <button type="button" className="secondary" onClick={changeFolder} disabled={moving}>
          {moving ? 'Меняем папку…' : 'Сменить папку хранения'}
        </button>
      </> : <p className="quiet">Заметки и пространства хранятся в браузере.</p>}
      {status && <p role="status">{status}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
    <section className="storage-settings" aria-labelledby="cloud-storage-title">
      <h2 id="cloud-storage-title">Облачное хранилище</h2>
      <p id="cloud-storage-status" className="quiet">Подключение через аккаунт Nexora будет доступно позже.</p>
      <button type="button" className="secondary" aria-describedby="cloud-storage-status" disabled>Подключить облачное хранилище</button>
    </section>
  </>
}
