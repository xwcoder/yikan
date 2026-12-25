const { readFileSync, writeFileSync } = require('node:fs')

const { version } = require('electron-updater/package.json')
if (version !== '6.8.11') throw Error(`Review the calendar version patch for electron-updater ${version}`)

const file = require.resolve('electron-updater/out/AppUpdater.js')
const source = readFileSync(file, 'utf8')

// Adapt only product versions. Keep the original version string in download URLs and metadata.
const edits = [
  [
    'const currentVersion = (0, semver_1.parse)(currentVersionString);',
    'const currentVersion = AppUpdater.parseReleaseVersion(currentVersionString);',
  ],
  [
    'const latestVersion = (0, semver_1.parse)(updateInfo.version);',
    'const latestVersion = AppUpdater.parseReleaseVersion(updateInfo.version);',
  ],
  [
    'exports.AppUpdater = AppUpdater;',
    'AppUpdater.parseReleaseVersion = semver_1.parse;\nexports.AppUpdater = AppUpdater;',
  ],
]

if (!edits.every(([, replacement]) => source.includes(replacement))) {
  let patched = source
  for (const [original, replacement] of edits) {
    if (!patched.includes(original)) throw Error(`Unexpected electron-updater source: ${original}`)
    patched = patched.replace(original, replacement)
  }
  writeFileSync(file, patched)
}
