import type { WebContents } from 'electron'

const imageRefererRules = [
  { referer: 'https://sspai.com/', domains: ['cdnfile.sspai.com'] },
  {
    referer: 'https://www.douban.com/',
    domains: ['img2.doubanio.com', 'img3.doubanio.com', 'img9.doubanio.com'],
  },
]

const referersByDomain = new Map(imageRefererRules.flatMap(({ domains, referer }) => (
  domains.map((domain) => [domain, referer] as const)
)))
const urls = Array.from(referersByDomain.keys(), (domain) => `https://${domain}/*`)

export function registerArticleImageReferers({ id, session }: WebContents, devRendererUrl?: string) {
  const devOrigin = devRendererUrl ? URL.parse(devRendererUrl)?.origin : undefined
  session.webRequest.onBeforeSendHeaders({ urls }, (details, callback) => {
    const {
      webContentsId, method, resourceType, url, requestHeaders,
    } = details
    if (webContentsId !== id || method !== 'GET' || resourceType !== 'image') {
      callback({})
      return
    }

    const referer = referersByDomain.get(new URL(url).hostname)
    const header = Object.keys(requestHeaders).find((name) => name.toLowerCase() === 'referer') ?? 'Referer'
    const previous = requestHeaders[header]
    // The dev server's origin is the reader's address, so use the publisher's origin for these images.
    const keepReferer = previous && (!devOrigin || URL.parse(previous)?.origin !== devOrigin)
    if (!referer || keepReferer) {
      callback({})
      return
    }

    callback({ requestHeaders: { ...requestHeaders, [header]: referer } })
  })
}
