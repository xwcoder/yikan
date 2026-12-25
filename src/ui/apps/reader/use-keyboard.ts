import {
  useEffect, useRef, Dispatch, RefObject, SetStateAction,
} from 'react'
import { ReaderModel } from '@/ui/hooks/use-reader-model'
import { openExternal } from '@/base/browser/shell'
import { useAppStore } from '@/ui/store'
import { useReaderStore } from '@/ui/store/reader'

function isEditing(event: KeyboardEvent) {
  const { target } = event
  return event.isComposing || event.metaKey || event.ctrlKey || event.altKey
    || (target instanceof HTMLElement && (target.isContentEditable || !!target.closest('input, textarea, select')))
}

export type ReaderPanel = 'help' | 'stats' | null

// Each key toggles its panel, and does nothing while another dialog is open.
const panelShortcuts = new Map<string, Exclude<ReaderPanel, null>>([['?', 'help'], ['t', 'stats']])

const shouldIgnore = (event: KeyboardEvent, panelOpen: boolean) => isEditing(event)
  || (!panelOpen && !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]'))

function getActions(model: ReaderModel, fullTextButton: HTMLButtonElement | null) {
  const { activeId } = useReaderStore.getState()
  const actions: Record<string, () => unknown> = {
    j: () => model.move(1),
    k: () => model.move(-1),
    o: () => activeId !== null && model.open(activeId),
    u: model.fold,
    s: () => model.toggleStar(activeId),
    l: () => model.toggleLater(activeId),
    v: () => model.opened && model.activeArticle && openExternal(model.activeArticle.url),
    x: () => activeId !== null && model.toggleSelected(activeId),
    m: model.toggleRead,
    gi: () => model.changeTab('unread'),
    gl: () => model.changeTab('later'),
    gs: () => model.changeTab('starred'),
    ga: () => model.changeTab('all'),
    '*a': () => model.select(model.articles.map((article) => article.id!)),
    '*n': () => model.select([]),
  }
  if (fullTextButton && !fullTextButton.disabled) actions.f = () => fullTextButton.click()
  if (model.opened) {
    actions['-'] = () => model.changeFont(-1)
    actions['+'] = () => model.changeFont(1)
    actions['='] = actions['+']
  }
  return actions
}

// Toggles a panel from its key. Returns true when the key is consumed or a panel blocks it.
function handlePanelKey(event: KeyboardEvent, panel: ReaderPanel, setPanel: Dispatch<SetStateAction<ReaderPanel>>) {
  const target = panelShortcuts.get(event.key)
  if (!target) return panel !== null
  event.preventDefault()
  if (!event.repeat) setPanel((current) => (current === target ? null : current ?? target))
  return true
}

async function run(action: () => unknown) {
  try {
    await action()
  } catch (error) {
    useAppStore.getState().setError(error instanceof Error ? error.message : String(error))
  }
}

const shortcutKey = (sequence: string, event: KeyboardEvent) => {
  const key = event.key.toLowerCase()
  if (sequence) return `${sequence}${key}`
  return event.shiftKey && key !== '+' ? `shift+${key}` : key
}

export default function useKeyboard(
  model: ReaderModel,
  panel: ReaderPanel,
  setPanel: Dispatch<SetStateAction<ReaderPanel>>,
  fullTextButtonRef: RefObject<HTMLButtonElement | null>,
) {
  const modelRef = useRef(model)
  const panelRef = useRef(panel)
  modelRef.current = model
  panelRef.current = panel

  useEffect(() => {
    let sequence = ''
    let timer: ReturnType<typeof setTimeout>
    const clear = () => {
      sequence = ''
    }
    const keydown = (event: KeyboardEvent) => {
      if (shouldIgnore(event, panelRef.current !== null)) {
        clear()
        return
      }
      if (handlePanelKey(event, panelRef.current, setPanel)) {
        clear()
        return
      }
      const key = event.key.toLowerCase()
      if (key === 'g' || key === '*') {
        sequence = key
        clearTimeout(timer)
        timer = setTimeout(clear, 700)
        event.preventDefault()
        return
      }
      const shortcut = shortcutKey(sequence, event)
      clear()
      if (event.repeat && (shortcut === 'f' || shortcut === 'l' || shortcut === 'm')) return
      const action = getActions(modelRef.current, fullTextButtonRef.current)[shortcut]
      if (action) {
        event.preventDefault()
        run(action)
      }
    }
    document.addEventListener('keydown', keydown)
    window.addEventListener('blur', clear)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('keydown', keydown)
      window.removeEventListener('blur', clear)
    }
  }, [setPanel, fullTextButtonRef])
}
