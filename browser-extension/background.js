const MEDIA_REGEX = /(\.(m3u8|mpd|mp3|wav|m4a|ogg|flac|mp4|webm)(\?.*)?$|googlevideo\.com\/videoplayback|cdn\.discordapp\.com\/attachments\/.*\.(mp3|wav|ogg|m4a|mp4|webm))/i;
const tabStreams = new Map();
let liveSession = null;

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

async function ensureOffscreen() {
  if (!chrome.offscreen) throw new Error("Trình duyệt không hỗ trợ chrome.offscreen.");
  const existing = await chrome.offscreen.hasDocument();
  if (!existing) {
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["USER_MEDIA"],
      justification: "S2T captures active tab audio for low-latency 16kHz realtime transcription and database archival.",
    });
  }
}

async function ensureContentScript(tabId) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, { type: "S2T_PING" }, async (res) => {
      if (!chrome.runtime.lastError && res?.ok) {
        resolve(true);
        return;
      }
      try {
        await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
        setTimeout(() => resolve(true), 180);
      } catch {
        resolve(false);
      }
    });
  });
}

async function startTabLive(tabId, opts = {}) {
  const server = String(opts.server || "http://127.0.0.1:8000").replace(/\/$/, "");
  const lang = String(opts.lang || "auto");
  const title = String(opts.title || "Phiên S2T Realtime");
  const platform = String(opts.platform || "Tab Audio");

  const streamId = await new Promise((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (id) => {
      if (chrome.runtime.lastError || !id) {
        reject(new Error(chrome.runtime.lastError?.message || "Không lấy được tabCapture streamId"));
      } else {
        resolve(id);
      }
    });
  });

  await ensureOffscreen();
  const resp = await chrome.runtime.sendMessage({
    target: "offscreen",
    type: "S2T_OFFSCREEN_START",
    config: { streamId, tabId, server, lang, title, platform },
  });
  if (!resp?.ok) throw new Error(resp?.error || "Không khởi động được Offscreen capture");
  liveSession = { tabId, server, title, startedAt: Date.now() };
  await ensureContentScript(tabId);
  chrome.tabs.sendMessage(tabId, {
    type: "S2T_OPEN_TRANSCRIPT",
    autoStart: false,
    recording: true,
    title,
    lang,
  }).catch(() => {});
  chrome.action.setBadgeText({ tabId, text: "REC" }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#E11D48" }).catch(() => {});
  return { ok: true, tabId };
}

async function stopTabLive(saveToDb = true) {
  const prevTab = liveSession?.tabId;
  liveSession = null;
  if (prevTab) {
    chrome.action.setBadgeText({ tabId: prevTab, text: "" }).catch(() => {});
  }
  try {
    const existing = chrome.offscreen ? await chrome.offscreen.hasDocument() : false;
    if (!existing) return { ok: true, savedId: null };
    return await chrome.runtime.sendMessage({
      target: "offscreen",
      type: "S2T_OFFSCREEN_STOP",
      saveToDb,
    });
  } catch (err) {
    return { ok: false, error: String(err) };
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
  if (liveSession && liveSession.tabId === tabId) {
    stopTabLive(true);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "S2T_GET_STREAMS") {
    const tid = sender.tab?.id ?? msg.tabId;
    sendResponse({ streams: tabStreams.get(tid) || [], liveActive: Boolean(liveSession && liveSession.tabId === tid) });
    return true;
  }
  if (msg?.type === "S2T_GET_LIVE_STATE") {
    sendResponse({ liveSession });
    return true;
  }
  if (msg?.type === "S2T_START_TAB_LIVE") {
    const tid = msg.tabId ?? sender.tab?.id;
    startTabLive(tid, msg)
      .then((r) => sendResponse(r))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  }
  if (msg?.type === "S2T_SET_LIVE_LANG") {
    chrome.runtime.sendMessage({ target: "offscreen", type: "S2T_OFFSCREEN_SET_LANG", lang: msg.lang || "auto" }).catch(() => {});
    sendResponse({ ok: true });
    return true;
  }
  if (msg?.type === "S2T_STOP_TAB_LIVE") {
    stopTabLive(msg.saveToDb !== false)
      .then((r) => sendResponse(r))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  }
  if (msg?.type === "S2T_OFFSCREEN_LINE" && msg.tabId) {
    chrome.tabs.sendMessage(msg.tabId, { type: "S2T_APPEND_LINE", line: msg.line }).catch(() => {});
    return false;
  }
  if (msg?.type === "S2T_OFFSCREEN_STATUS" && msg.tabId) {
    chrome.tabs.sendMessage(msg.tabId, {
      type: "S2T_LIVE_STATUS",
      status: msg.status,
      message: msg.message,
      savedId: msg.savedId,
      server: msg.server,
    }).catch(() => {});
    return false;
  }
  if (msg?.type === "S2T_LIVE_CHUNK") {
    const server = String(msg.server || "http://127.0.0.1:8000").replace(/\/$/, "");
    try {
      const bin = atob(msg.wavB64 || "");
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: "audio/wav" });
      const fd = new FormData();
      fd.append("language", String(msg.language || "auto"));
      fd.append("prompt", String(msg.prompt || ""));
      fd.append("prev_tail", String(msg.prev_tail || ""));
      fd.append("audio", new File([blob], `stream_${Date.now()}.wav`, { type: "audio/wav" }));
      fetch(`${server}/api.php?action=live_chunk`, { method: "POST", body: fd })
        .then((r) => r.json())
        .then((data) => {
          if (data?.ok && data?.text) {
            fetch(`${server}/api.php?action=overlay_push`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ audioId: 0, speaker: "S2T Extension Live", text: String(data.text), translations: {} }),
            }).catch(() => {});
          }
          sendResponse(data);
        })
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
    } catch (err) {
      sendResponse({ ok: false, error: String(err) });
    }
    return true;
  }
  if (msg?.type === "S2T_UPLOAD_CALL") {
    const server = String(msg.server || "http://127.0.0.1:8000").replace(/\/$/, "");
    try {
      const bin = atob(msg.audioB64 || "");
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: msg.mimeType || "audio/webm" });
      const fd = new FormData();
      fd.append("title", String(msg.title || "Tab Live S2T"));
      fd.append("topic_id", "2");
      fd.append("recorded_at", new Date().toISOString().slice(0, 10));
      fd.append("source_info", String(msg.source_info || "Extension Direct Tab Capture"));
      fd.append("consent_confirmed", "1");
      fd.append("denoise", "1");
      fd.append("accurate_mode", "1");
      fd.append("language", String(msg.language || "auto"));
      fd.append("audio", new File([blob], `s2t_tab_${Date.now()}.webm`, { type: msg.mimeType || "audio/webm" }));
      fetch(`${server}/api.php?action=upload`, { method: "POST", headers: { "X-User-Role": "editor" }, body: fd })
        .then((r) => r.json())
        .then((data) => sendResponse({ ok: Boolean(data?.ok), data }))
        .catch((err) => sendResponse({ ok: false, error: String(err) }));
    } catch (err) {
      sendResponse({ ok: false, error: String(err) });
    }
    return true;
  }
  if (msg?.type === "S2T_LIVE_TRANSLATE") {
    const server = String(msg.server || "http://127.0.0.1:8000").replace(/\/$/, "");
    fetch(`${server}/api.php?action=live_translate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: msg.text || "", target_lang: msg.target_lang || "vi" }),
    })
      .then((r) => r.json())
      .then((data) => sendResponse(data))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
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
