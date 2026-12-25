const maximumRevision = 65_535

export function parseDateVersion(version: string) {
  const match = /^([1-9]\d{3})\.([1-9]\d?)\.([1-9]\d?)(?:\.([1-9]\d{0,4}))?$/.exec(version)
  if (match?.[0] !== version) return undefined

  const [, yearText, monthText, dayText, revisionText] = match
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const revision = Number(revisionText ?? 1)
  const utcDate = new Date(Date.UTC(year, month - 1, day))
  if (utcDate.getUTCMonth() !== month - 1 || utcDate.getUTCDate() !== day) return undefined
  if (revisionText === '1' || revision > maximumRevision) return undefined

  return {
    version, date: `${year}.${month}.${day}`, year, month, day, revision, utcDate,
  }
}

export function comparableReleaseVersion(version: string) {
  const dateVersion = parseDateVersion(version)
  if (dateVersion) {
    const {
      year, month, day, revision,
    } = dateVersion
    // Reserve a range for each day so the SemVer-based updater keeps calendar order.
    return `${year}.${month}.${(day - 1) * maximumRevision + revision}`
  }

  return /^v?\d{4,}\./.test(version.trim()) ? undefined : version
}
