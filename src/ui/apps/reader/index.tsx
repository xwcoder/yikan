import { useRef, useState } from 'react'
import { useReaderModel } from '@/ui/hooks/use-reader-model'
import SidePanel from './SidePanel'
import Article from './MainPanel/Article'
import List from './MainPanel/List'
import KeyboardShortcutsPanel from './keyboard-shortcuts-panel'
import useKeyboard, { ReaderPanel } from './use-keyboard'
import SettingsDialog from '../settings'
import StatsDialog from '../stats'
import UpdateButton from './update-button'

export default function Reader() {
  const model = useReaderModel()
  const [panel, setPanel] = useState<ReaderPanel>(null)
  const fullTextButtonRef = useRef<HTMLButtonElement | null>(null)
  useKeyboard(model, panel, setPanel, fullTextButtonRef)
  const togglePanel = (name: Exclude<ReaderPanel, null>) => (open: boolean) => setPanel(open ? name : null)

  return (
    <>
      <div className="grid min-h-0 flex-1 grid-cols-[190px_minmax(0,1fr)] lg:grid-cols-[240px_minmax(0,1fr)]">
        <aside className="undraggle flex min-h-0 flex-col text-sidebar-foreground">
          <SidePanel key={model.libraryRevision} model={model} />
          <div className="flex shrink-0 items-center gap-1 px-4 pb-4">
            <SettingsDialog />
            <StatsDialog model={model} open={panel === 'stats'} onOpenChange={togglePanel('stats')} />
            <UpdateButton />
          </div>
        </aside>
        <div className="undraggle min-h-0 min-w-0 pr-4 pb-4">
          <div className="flex h-full flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs">
            <List key={model.tabVisit} model={model} />
            {model.opened && <Article model={model} fullTextButtonRef={fullTextButtonRef} />}
          </div>
        </div>
      </div>
      <KeyboardShortcutsPanel open={panel === 'help'} onOpenChange={togglePanel('help')} />
    </>
  )
}
