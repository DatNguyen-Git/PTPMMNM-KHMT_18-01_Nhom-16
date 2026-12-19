(() => {
  if (window.__s2tExtInjected) return;
  window.__s2tExtInjected = true;

  const CALL_HOSTS = [
    "meet.google.com",
    "discord.com",
    "zoom.us",
    "teams.microsoft.com",
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
  ];
  const isCallOrVideoHost = CALL_HOSTS.some((h) => location.hostname.includes(h));
  let detectedStreams = [];
  let s2tServer = "http://127.0.0.1:8000";
  let liveLines = [];
  let recognition = null;
  let listening = false;
  let wantListening = false;
  let lastYtCap = '';
  let startedAt = Date.now();

  try {
    chrome.storage?.local?.get(["s2tServer"], (d) => {
      if (d?.s2tServer) s2tServer = String(d.s2tServer).replace(/\/$/, "");
    });
  } catch {}

  function el(tag, css, text) {
    const node = document.createElement(tag);
    if (css) node.style.cssText = css;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Root container (Zero innerHTML — 100% Trusted Types CSP safe on YouTube & Discord!)
  const host = el("div", "position:fixed;bottom:22px;right:22px;z-index:2147483647;font-family:system-ui,-apple-system,sans-serif;");
  host.id = "s2t-floating-root";

  // Floating Action Button (S2T Logo + Live + Media Count Badge)
  const fab = el(
    "button",
    "display:none;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;border:none;cursor:pointer;color:#fff;font-weight:800;font-size:13px;background:linear-gradient(90deg,#06B6D4,#3B82F6,#8B5CF6);box-shadow:0 10px 28px rgba(6,182,212,.45);"
  );
  fab.type = "button";
  fab.title = "S2T — Chuyển tiếp m3u8/Audio & Transcript Realtime trực tiếp";

  const logoImg = el("img", "width:20px;height:20px;border-radius:50%;background:#fff;padding:1px;");
  logoImg.src = chrome.runtime.getURL("s2t-logo.png");
  logoImg.alt = "S2T";
  const fabLabel = el("span", "", "S2T Live");
  const badgeEl = el("span", "background:rgba(15,23,42,.38);padding:1px 7px;border-radius:999px;font-size:11px;", "0");
  badgeEl.id = "s2t-media-badge";
  fab.append(logoImg, fabLabel, badgeEl);

  // Expandable Realtime Transcript & m3u8/Audio Forward Panel
  const panel = el(
    "div",
    "display:none;width:390px;max-width:92vw;border-radius:16px;overflow:hidden;background:#0f172a;color:#f8fafc;border:1px solid rgba(6,182,212,.55);box-shadow:0 20px 50px rgba(0,0,0,.65);margin-bottom:10px;"
  );

  // Header
  const hdr = el("div", "background:linear-gradient(90deg,#06B6D4,#3B82F6,#8B5CF6);padding:10px 14px;display:flex;align-items:center;justify-content:space-between;cursor:move;user-select:none;");
  const hdrTitle = el("div", "font-weight:800;font-size:13px;color:#fff;", "S2T — Transcript Nổi & Bắt m3u8/Audio");
  const closeBtn = el("button", "background:rgba(15,23,42,.38);color:#fff;border:none;border-radius:8px;padding:3px 9px;cursor:pointer;font-size:12px;font-weight:700;", "Đóng");
  closeBtn.type = "button";
  hdr.append(hdrTitle, closeBtn);

  // Controls bar
  const bar = el("div", "padding:10px 12px;display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid #1e293b;");
  const langSel = el("select", "background:#1e293b;color:#fff;border:1px solid #334155;border-radius:8px;padding:4px 8px;font-size:12px;");
  const optVi = el("option", "", "Tiếng Việt");
  optVi.value = "vi-VN";
  const optEn = el("option", "", "English");
  optEn.value = "en-US";
  langSel.append(optVi, optEn);

  const recBtn = el("button", "flex:1;background:#06B6D4;color:#020617;border:none;border-radius:8px;padding:6px 10px;font-weight:800;font-size:12px;cursor:pointer;", "🎙 Bật Transcript");
  recBtn.type = "button";
  const saveBtn = el("button", "background:#10B981;color:#fff;border:none;border-radius:8px;padding:6px 10px;font-weight:700;font-size:12px;cursor:pointer;", "💾 Lưu");
  saveBtn.type = "button";
  const fwdBtn = el("button", "background:#3B82F6;color:#fff;border:none;border-radius:8px;padding:6px 10px;font-weight:700;font-size:12px;cursor:pointer;", "↗ S2T");
  fwdBtn.type = "button";
  bar.append(langSel, recBtn, saveBtn, fwdBtn);

  // Live transcript box
  const liveBox = el("div", "height:175px;overflow-y:auto;padding:10px 12px;font-size:13px;line-height:1.5;");
  liveBox.appendChild(
    el("div", "color:#94a3b8;font-size:12px;", "Bấm Bật Transcript để hiện lời thoại trực tiếp ngay trong Discord, YouTube, Google Meet và lưu thẳng về S2T.")
  );

  // Detected m3u8 / Audio / Video streams box
  const streamsWrap = el("div", "padding:8px 12px;background:#020617;border-top:1px solid #1e293b;max-height:120px;overflow-y:auto;");
  streamsWrap.appendChild(el("div", "font-size:11px;font-weight:700;color:#22d3ee;margin-bottom:4px;", "📡 Nguồn m3u8 / Audio / Video phát hiện tự động:"));
  const streamsList = el("div", "font-size:11px;color:#cbd5e1;", "Đang quét nguồn media...");
  streamsWrap.appendChild(streamsList);

  panel.append(hdr, bar, liveBox, streamsWrap);
  host.append(panel, fab);
  document.documentElement.appendChild(host);

  // Make floating window draggable by its gradient header
  let dragging = false, dragOx = 0, dragOy = 0;
  hdr.addEventListener("mousedown", (e) => {
    if (e.target === closeBtn) return;
    dragging = true;
    const rect = host.getBoundingClientRect();
    dragOx = e.clientX - rect.left;
    dragOy = e.clientY - rect.top;
    host.style.right = "auto";
    host.style.bottom = "auto";
    host.style.left = rect.left + "px";
    host.style.top = rect.top + "px";
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    host.style.left = Math.max(8, Math.min(window.innerWidth - 120, e.clientX - dragOx)) + "px";
    host.style.top = Math.max(8, Math.min(window.innerHeight - 80, e.clientY - dragOy)) + "px";
  });
  window.addEventListener("mouseup", () => { dragging = false; });

  // Also capture YouTube live captions (.ytp-caption-segment) when watching with headphones!
  setInterval(() => {
    if (!wantListening) return;
    const ytNodes = document.querySelectorAll(".ytp-caption-segment");
    if (ytNodes.length > 0) {
      const cap = Array.from(ytNodes).map((n) => (n.textContent || "").trim()).filter(Boolean).join(" ").trim();
      if (cap && cap !== lastYtCap) {
        lastYtCap = cap;
        const sec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
        liveLines.push({ start: Math.max(0, sec - 2), end: sec, speaker: "YouTube Sub", text: cap });
        renderLiveLines();
      }
    }
  }, 1200);

  function renderStreams() {
    badgeEl.textContent = String(detectedStreams.length);
    streamsList.replaceChildren();
    if (detectedStreams.length === 0) {
      streamsList.appendChild(el("span", "color:#64748b;", "Chưa thấy link m3u8/audio — vẫn có thể bật Transcript Realtime cuộc gọi."));
      return;
    }
    detectedStreams.slice(0, 6).forEach((u) => {
      const row = el("div", "display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;");
      const shortUrl = u.length > 48 ? u.slice(0, 48) + "…" : u;
      const lbl = el("span", "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;", shortUrl);
      lbl.title = u;
      const sendBtn = el("button", "background:#8B5CF6;color:#fff;border:none;border-radius:6px;padding:2px 7px;font-size:10px;font-weight:700;cursor:pointer;flex-shrink:0;", "Chuyển S2T");
      sendBtn.type = "button";
      sendBtn.addEventListener("click", () => {
        window.open(`${s2tServer}/?import_url=${encodeURIComponent(u)}&title=${encodeURIComponent(document.title)}`, "_blank");
      });
      row.append(lbl, sendBtn);
      streamsList.appendChild(row);
    });
  }

  function updateBadgeAndVisibility() {
    const show = isCallOrVideoHost || detectedStreams.length > 0;
    fab.style.display = show ? "inline-flex" : "none";
    renderStreams();
  }

  function scanDomMedia() {
    const found = new Set(detectedStreams);
    document.querySelectorAll("video, audio, source").forEach((node) => {
      const src = node.currentSrc || node.getAttribute("src") || "";
      if (src && (src.startsWith("http") || src.startsWith("blob:"))) {
        found.add(src);
      }
    });
    detectedStreams = Array.from(found).slice(0, 20);
    updateBadgeAndVisibility();
  }

  function renderLiveLines(interim = "") {
    liveBox.replaceChildren();
    if (liveLines.length === 0 && !interim) {
      liveBox.appendChild(el("div", "color:#94a3b8;font-size:12px;", "🎙 Đang lắng nghe cuộc gọi / video..."));
      return;
    }
    liveLines.slice(-8).forEach((l) => {
      const card = el("div", "margin-bottom:6px;padding:5px 8px;border-radius:8px;background:#1e293b;border-left:3px solid #06B6D4;");
      card.appendChild(el("div", "font-size:10px;color:#38bdf8;font-weight:700;", `[${l.start}s] ${l.speaker}`));
      card.appendChild(el("div", "font-size:13px;color:#f8fafc;", l.text));
      liveBox.appendChild(card);
    });
    if (interim) {
      liveBox.appendChild(el("div", "color:#94a3b8;font-style:italic;", `🎙 ${interim}...`));
    }
    liveBox.scrollTop = liveBox.scrollHeight;
  }

  function stopRec() {
    wantListening = false;
    try { recognition?.stop(); } catch {}
    recognition = null;
    listening = false;
    recBtn.textContent = "🎙 Bật Transcript";
  }

  function startRec() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      alert("Trình duyệt không hỗ trợ Web Speech API realtime.");
      return;
    }
    stopRec();
    startedAt = Date.now();
    const sr = new SR();
    sr.lang = langSel.value || "vi-VN";
    sr.continuous = true;
    sr.interimResults = true;
    sr.onresult = (ev) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        const t = String(r[0]?.transcript || "").trim();
        if (r.isFinal && t) {
          const sec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
          liveLines.push({ start: Math.max(0, sec - 3), end: sec, speaker: "Cuộc gọi / Video", text: t });
        } else {
          interim += t + " ";
        }
      }
      renderLiveLines(interim.trim());
    };
    sr.onend = () => {
      listening = false;
      if (wantListening) {
        setTimeout(() => { if (wantListening) { try { sr.start(); listening = true; } catch {} } }, 350);
      } else {
        recBtn.textContent = "🎙 Bật Transcript";
      }
    };
    wantListening = true;
    recognition = sr;
    try { sr.start(); listening = true; } catch { listening = true; }
    recBtn.textContent = "⏹ Dừng";
    renderLiveLines();
  }

  function saveLiveToS2T() {
    if (liveLines.length === 0) {
      alert("Chưa có đoạn thoại nào để lưu — hãy bấm Bật Transcript trước.");
      return;
    }
    const payload = {
      title: `Extension Live — ${document.title.slice(0, 60)}`,
      transcript: liveLines.map((l) => l.text).join(" "),
      segments: liveLines,
      source_info: `Extension (${location.hostname}): ${location.href}`,
    };
    chrome.runtime.sendMessage({ type: "S2T_SAVE_TRANSCRIPT", server: s2tServer, payload }, (res) => {
      if (res?.ok) {
        const rid = res?.data?.data?.id;
        liveLines = [];
        renderLiveLines();
        alert(`✅ Đã lưu lời chép trực tiếp vào kho S2T${rid ? ` (#${rid})` : ""}!`);
      } else {
        alert("Không thể lưu về S2T tại " + s2tServer + (res?.error ? ` (${res.error})` : ""));
      }
    });
  }

  fab.addEventListener("click", () => {
    panel.style.display = panel.style.display === "none" ? "block" : "none";
    scanDomMedia();
  });
  recBtn.addEventListener("click", () => (listening ? stopRec() : startRec()));
  saveBtn.addEventListener("click", () => saveLiveToS2T());
  fwdBtn.addEventListener("click", () => {
    window.open(`${s2tServer}/?import_url=${encodeURIComponent(location.href)}&title=${encodeURIComponent(document.title)}`, "_blank");
  });
  closeBtn.addEventListener("click", () => {
    stopRec();
    panel.style.display = "none";
    if (liveLines.length > 0 && confirm(`Bạn có muốn lưu ${liveLines.length} đoạn lời chép vừa thu vào kho S2T không?`)) {
      saveLiveToS2T();
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "S2T_OPEN_TRANSCRIPT") {
      fab.style.display = "inline-flex";
      panel.style.display = "block";
      scanDomMedia();
      if (!listening) startRec();
      return;
    }
    if (msg?.type === "S2T_MEDIA_DETECTED" && Array.isArray(msg.streams)) {
      detectedStreams = Array.from(new Set([...msg.streams, ...detectedStreams])).slice(0, 20);
      updateBadgeAndVisibility();
    }
  });

  try {
    chrome.runtime.sendMessage({ type: "S2T_GET_STREAMS" }, (res) => {
      if (res?.streams?.length) {
        detectedStreams = Array.from(new Set([...res.streams, ...detectedStreams])).slice(0, 20);
      }
      scanDomMedia();
    });
  } catch {
    scanDomMedia();
  }

  const obs = new MutationObserver(() => scanDomMedia());
  obs.observe(document.documentElement, { childList: true, subtree: true });
})();
