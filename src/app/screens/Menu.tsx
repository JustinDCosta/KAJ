import { useStore } from '../store'
import { swap, type Screen } from '../nav'
import { Sheet } from '../parts/Sheet'

export function Menu() {
  const { account } = useStore()
  const go = (name: string, screen: Screen) => (
    <button type="button" className="item" onClick={() => swap(screen)}>
      <span>{name}</span>
    </button>
  )
  return (
    <Sheet kind="pop" tone="field" label="Menu">
      {go('Search', { name: 'find' })}
      {go('Done', { name: 'done' })}
      {go('Settings', { name: 'settings' })}
      {!account && go('Create an account to sync', { name: 'auth', mode: 'up' })}
    </Sheet>
  )
}
