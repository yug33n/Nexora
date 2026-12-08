import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { dueTimestamp } from './notifications'
import type { NotificationStore } from './notifications'

export const deviceNotificationsAvailable = Capacitor.isNativePlatform()

let syncQueue = Promise.resolve()

function notificationId(id: string): number {
  let hash = 2166136261
  for (const character of id) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  return (hash >>> 1) || 1
}

export async function notificationPermission(): Promise<boolean> {
  if (!deviceNotificationsAvailable) return false
  return (await LocalNotifications.checkPermissions()).display === 'granted'
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!deviceNotificationsAvailable) return false
  return (await LocalNotifications.requestPermissions()).display === 'granted'
}

export function syncDeviceNotifications(store: NotificationStore): Promise<void> {
  if (!deviceNotificationsAvailable) return Promise.resolve()
  const task = syncQueue.then(async () => {
    const enabled = store.settings.deviceEnabled && await notificationPermission()
    const pending = (await LocalNotifications.getPending()).notifications
      .filter((item) => typeof item.extra?.nexoraReminderId === 'string')
    const desired = new Map<number, { id: string; title: string; at: number }>()
    if (enabled) {
      for (const reminder of store.reminders) {
        const at = dueTimestamp(reminder)
        if (reminder.status !== 'pending' || !Number.isFinite(at) || at <= Date.now()) continue
        let id = notificationId(reminder.id)
        while (desired.has(id)) id = id === 2147483647 ? 1 : id + 1
        desired.set(id, { id: reminder.id, title: reminder.title, at })
      }
    }
    const obsolete = pending.filter((item) => {
      const target = desired.get(item.id)
      return !target || item.extra?.nexoraReminderId !== target.id
        || item.title !== target.title || item.extra?.dueAt !== target.at
    })
    if (obsolete.length) await LocalNotifications.cancel({ notifications: obsolete.map(({ id }) => ({ id })) })
    const existing = new Set(pending.filter((item) => !obsolete.includes(item)).map((item) => item.id))
    const missing = [...desired].filter(([id]) => !existing.has(id))
    if (missing.length) await LocalNotifications.schedule({ notifications: missing.map(([id, reminder]) => ({
      id,
      title: reminder.title,
      body: 'Напоминание Nexora',
      schedule: { at: new Date(reminder.at), allowWhileIdle: true },
      extra: { nexoraReminderId: reminder.id, dueAt: reminder.at },
    })) })
  })
  syncQueue = task.catch(() => {})
  return task
}
