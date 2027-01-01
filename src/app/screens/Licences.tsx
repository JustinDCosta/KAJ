import { useEffect, useState } from 'react'
import { Bar, Sheet } from '../parts/Sheet'

/** Created during the build, see vite.config.ts */
export function Licences() {
  const [text, setText] = useState('Loading…')
  useEffect(() => {
    void fetch('/licences.txt')
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .catch(() => 'The list could not be loaded. Check the connection and try again.')
      .then(setText)
  }, [])
  return (
    <Sheet tone="air" label="Open source">
      <Bar />
      <div className="head">
        <h1>Open source</h1>
        <p>KAJ stands on the work of other people. These are the parts it brings along, and their licences.</p>
      </div>
      <div className="body">
        <p className="small legal">{text}</p>
      </div>
    </Sheet>
  )
}
