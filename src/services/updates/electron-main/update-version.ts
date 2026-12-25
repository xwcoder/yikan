import { parse } from 'semver'
import type { AppUpdater } from 'electron-updater'
import { comparableReleaseVersion } from '@/base/common/release-version'

export function parseUpdateVersion(version: unknown) {
  if (typeof version !== 'string') return null
  const comparable = comparableReleaseVersion(version)
  return comparable ? parse(comparable) : null
}

export function configureUpdaterVersion(AppUpdaterClass: typeof AppUpdater) {
  const updater = AppUpdaterClass as typeof AppUpdater & {
    parseReleaseVersion?: typeof parseUpdateVersion
  }
  if (!updater.parseReleaseVersion) throw Error('electron-updater is missing the release version patch')

  updater.parseReleaseVersion = parseUpdateVersion
}
