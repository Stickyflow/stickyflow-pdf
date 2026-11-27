// Every PDF the browser opens goes to the viewer of the extension instead of the built-in one. The viewer shows any PDF; one with
// stickyflow figures in it comes alive.
const RULE_ID = 1

async function routePdfs(): Promise<void> {
  const viewer = chrome.runtime.getURL('viewer.html')
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [RULE_ID],
    addRules: [
      {
        id: RULE_ID,
        priority: 1,
        action: {
          type: chrome.declarativeNetRequest.RuleActionType.REDIRECT,
          redirect: { regexSubstitution: `${viewer}?file=\\0` },
        },
        condition: {
          // A link may ask for the built-in viewer with #builtin.
          regexFilter: '^(https?|file)://[^#?]*\\.pdf(\\?[^#]*)?$',
          resourceTypes: [chrome.declarativeNetRequest.ResourceType.MAIN_FRAME],
        },
      },
    ],
  })
}

// Many sites give a PDF from an address that does not end in .pdf, as a publisher or a library does. Such a file is known by
// what the server says it is, so the tab goes to the viewer once the answer has come. A file the site offers for saving stays
// a download.
const BUILT_IN = new Set<string>()

chrome.runtime.onMessage.addListener((message: { builtin?: string }) => {
  // The viewer says which address the built-in viewer was asked for, so that one is left alone.
  if (message?.builtin) BUILT_IN.add(message.builtin)
})

chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.tabId < 0 || details.method !== 'GET' || details.statusCode !== 200) return
    const header = (name: string) => details.responseHeaders?.find((item) => item.name.toLowerCase() === name)?.value ?? ''
    if (!/^application\/pdf\b/i.test(header('content-type').trim())) return
    if (/^\s*attachment/i.test(header('content-disposition'))) return
    if (BUILT_IN.delete(details.url)) return
    void chrome.tabs.update(details.tabId, { url: `${chrome.runtime.getURL('viewer.html')}?file=${encodeURIComponent(details.url)}` })
  },
  { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] },
  ['responseHeaders'],
)

// Set whenever the worker starts, as an update of the extension or a new profile does not always tell it.
void routePdfs()
chrome.runtime.onInstalled.addListener(() => void routePdfs())
