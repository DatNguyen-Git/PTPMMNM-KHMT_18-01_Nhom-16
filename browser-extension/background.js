const MEDIA_REGEX = /(\.(m3u8|mpd|mp3|wav|m4a|ogg|flac|mp4|webm)(\?.*)?$|googlevideo\.com\/videoplayback|cdn\.discordapp\.com\/attachments\/.*\.(mp3|wav|ogg|m4a|mp4|webm))/i;
const tabStreams = new Map();

function pushStream(tabId, url) {
  if (tabId < 0 || !url || !MEDIA_REGEX.test(url)) return;
  const list = tabStreams.get(tabId) || [];
  const normalized = url.length > 180 ? url.slice(0, 180) : url;
  if (!list.some((x) => x.startsWith(normalized.slice(0, 90)))) {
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
  if (msg?.type === "S2T_SAVE_TRANSCRIPT") {
    const server = (msg.server || "http://127.0.0.1:8000").replace(/\/$/, "");
    fetch(`${server}/api.php?action=save_live_transcript`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
      body: JSON.stringify(msg.payload || {}),
    })
      .then((r) => r.json())
      .then((data) => sendResponse({ ok: Boolean(data?.ok), data }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }
  return false;
});
