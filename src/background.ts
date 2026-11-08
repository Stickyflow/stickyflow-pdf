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

// Set whenever the worker starts, as an update of the extension or a new profile does not always tell it.
void routePdfs()
chrome.runtime.onInstalled.addListener(() => void routePdfs())
