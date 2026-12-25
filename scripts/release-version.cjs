const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { parseDateVersion } = require('../src/base/common/release-version.ts')
const manifest = require('../package.json')

function getReleaseVersion(tag = process.env.RELEASE_TAG) {
  const version = tag === undefined ? manifest.version : tag.slice(1)
  const release = parseDateVersion(version)
  if (!release || (tag !== undefined && tag !== `v${version}`)) {
    throw Error(`Invalid release version: ${tag ?? version}`)
  }
  if (manifest.version !== release.date) {
    throw Error(`Package version must match the release date ${release.date}`)
  }
  return release
}

function macBuildVersion({ year, revision, utcDate }) {
  const dayOfYear = (utcDate.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1
  return `${year}.${dayOfYear}.${revision}`
}

function verifyUpdateMetadata(release) {
  const suffix = { darwin: '-mac', linux: '-linux', win32: '' }[process.platform]
  if (suffix === undefined) throw Error(`Unsupported release platform: ${process.platform}`)
  const file = join('release', `latest${suffix}.yml`)
  const metadata = readFileSync(file, 'utf8')
  if (!metadata.split(/\r?\n/).includes(`version: ${release.version}`)) {
    throw Error(`${file} must contain the release version ${release.version}`)
  }
}

function isLatestRelease(release, publishedTags) {
  const date = release.utcDate.getTime()
  return publishedTags.every(tag => {
    const published = tag.startsWith('v') ? parseDateVersion(tag.slice(1)) : undefined
    if (!published) return true
    const publishedDate = published.utcDate.getTime()
    return publishedDate < date || (publishedDate === date && published.revision <= release.revision)
  })
}

if (require.main === module) {
  if (process.env.RELEASE_TAG === undefined) throw Error('RELEASE_TAG is required')
  const release = getReleaseVersion()
  const lock = require('../package-lock.json')
  if (lock.version !== release.date || lock.packages[''].version !== release.date) {
    throw Error(`Package lock version must match ${release.date}`)
  }
  if (process.argv[2] === '--verify-metadata') verifyUpdateMetadata(release)
  if (process.argv[2] === '--latest') {
    const publishedTags = readFileSync(0, 'utf8').split(/\r?\n/)
    console.log(isLatestRelease(release, publishedTags))
  }
}

module.exports = { getReleaseVersion, macBuildVersion }
