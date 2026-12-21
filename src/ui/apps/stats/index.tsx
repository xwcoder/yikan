import { ChartColumn } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ReaderModel } from '@/ui/hooks/use-reader-model'
import { Button } from '@/ui/components/ui/button'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
} from '@/ui/components/ui/dialog'
import { LocalizedDialogClose } from '@/ui/components/localized-dialog-close'
import FeedStats from './feeds'

export default function StatsDialog({
  model, open, onOpenChange,
}: { model: ReaderModel; open: boolean; onOpenChange: (value: boolean) => void }) {
  const { t } = useTranslation()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={t('stats.title')} data-stats-trigger>
          <ChartColumn />
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        overlayClassName="bg-black/30 backdrop-blur-[1.5px] dark:bg-black/55"
        className="undraggle max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)] gap-0 rounded-2xl bg-card p-0 text-card-foreground sm:max-w-[min(64rem,calc(100%-2rem))]"
      >
        <DialogHeader className="flex-row items-center gap-3 border-b px-4 py-4 pr-14 text-left sm:pl-6">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl border bg-muted/70 text-theme-emphasis">
            <ChartColumn aria-hidden className="size-5" />
          </div>
          <DialogTitle className="text-2xl tracking-tight">{t('stats.title')}</DialogTitle>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto px-4 py-5 sm:px-6" data-stats-body>
          <FeedStats
            model={model}
            onSelectFeed={(id) => {
              onOpenChange(false)
              model.changeTab(id)
            }}
          />
        </div>
        <LocalizedDialogClose className="top-5 right-4" />
      </DialogContent>
    </Dialog>
  )
}
