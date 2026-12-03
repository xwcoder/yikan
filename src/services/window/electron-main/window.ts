import * as path from 'node:path'
import { app, BrowserWindow } from 'electron'
import { isDev, isMac, isWin } from '@/base/electron-main/env'
import { WindowStateManager } from '@/services/windowState/electron-main/windowState'
import { registerArticleImageReferers } from './article-image-referers'

export class Window {
  window: BrowserWindow | null = null

  constructor() {
    this.init()
  }

  private init() {
    app.whenReady()
      .then(() => {
        this.createWindow()
        this.registerListeners()
      })
  }

  private registerListeners() {
    app.on('activate', () => {
      if (!this.hasWindow()) {
        this.createWindow()
      }
    })
  }

  private createWindow() {
    if (this.hasWindow()) {
      return
    }

    const windowState = new WindowStateManager()

    this.window = new BrowserWindow({
      width: windowState.width,
      height: windowState.height,
      minWidth: 600,
      minHeight: 600,
      titleBarStyle: 'hidden',
      trafficLightPosition: {
        x: 10,
        y: 10,
      },
      show: false,
      icon: !isMac && !isWin ? path.join(__dirname, '../../assets/icons/icon.png') : undefined,
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        defaultFontFamily: {
          standard: isMac ? 'PingFang SC' : isWin ? 'Microsoft Yahei' : 'Times New Roman',
        },
        devTools: isDev,
      },
    })

    windowState.observe(this.window)

    this.window.on('ready-to-show', () => {
      this.window?.show()

      if (isDev) {
        this.window?.webContents.openDevTools()
      }
    })

    const devRendererUrl = isDev ? process.env.ELECTRON_RENDERER_URL : undefined
    registerArticleImageReferers(this.window.webContents, devRendererUrl)
    if (devRendererUrl) {
      this.window.loadURL(devRendererUrl)
    } else {
      this.window.loadFile(path.join(__dirname, '../renderer/index.html'))
    }
  }

  private hasWindow() {
    return this.window !== null && !this.window.isDestroyed()
  }
}

export const createWindow = () => new Window()
