import { isAndroid, kaj } from './native'
import { getState } from './store'

/** Saves a file: a download in browsers, the save dialog on Android */
export async function saveFile(name: string, text: string): Promise<void> {
  if (isAndroid) return kaj.saveFile({ name, text })
  const url = URL.createObjectURL(new Blob([text], { type: name.endsWith('.json') ? 'application/json' : 'text/plain' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Everything stored on this device */
export function exportAll(): Promise<void> {
  const { account, reminders, logs, prefs } = getState()
  const data = { app: 'KAJ', email: account?.email ?? null, exported: new Date().toISOString(), reminders, history: logs, prefs }
  return saveFile(`kaj-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2))
}
