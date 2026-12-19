const MEDIA_REGEX = /\.(m3u8|mpd|mp3|wav|m4a|ogg|flac|mp4|webm)(\?.*)?$/i;
const tabStreams = new Map();

function pushStream(tabId, url) {
  if (tabId < 0 || !url || !MEDIA_REGEX.test(url)) return;
  const list = tabStreams.get(tabId) || [];
  if (!list.includes(url)) {
    list.unshift(url);
    if (list.length > 20) list.pop();
    tabStreams.set(tabId, list);
    chrome.action.setBadgeText({ tabId, text: String(list.length) }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ tabId, color: "#06B6D4" }).catch(() => {});
    chrome.tabs.sendMessage(tabId, { type: "S2T_MEDIA_DETECTED", streams: list }).catch(() => {});
  }
}

chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.tabId >= 0 && details.url) {
      pushStream(details.tabId, details.url);
    }
  },
  { urls: ["<all_urls>"] }
);

chrome.tabs.onRemoved.addListener((tabId) => {
  tabStreams.delete(tabId);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "S2T_GET_STREAMS") {
    const tid = sender.tab?.id ?? msg.tabId;
    sendResponse({ streams: tabStreams.get(tid) || [] });
    return true;
  }
  return false;
});
