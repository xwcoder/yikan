const { getReleaseVersion, macBuildVersion } = require('./release-version.cjs')

const release = getReleaseVersion()

module.exports = {
  extends: './electron-builder.yml',
  extraMetadata: { version: release.version },
  buildVersion: release.version,
  buildNumber: String(release.revision === 1 ? 0 : release.revision),
  mac: {
    bundleShortVersion: release.date,
    bundleVersion: macBuildVersion(release),
  },
}
