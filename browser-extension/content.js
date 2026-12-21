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
  let isTabRecording = false;
  let activeLang = "auto";
  let detectedLang = "";
  let mediaExpanded = false;
  let lastYtCap = "";
  let startedAt = Date.now();
  let lastStreamsKey = "";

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

  function fmtSec(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }

  // Root container (Zero innerHTML — 100% Trusted Types CSP safe on YouTube & Discord!)
  const host = el(
    "div",
    "position:fixed;bottom:22px;right:22px;z-index:2147483647;font-family:Inter,system-ui,-apple-system,sans-serif;"
  );
  host.id = "s2t-floating-root";

  // Floating Action Pill Button
  const fab = el(
    "button",
    "display:none;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;border:1px solid rgba(34,211,238,.45);cursor:pointer;color:#fff;font-weight:800;font-size:13px;background:linear-gradient(90deg,#06B6D4,#3B82F6,#8B5CF6);box-shadow:0 10px 28px rgba(6,182,212,.45);"
  );
  fab.type = "button";
  fab.title = "S2T — Cửa sổ nổi Realtime & Chuyển tiếp m3u8/Audio";

  const logoImg = el("img", "width:20px;height:20px;border-radius:50%;background:#fff;padding:1px;");
  logoImg.src = chrome.runtime.getURL("s2t-logo.png");
  logoImg.alt = "S2T";
  const fabLabel = el("span", "", "S2T Live");
  const badgeEl = el("span", "background:rgba(15,23,42,.42);padding:1px 7px;border-radius:999px;font-size:11px;", "0");
  badgeEl.id = "s2t-media-badge";
  fab.append(logoImg, fabLabel, badgeEl);

  // S2T v6.7 Floating Panel (matches S2T Document PiP dark-glass card UI)
  const panel = el(
    "div",
    "display:none;width:440px;max-width:94vw;border-radius:16px;overflow:hidden;background:#070b14;color:#f8fafc;border:1px solid rgba(34,211,238,.36);box-shadow:0 24px 60px rgba(0,0,0,.78);margin-bottom:10px;"
  );

  // Gradient Header (draggable)
  const hdr = el(
    "div",
    "background:linear-gradient(90deg,#06B6D4,#3B82F6,#8B5CF6);padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:move;user-select:none;"
  );
  const hdrLeft = el("div", "display:flex;align-items:center;gap:8px;min-width:0;flex:1;");
  const statusDot = el("span", "width:8px;height:8px;border-radius:50%;background:#fff;flex-shrink:0;box-shadow:0 0 8px #fff;");
  const hdrTitle = el(
    "div",
    "font-weight:800;font-size:13px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;",
    `S2T Cửa sổ nổi · ${document.title.slice(0, 36) || "Realtime"}`
  );
  hdrLeft.append(statusDot, hdrTitle);

  const closeBtn = el(
    "button",
    "background:rgba(15,23,42,.42);color:#fff;border:1px solid rgba(255,255,255,.22);border-radius:10px;padding:5px 11px;cursor:pointer;font-size:12px;font-weight:700;flex-shrink:0;",
    "Đóng & Lưu"
  );
  closeBtn.type = "button";
  hdr.append(hdrLeft, closeBtn);

  // Compact Studio Sub-bar (No raw <select>, no emojis)
  const bar = el(
    "div",
    "padding:8px 12px;display:flex;align-items:center;justify-content:space-between;gap:6px;background:#0b1120;border-bottom:1px solid #1e293b;"
  );
  const leftControls = el("div", "display:flex;align-items:center;gap:6px;");
  const langToggle = el(
    "button",
    "background:#111827;color:#38bdf8;border:1px solid rgba(34,211,238,.35);border-radius:8px;padding:4px 9px;font-size:11px;font-weight:800;cursor:pointer;",
    "AUTO"
  );
  langToggle.type = "button";
  langToggle.title = "Chuyển ngôn ngữ nhận dạng (AUTO / VI / EN)";

  const recBtn = el(
    "button",
    "background:#06B6D4;color:#020617;border:none;border-radius:8px;padding:5px 11px;font-weight:800;font-size:11px;cursor:pointer;",
    "Thu âm Tab"
  );
  recBtn.type = "button";

  const statusLbl = el("span", "font-size:11px;color:#94a3b8;max-width:155px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;", "Sẵn sàng");
  leftControls.append(langToggle, recBtn, statusLbl);

  const rightControls = el("div", "display:flex;align-items:center;gap:6px;");
  const mediaBtn = el(
    "button",
    "background:#111827;color:#cbd5e1;border:1px solid #334155;border-radius:8px;padding:4px 9px;font-size:11px;font-weight:700;cursor:pointer;",
    "Media (0)"
  );
  mediaBtn.type = "button";
  const fwdBtn = el(
    "button",
    "background:rgba(59,130,246,.2);color:#93c5fd;border:1px solid rgba(59,130,246,.4);border-radius:8px;padding:4px 9px;font-size:11px;font-weight:700;cursor:pointer;",
    "Mở S2T"
  );
  fwdBtn.type = "button";
  rightControls.append(mediaBtn, fwdBtn);
  bar.append(leftControls, rightControls);

  // Collapsible detected m3u8/audio streams drawer (hidden by default so transcript gets full space!)
  const streamsWrap = el(
    "div",
    "display:none;padding:8px 12px;background:#050914;border-bottom:1px solid #1e293b;max-height:110px;overflow-y:auto;"
  );
  const streamsList = el("div", "font-size:11px;color:#cbd5e1;", "Chưa phát hiện nguồn m3u8/audio.");
  streamsWrap.appendChild(streamsList);

  // Scrolling Segment Card Feed (exact S2T v6.2 Document PiP dark-glass card style)
  const liveBox = el(
    "div",
    "height:310px;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px;background:#070b14;"
  );

  // Footer
  const footer = el(
    "div",
    "padding:8px 14px;background:#050914;border-top:1px solid #1e293b;display:flex;align-items:center;justify-content:space-between;font-size:11px;"
  );
  const footerLeft = el("span", "color:#94a3b8;", "Auto ngôn ngữ · Sliding Window · Tự cuộn");
  const footerRight = el("span", "color:#22d3ee;font-weight:800;", "S2T v6.8");
  footer.append(footerLeft, footerRight);

  panel.append(hdr, bar, streamsWrap, liveBox, footer);
  host.append(panel, fab);
  document.documentElement.appendChild(host);

  // Draggable by header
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
    host.style.left = Math.max(8, Math.min(window.innerWidth - 140, e.clientX - dragOx)) + "px";
    host.style.top = Math.max(8, Math.min(window.innerHeight - 80, e.clientY - dragOy)) + "px";
  });
  window.addEventListener("mouseup", () => { dragging = false; });

  function setRecButtonState(active) {
    isTabRecording = active;
    if (active) {
      recBtn.textContent = "Đang thu · Dừng";
      recBtn.style.background = "#e11d48";
      recBtn.style.color = "#ffffff";
      statusDot.style.background = "#fb7185";
      statusLbl.textContent = "Đang nghe âm thanh tab...";
    } else {
      recBtn.textContent = "Thu âm Tab";
      recBtn.style.background = "#06B6D4";
      recBtn.style.color = "#020617";
      statusDot.style.background = "#ffffff";
    }
  }

  function renderLiveLines() {
    liveBox.replaceChildren();
    if (liveLines.length === 0) {
      const emptyCard = el(
        "div",
        "padding:14px;border-radius:12px;background:#0e1526;border:1px solid #1e293b;color:#94a3b8;font-size:13px;line-height:1.5;",
        isTabRecording
          ? "Đang thu âm trực tiếp từ tab hiện tại (không cần micro). Lời thoại sẽ tự động xuất hiện và nhảy xuống dòng mỗi ~2 giây..."
          : "Bấm 'Thu âm Tab' hoặc icon S2T trên thanh tiện ích để bắt đầu chép lời trực tiếp âm thanh của tab YouTube / Meet / Discord và lưu vào database."
      );
      liveBox.appendChild(emptyCard);
      return;
    }

    liveLines.slice(-40).forEach((l, idx, arr) => {
      const isLast = idx === arr.length - 1;
      const card = el(
        "div",
        `padding:11px 13px;border-radius:12px;transition:all .2s ease;background:${
          isLast ? "rgba(8,32,50,.92)" : "#0e1526"
        };border:1px solid ${isLast ? "#22d3ee" : "#1e293b"};${
          isLast ? "box-shadow:0 0 18px rgba(34,211,238,.14);" : ""
        }`
      );
      const topRow = el("div", "display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;");
      const spkPill = el(
        "span",
        "display:inline-flex;align-items:center;gap:6px;padding:2px 9px;border-radius:999px;background:rgba(6,182,212,.14);border:1px solid rgba(34,211,238,.38);color:#22d3ee;font-size:11px;font-weight:700;",
        `• ${l.speaker || "Người nói 1"}`
      );
      const tsText = el(
        "span",
        "font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#94a3b8;",
        `${fmtSec(l.start)} - ${fmtSec(l.end ?? (l.start + 3))}`
      );
      topRow.append(spkPill, tsText);

      const body = el(
        "div",
        `font-size:14px;line-height:1.5;color:${isLast ? "#ffffff" : "#e2e8f0"};font-weight:${isLast ? "500" : "400"};`,
        l.text
      );
      card.append(topRow, body);
      liveBox.appendChild(card);
    });
    liveBox.scrollTop = liveBox.scrollHeight;
  }

  // Also capture YouTube live captions (.ytp-caption-segment) as instant zero-latency supplement if CC is on
  setInterval(() => {
    if (!isTabRecording) return;
    const ytNodes = document.querySelectorAll(".ytp-caption-segment");
    if (ytNodes.length > 0) {
      const cap = Array.from(ytNodes).map((n) => (n.textContent || "").trim()).filter(Boolean).join(" ").trim();
      if (cap && cap !== lastYtCap) {
        lastYtCap = cap;
        const sec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
        liveLines.push({ start: Math.max(0, sec - 2), end: sec, speaker: "YouTube CC", text: cap });
        renderLiveLines();
      }
    }
  }, 1400);

  function renderStreams() {
    const key = detectedStreams.slice(0, 6).join("|");
    badgeEl.textContent = String(detectedStreams.length);
    mediaBtn.textContent = `Media (${detectedStreams.length})`;
    if (key === lastStreamsKey && streamsList.childNodes.length > 0) return;
    lastStreamsKey = key;
    streamsList.replaceChildren();
    if (detectedStreams.length === 0) {
      streamsList.appendChild(el("span", "color:#64748b;", "Chưa phát hiện link m3u8/audio trực tiếp."));
      return;
    }
    detectedStreams.slice(0, 6).forEach((u) => {
      const row = el("div", "display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;");
      const shortUrl = u.length > 52 ? u.slice(0, 52) + "…" : u;
      const lbl = el("span", "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;", shortUrl);
      lbl.title = u;
      const sendBtn = el("button", "background:#8B5CF6;color:#fff;border:none;border-radius:6px;padding:2px 8px;font-size:10px;font-weight:700;cursor:pointer;flex-shrink:0;", "Chuyển S2T");
      sendBtn.type = "button";
      sendBtn.addEventListener("click", () => {
        window.open(`${s2tServer}/?import_url=${encodeURIComponent(u)}&title=${encodeURIComponent(document.title)}`, "_blank");
      });
      row.append(lbl, sendBtn);
      streamsList.appendChild(row);
    });
  }

  function updateBadgeAndVisibility() {
    const show = isCallOrVideoHost || detectedStreams.length > 0 || isTabRecording;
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

  fab.addEventListener("click", () => {
    panel.style.display = panel.style.display === "none" ? "block" : "none";
    if (panel.style.display === "block") renderLiveLines();
    scanDomMedia();
  });

  langToggle.addEventListener("click", () => {
    activeLang = activeLang === "auto" ? "vi" : activeLang === "vi" ? "en" : "auto";
    langToggle.textContent = activeLang === "auto" && detectedLang ? `AUTO · ${detectedLang.toUpperCase()}` : activeLang.toUpperCase();
    chrome.runtime.sendMessage({ type: "S2T_SET_LIVE_LANG", lang: activeLang }, () => {});
  });

  mediaBtn.addEventListener("click", () => {
    mediaExpanded = !mediaExpanded;
    streamsWrap.style.display = mediaExpanded ? "block" : "none";
  });

  recBtn.addEventListener("click", () => {
    if (isTabRecording) {
      statusLbl.textContent = "Đang lưu vào DB S2T...";
      chrome.runtime.sendMessage({ type: "S2T_STOP_TAB_LIVE", saveToDb: true }, (res) => {
        setRecButtonState(false);
        statusLbl.textContent = res?.savedId ? `Đã lưu #${res.savedId}` : "Đã dừng";
      });
    } else {
      statusLbl.textContent = "Đang kết nối âm thanh tab...";
      startedAt = Date.now();
      chrome.runtime.sendMessage(
        { type: "S2T_START_TAB_LIVE", server: s2tServer, lang: activeLang, title: document.title.slice(0, 70) },
        (res) => {
          if (res?.ok) {
            setRecButtonState(true);
            renderLiveLines();
          } else {
            statusLbl.textContent = "Hãy bấm icon S2T trên thanh Chrome";
          }
        }
      );
    }
  });

  fwdBtn.addEventListener("click", () => {
    window.open(`${s2tServer}/?import_url=${encodeURIComponent(location.href)}&title=${encodeURIComponent(document.title)}`, "_blank");
  });

  closeBtn.addEventListener("click", () => {
    if (isTabRecording) {
      statusLbl.textContent = "Đang lưu vào DB S2T...";
      chrome.runtime.sendMessage({ type: "S2T_STOP_TAB_LIVE", saveToDb: true }, (res) => {
        setRecButtonState(false);
        panel.style.display = "none";
        if (res?.savedId) {
          window.open(`${s2tServer}/audio/${res.savedId}`, "_blank");
        }
      });
    } else {
      panel.style.display = "none";
    }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "S2T_PING") {
      sendResponse({ ok: true });
      return true;
    }
    if (msg?.type === "S2T_OPEN_TRANSCRIPT") {
      host.style.display = "block";
      fab.style.display = "inline-flex";
      panel.style.display = "block";
      if (msg.title) hdrTitle.textContent = `S2T Cửa sổ nổi · ${String(msg.title).slice(0, 36)}`;
      if (msg.recording) {
        startedAt = Date.now();
        setRecButtonState(true);
      }
      renderLiveLines();
      scanDomMedia();
      sendResponse({ ok: true, opened: true });
      return true;
    }
    if (msg?.type === "S2T_APPEND_LINE") {
      const line = msg.line || { start: msg.start || 0, end: (msg.start || 0) + 3, speaker: msg.speaker || "Người nói 1", text: msg.text || "" };
      if (line.text) {
        host.style.display = "block";
        fab.style.display = "inline-flex";
        panel.style.display = "block";
        liveLines.push(line);
        if (line.detected_language) {
          detectedLang = String(line.detected_language);
          if (activeLang === "auto") langToggle.textContent = `AUTO · ${detectedLang.toUpperCase()}`;
        }
        statusLbl.textContent = line.latency_ms ? `${line.latency_ms}ms · ${liveLines.length} dòng` : `${liveLines.length} dòng`;
        renderLiveLines();
      }
      sendResponse({ ok: true, count: liveLines.length });
      return true;
    }
    if (msg?.type === "S2T_LIVE_STATUS") {
      if (msg.status === "recording") setRecButtonState(true);
      if (msg.status === "stopped") setRecButtonState(false);
      if (msg.message) statusLbl.textContent = msg.message;
      sendResponse({ ok: true });
      return true;
    }
    if (msg?.type === "S2T_MEDIA_DETECTED" && Array.isArray(msg.streams)) {
      detectedStreams = Array.from(new Set([...msg.streams, ...detectedStreams])).slice(0, 20);
      updateBadgeAndVisibility();
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });

  try {
    chrome.runtime.sendMessage({ type: "S2T_GET_STREAMS" }, (res) => {
      if (res?.streams?.length) {
        detectedStreams = Array.from(new Set([...res.streams, ...detectedStreams])).slice(0, 20);
      }
      if (res?.liveActive) setRecButtonState(true);
      scanDomMedia();
    });
  } catch {
    scanDomMedia();
  }

  let scanTimer = null;
  const obs = new MutationObserver((muts) => {
    const external = muts.some((m) => !host.contains(m.target));
    if (!external) return;
    if (scanTimer) clearTimeout(scanTimer);
    scanTimer = setTimeout(() => scanDomMedia(), 800);
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });
})();
