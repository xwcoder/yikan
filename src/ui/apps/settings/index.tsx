import { useState } from 'react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Check, Folder, FolderOpen, HardDrive, LoaderCircle, Palette, Save,
  Settings as SettingsIcon, Settings2, SlidersHorizontal,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { RadioGroup as RadioGroupPrimitive } from 'radix-ui'
import { languages } from '@/i18n'
import { Appearance, Locale, Settings } from '@/types/settings'
import { useSettings, useUpdateSettings } from '@/ui/query/settings'
import { useAppStore } from '@/ui/store'
import { openDirectory } from '@/base/browser/shell'
import { Button } from '@/ui/components/ui/button'
import { Input } from '@/ui/components/ui/input'
import { Label } from '@/ui/components/ui/label'
import { RadioGroup } from '@/ui/components/ui/radio-group'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/ui/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
} from '@/ui/components/ui/dialog'
import { ErrorAlert } from '@/ui/components/error-alert'
import { LocalizedDialogClose } from '@/ui/components/localized-dialog-close'
import { normalizeRefreshInterval } from '@/base/common/refresh-interval'
import ThemeSelect from './theme-select'
import RefreshIntervalSelect from './refresh-interval-select'

const appearanceOptions: Appearance[] = ['light', 'dark', 'auto']
const fieldLayout = 'grid min-w-0 items-center gap-x-3 gap-y-2 @min-[24rem]:grid-cols-[minmax(0,1fr)_14rem]'
const directoryFeedback = {
  idle: { Icon: Save, message: null },
  pending: { Icon: LoaderCircle, message: 'settings.dataPath.applying' },
  success: { Icon: Check, message: 'settings.dataPath.applied' },
  error: { Icon: Save, message: null },
}

function SettingsGroup({
  id, Icon, title, children,
}: { id: string; Icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby={id}
      className="grid gap-3 py-4 @min-[29rem]:grid-cols-[6.5rem_minmax(0,1fr)] @min-[29rem]:gap-4"
    >
      <h3 id={id} className="flex items-center gap-2 self-start font-semibold @min-[29rem]:min-h-9">
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        {title}
      </h3>
      {children}
    </section>
  )
}

function DataDirectorySettings({
  settings, update, savingSettings,
}: { settings?: Settings; update: ReturnType<typeof useUpdateSettings>; savingSettings: boolean }) {
  const { t } = useTranslation()
  const [draftPath, setDraftPath] = useState<string | null>(null)
  const [browsing, setBrowsing] = useState(false)
  const activePath = settings?.dataPath ?? ''
  const defaultPath = settings?.defaultDataPath ?? ''
  const dataPath = draftPath ?? activePath
  const busy = browsing || savingSettings
  const { Icon, message } = directoryFeedback[update.status]

  const selectPath = (path: string) => {
    if (path === dataPath) return
    setDraftPath(path)
    if (update.isSuccess) update.reset()
  }

  const browse = async () => {
    setBrowsing(true)
    try {
      const result = await openDirectory({ properties: ['createDirectory'], defaultPath: dataPath })
      if (!result.canceled && result.filePaths[0]) selectPath(result.filePaths[0])
    } catch (error) {
      useAppStore.getState().setError((error as Error).message)
    } finally {
      setBrowsing(false)
    }
  }

  return (
    <div className="@container grid min-w-0 gap-2">
      <div className="flex items-center justify-between gap-2">
        <Label id="path-title" htmlFor="settings-data-path">{t('settings.dataPath.title')}</Label>
        <Button
          variant="ghost"
          size="sm"
          className="h-auto min-h-8 px-0 text-xs text-muted-foreground hover:bg-transparent hover:underline dark:hover:bg-transparent"
          data-directory-action="restore"
          disabled={busy || dataPath === defaultPath}
          onClick={() => selectPath(defaultPath)}
        >
          {t('settings.dataPath.setToDefaultBtn')}
        </Button>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 @min-[23rem]:grid-cols-[minmax(0,1fr)_auto_auto]">
        <div className="relative min-w-0">
          <Folder aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="settings-data-path"
            aria-labelledby="path-title"
            value={dataPath}
            title={dataPath}
            className="truncate bg-muted/50 pl-8 font-mono text-xs md:text-xs"
            readOnly
          />
        </div>
        <Button variant="outline" data-directory-action="browse" disabled={busy} onClick={browse}>
          <FolderOpen />
          {t('settings.dataPath.browserBtn')}
        </Button>
        <Button
          className="col-span-full justify-self-end @min-[23rem]:col-span-1"
          data-directory-action="apply"
          aria-busy={update.isPending}
          disabled={busy || !dataPath || dataPath === activePath}
          onClick={() => {
            const app = useAppStore.getState()
            if (update.error?.message === app.error) app.setError(null)
            update.mutate({ path: 'dataPath', value: dataPath }, { onSuccess: () => setDraftPath(null) })
          }}
        >
          <Icon aria-hidden className={update.isPending ? 'motion-safe:animate-spin' : undefined} />
          {t('settings.dataPath.applyBtn')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground empty:sr-only" role="status">
        {message && t(message)}
      </p>
    </div>
  )
}

function SettingsContent() {
  const { t, i18n } = useTranslation()
  const { data } = useSettings()
  const update = useUpdateSettings()
  const directoryUpdate = useUpdateSettings()
  const savingSettings = update.isPending || directoryUpdate.isPending
  const saving = update.isPending ? update.variables : undefined

  return (
    <div className="@container min-h-0 overflow-y-auto px-4 sm:px-6" data-settings-body aria-busy={savingSettings}>
      <ErrorAlert className="mt-4" />
      <div className="divide-y divide-border">
        <SettingsGroup id="appearance-title" Icon={Palette} title={t('settings.appearance.title')}>
          <div className={fieldLayout}>
            <span id="appearance-mode" className="font-medium">{t('settings.appearance.mode')}</span>
            <RadioGroup
              aria-labelledby="appearance-mode"
              orientation="horizontal"
              value={saving?.path === 'appearance' ? saving.value : (data?.appearance ?? 'auto')}
              onValueChange={(value) => update.mutate({ path: 'appearance', value: value as Appearance })}
              className="min-h-9 grid-cols-[1fr_1fr_1.35fr] gap-0.5 rounded-lg border bg-muted p-0.5"
            >
              {appearanceOptions.map((value) => (
                <RadioGroupPrimitive.Item
                  key={value}
                  value={value}
                  className="min-w-0 rounded-md border border-transparent px-1 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:border-border data-[state=checked]:bg-background data-[state=checked]:text-foreground data-[state=checked]:shadow-xs"
                >
                  {t(`settings.appearance.${value}`)}
                </RadioGroupPrimitive.Item>
              ))}
            </RadioGroup>
            <Label htmlFor="settings-theme">{t('settings.theme.title')}</Label>
            <ThemeSelect
              value={saving?.path === 'theme' ? saving.value : data?.theme}
              onChange={(value) => update.mutate({ path: 'theme', value })}
            />
          </div>
        </SettingsGroup>
        <SettingsGroup id="general-title" Icon={SlidersHorizontal} title={t('settings.general')}>
          <div className={fieldLayout}>
            <Label htmlFor="settings-locale">{t('settings.locale.title')}</Label>
            <Select
              value={saving?.path === 'locale' ? saving.value : (data?.locale ?? i18n.resolvedLanguage)}
              onValueChange={(value) => update.mutate({ path: 'locale', value: value as Locale })}
            >
              <SelectTrigger id="settings-locale" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                {languages.map(({ value, label }) => (
                  <SelectItem key={value} value={value} lang={value}>{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Label htmlFor="settings-refresh-interval">{t('settings.refreshInterval.title')}</Label>
            <RefreshIntervalSelect
              value={saving?.path === 'reader.refreshInterval'
                ? saving.value
                : normalizeRefreshInterval(data?.reader?.refreshInterval)}
              onChange={(value) => update.mutate({ path: 'reader.refreshInterval', value })}
            />
          </div>
        </SettingsGroup>
        <SettingsGroup id="storage-title" Icon={HardDrive} title={t('settings.storage')}>
          <DataDirectorySettings settings={data} update={directoryUpdate} savingSettings={savingSettings} />
        </SettingsGroup>
      </div>
    </div>
  )
}

export default function SettingsDialog() {
  const { t } = useTranslation()
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('common.settings')}
          data-settings-trigger
        >
          <SettingsIcon />
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        overlayClassName="bg-black/30 backdrop-blur-[1.5px] dark:bg-black/55"
        className="undraggle max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)] gap-0 rounded-2xl bg-card p-0 text-card-foreground sm:max-w-[min(40rem,calc(100%-2rem))]"
      >
        <DialogHeader className="flex-row items-center gap-3 border-b px-4 py-4 pr-14 text-left sm:pl-6">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl border bg-muted/70 text-theme-emphasis">
            <Settings2 aria-hidden className="size-5" />
          </div>
          <DialogTitle className="text-2xl tracking-tight">{t('common.settings')}</DialogTitle>
        </DialogHeader>
        <SettingsContent />
        <LocalizedDialogClose className="top-5 right-4" />
      </DialogContent>
    </Dialog>
  )
}
