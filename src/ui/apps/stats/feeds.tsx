import { useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { RadioGroup as RadioGroupPrimitive } from 'radix-ui'
import { Feed } from '@/types/reader'
import { ReaderModel } from '@/ui/hooks/use-reader-model'
import { feedActivityOptions } from '@/ui/query/reader'
import { AsyncState } from '@/ui/components/async-state'
import { RadioGroup } from '@/ui/components/ui/radio-group'
import { SidebarFeedIcon } from '@/ui/apps/reader/SidePanel/feed-row'
import { cn } from '@/ui/lib/utils'
import HoverTip from './hover-tip'
import StatCard from './stat-card'

const range = 30
const sorts = ['total', 'name'] as const
type Sort = typeof sorts[number]
type Row = { feed: Feed; counts: number[]; total: number }

// Fixed buckets keep quiet feeds visible next to high-volume ones.
const levels = [
  { min: 0, label: '0', className: 'bg-muted-foreground/10' },
  { min: 1, label: '1', className: 'bg-theme-emphasis/25' },
  { min: 2, label: '2–3', className: 'bg-theme-emphasis/45' },
  { min: 4, label: '4–7', className: 'bg-theme-emphasis/70' },
  { min: 8, label: '8+', className: 'bg-theme-emphasis' },
]
const levelOf = (count: number) => levels.findLast((level) => count >= level.min)!

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
const parseDay = (day: string) => {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date)
}

function sortRows(rows: Row[], sort: Sort, locale: string) {
  // Feeds without new articles stay last in either order.
  return rows.toSorted((a, b) => Number(b.total > 0) - Number(a.total > 0)
    || (sort === 'total' ? b.total - a.total : 0)
    || a.feed.title.localeCompare(b.feed.title, locale))
}

function TotalBar({ value, max }: { value: number; max: number }) {
  return (
    <span className="flex items-center gap-2 pl-2 tabular-nums">
      <span className="h-1.5 w-10 shrink-0 overflow-hidden rounded-full bg-muted">
        <span className="block h-full rounded-full bg-theme-emphasis/60" style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
      </span>
      {value}
    </span>
  )
}

export default function FeedStats({ model, onSelectFeed }: { model: ReaderModel; onSelectFeed: (id: number) => void }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'en-US'
  const [sort, setSort] = useState<Sort>('total')
  const gridRef = useRef<HTMLDivElement>(null)
  const activity = useQuery(feedActivityOptions(range, model.libraryRevision))
  const feeds = model.feeds.data

  const rows = useMemo(() => {
    if (!activity.data || !feeds) return []
    const countsById = new Map(activity.data.feeds.map(({ feedId, counts }) => [feedId, counts]))
    const empty = activity.data.days.map(() => 0)
    return sortRows(feeds.map((feed) => {
      const counts = countsById.get(feed.id!) ?? empty
      return { feed, counts, total: sum(counts) }
    }), sort, locale)
  }, [activity.data, feeds, sort, locale])

  if (!activity.data || !feeds) {
    return (
      <AsyncState
        error={activity.isError || model.feeds.isError}
        retry={() => (activity.isError ? activity.refetch() : model.feeds.refetch())}
      />
    )
  }

  const dates = activity.data.days.map(parseDay)
  const daily = dates.map((_, index) => sum(rows.map((row) => row.counts[index])))
  const total = sum(daily)
  const maxDaily = Math.max(...daily)
  const maxTotal = Math.max(0, ...rows.map((row) => row.total))
  const activeFeeds = rows.filter((row) => row.total > 0).length
  const shortDate = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
  const month = new Intl.DateTimeFormat(locale, { month: 'short' })
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const tip = (title: string, index: number, count: number) => (
    `${title} · ${shortDate.format(dates[index])} · ${t('stats.articles', { count })}`
  )

  return (
    <section aria-labelledby="stats-feeds-title" className="grid gap-4">
      <div>
        <h3 id="stats-feeds-title" className="font-semibold">{t('stats.feeds.title')}</h3>
        <p className="text-xs text-muted-foreground">
          {t('stats.feeds.description', { range: shortDate.formatRange(dates[0], dates[dates.length - 1]) })}
        </p>
      </div>
      <dl className="grid grid-cols-3 gap-3">
        <StatCard label={t('stats.feeds.total')} value={number.format(total)} />
        <StatCard label={t('stats.feeds.dailyAverage')} value={number.format(total / dates.length)} />
        <StatCard label={t('stats.feeds.activeFeeds')} value={`${activeFeeds} / ${rows.length}`} />
      </dl>
      {rows.length ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <RadioGroup
              aria-label={t('stats.feeds.sort')}
              orientation="horizontal"
              value={sort}
              onValueChange={(value) => setSort(value as Sort)}
              className="grid-cols-2 gap-0.5 rounded-lg border bg-muted p-0.5"
            >
              {sorts.map((value) => (
                <RadioGroupPrimitive.Item
                  key={value}
                  value={value}
                  className="min-w-0 rounded-md border border-transparent px-2.5 py-1 text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=checked]:border-border data-[state=checked]:bg-background data-[state=checked]:text-foreground data-[state=checked]:shadow-xs"
                >
                  {t(`stats.feeds.sortBy.${value}`)}
                </RadioGroupPrimitive.Item>
              ))}
            </RadioGroup>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
              <span>{t('stats.feeds.legend')}</span>
              {levels.map((level) => (
                <span key={level.label} className="flex items-center gap-1 tabular-nums">
                  <span aria-hidden className={cn('size-2.5 rounded-[2px]', level.className)} />
                  {level.label}
                </span>
              ))}
            </div>
          </div>
          <div
            ref={gridRef}
            className="relative grid gap-x-[3px] gap-y-0.5 text-sm"
            style={{ gridTemplateColumns: `minmax(7rem, 11rem) repeat(${dates.length}, minmax(0, 1fr)) 6.5rem` }}
          >
            <div aria-hidden className="col-span-full grid grid-cols-subgrid items-end pb-1 text-[10px] leading-tight text-muted-foreground tabular-nums">
              <span />
              {dates.map((date, index) => (
                <span
                  key={activity.data.days[index]}
                  className={cn(
                    'text-center',
                    (date.getDay() === 0 || date.getDay() === 6) && 'opacity-60',
                    index === dates.length - 1 && 'font-semibold text-foreground',
                  )}
                >
                  {(index === 0 || date.getDate() === 1) && (
                    <span className="block w-0 text-left whitespace-nowrap">{month.format(date)}</span>
                  )}
                  {date.getDate()}
                </span>
              ))}
              <span className="pl-2">{t('stats.feeds.rangeTotal', { count: dates.length })}</span>
            </div>
            <div className="col-span-full grid grid-cols-subgrid items-end">
              <span className="truncate pl-2 font-medium">{t('stats.feeds.allFeeds')}</span>
              {daily.map((count, index) => (
                <span
                  key={activity.data.days[index]}
                  className="flex h-8 items-end"
                  data-tip={tip(t('stats.feeds.allFeeds'), index, count)}
                >
                  <span
                    className="w-full rounded-t-[2px] bg-muted-foreground/40"
                    style={{ height: count ? `max(2px, ${(count / maxDaily) * 100}%)` : 0 }}
                  />
                </span>
              ))}
              <span className="pl-2 font-medium tabular-nums">{total}</span>
            </div>
            <div className="col-span-full my-1.5 border-t" />
            {rows.map(({ feed, counts, total: feedTotal }) => (
              <button
                key={feed.id}
                type="button"
                data-stats-feed={feed.id}
                aria-label={t('stats.feeds.open', { title: feed.title, count: feedTotal })}
                className="col-span-full grid grid-cols-subgrid items-center rounded-md py-1 text-left outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onSelectFeed(feed.id!)}
              >
                <span className={cn('flex min-w-0 items-center gap-2 pl-2 [&_svg]:size-4', !feedTotal && 'opacity-50')}>
                  <SidebarFeedIcon icon={feed.icon} />
                  <span className="truncate">{feed.title}</span>
                </span>
                {counts.map((count, index) => (
                  <span
                    key={activity.data.days[index]}
                    className={cn('aspect-square rounded-[3px]', levelOf(count).className)}
                    data-tip={tip(feed.title, index, count)}
                  />
                ))}
                <span className={cn(!feedTotal && 'opacity-50')}>
                  <TotalBar value={feedTotal} max={maxTotal} />
                </span>
              </button>
            ))}
            <HoverTip containerRef={gridRef} />
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t('stats.feeds.empty')}</p>
      )}
    </section>
  )
}
