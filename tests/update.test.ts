import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AppUpdater, NoOpLogger, NsisUpdater } from 'electron-updater'
import { parseDateVersion } from '../src/base/common/release-version'
import { UpdateManager } from '../src/services/updates/electron-main/update-manager'
import { configureUpdaterVersion } from '../src/services/updates/electron-main/update-version'

test('calendar releases use real dates and reserve the missing revision for the first release', () => {
  assert.equal(parseDateVersion('2028.2.29')?.revision, 1)
  assert.equal(parseDateVersion('2028.2.29.2')?.revision, 2)
  for (const invalid of ['2026.2.29', '2026.4.31', '2026.01.9', '2026.1.09', '2026.1.9.01',
    '2026.1.9.1', '2026.1.9.65536', '2026.1.9\n', '2026.1.9+2', '2026.1.9-beta.2']) {
    assert.equal(parseDateVersion(invalid), undefined, invalid)
  }
})

const calendarUpdates = [
  { installed: '1.2.10', candidate: '2026.12.25', available: true },
  { installed: '2026.12.25', candidate: '2026.12.25.2', available: true },
  { installed: '2026.12.25.2', candidate: '2026.12.25.3', available: true },
  { installed: '2026.12.25.9', candidate: '2026.12.25.10', available: true },
  { installed: '2026.12.25.3', candidate: '2026.12.26', available: true },
  { installed: '2026.12.31.3', candidate: '2027.1.1', available: true },
  { installed: '2026.12.25.3', candidate: '2026.12.25.3', available: false },
  { installed: '2026.12.26', candidate: '2026.12.25.3', available: false },
  { installed: '2026.12.25.3', candidate: '1.2.10', available: false },
]

test('the application and the packaged updater agree on calendar version ordering', async () => {
  configureUpdaterVersion(AppUpdater)
  await Promise.all(calendarUpdates.map(async ({ installed, candidate, available }) => {
    const updater = new NsisUpdater(null, {
      version: installed,
      name: 'Yikan',
      isPackaged: true,
      appUpdateConfigPath: '',
      userDataPath: '',
      baseCachePath: '',
      whenReady: async () => undefined,
      relaunch: () => undefined,
      quit: () => undefined,
      onQuit: () => undefined,
    })
    updater.logger = new NoOpLogger()
    const metadata = {
      version: candidate, files: [], path: '', sha512: '',
    }
    // Exercise the library's version gate without resolving a remote feed.
    // eslint-disable-next-line dot-notation
    assert.equal(await updater['isUpdateAvailable'](metadata), available, `${installed} -> ${candidate}`)

    const manager = new UpdateManager({
      currentVersion: installed,
      client: { check: async () => candidate, install: async () => undefined },
      notify: () => undefined,
      report: (error) => assert.fail(String(error)),
    })
    await manager.check()
    assert.deepEqual(manager.status, available ? { status: 'available', version: candidate } : { status: 'idle' })
  }))
})

test('automatic checks surface only newer stable versions and never install', async () => {
  let version: string | undefined
  const manager = new UpdateManager({
    currentVersion: '1.0.0',
    client: {
      check: async () => version,
      install: async () => assert.fail('A background check started an installation'),
    },
    notify: () => undefined,
    report: (error) => assert.fail(String(error)),
  })

  await manager.install()
  const unchanged = ['0.9.9', '1.0.0', '2.0.0-beta.1', 'invalid', undefined]
  await unchanged.reduce(async (previous, candidate) => {
    await previous
    version = candidate
    await manager.check()
    assert.deepEqual(manager.status, { status: 'idle' })
  }, Promise.resolve())
  version = '1.0.1'
  await manager.check()
  assert.deepEqual(manager.status, { status: 'available', version })
})

test('an explicit click waits for an in-flight check and starts exactly one installation', async () => {
  const check = Promise.withResolvers<string>()
  const download = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  let nextCheck = Promise.resolve('1.0.1')
  const installs: string[] = []
  const manager = new UpdateManager({
    currentVersion: '1.0.0',
    client: {
      check: () => nextCheck,
      install: async (version, progress) => {
        installs.push(version)
        progress(42.7)
        started.resolve()
        await download.promise
      },
    },
    notify: () => undefined,
    report: (error) => assert.fail(String(error)),
  })

  await manager.check()
  nextCheck = check.promise
  const pendingCheck = manager.check()
  assert.equal(manager.check(), pendingCheck)
  const installation = manager.install()
  await manager.install()
  assert.deepEqual(installs, [])

  check.resolve('1.0.2')
  await started.promise
  assert.deepEqual(installs, ['1.0.2'])
  assert.deepEqual(manager.status, { status: 'updating', version: '1.0.2', progress: 42 })
  download.resolve()
  await installation
})

test('a failed installation can retry and a withdrawn update clears the button', async () => {
  let version: string | undefined = '1.0.1'
  let attempts = 0
  const failures: unknown[] = []
  const error = new Error('Download interrupted')
  const manager = new UpdateManager({
    currentVersion: '1.0.0',
    client: {
      check: async () => version,
      install: async () => {
        attempts += 1
        throw error
      },
    },
    notify: () => undefined,
    report: (failure) => { failures.push(failure) },
  })

  await manager.check()
  await manager.install()
  assert.deepEqual(manager.status, { status: 'failed', version })
  assert.deepEqual(failures, [error])
  version = undefined
  await manager.install()
  assert.equal(attempts, 1)
  assert.deepEqual(manager.status, { status: 'idle' })
})
