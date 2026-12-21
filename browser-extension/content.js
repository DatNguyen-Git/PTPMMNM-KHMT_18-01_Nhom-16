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
  let directMode = false;
  let dualMicEnabled = false;
  let liveTransTarget = ""; // "" | "vi" | "en"
  let activeLang = "auto";
  let detectedLang = "";
  let mediaExpanded = false;
  let lastYtCap = "";
  let startedAt = Date.now();
  let lastStreamsKey = "";

  // Direct Tab + Optional Dual-Stream Mic capture
  let directCtx = null;
  let micCtx = null;
  let tabProc = null;
  let micProc = null;
  let directStream = null;
  let micStream = null;
  let directRec = null;
  let directChunks = [];

  const D_SR = 16000;
  const D_OVERLAP = Math.round(D_SR * 0.35);

  function makeChannelState(speakerKind) {
    return {
      kind: speakerKind, // "tab" | "mic"
      active: false,
      bufs: [],
      samples: 0,
      newSamplesSinceFlush: 0,
      overlap: new Float32Array(0),
      speechSamples: 0,
      silenceBlocks: 0,
      chunkStartAt: Date.now(),
      inFlight: false,
      prompt: "",
      prevTail: "",
      draftText: "",
      shownWords: 0,
      draftSpeaker: speakerKind === "mic" ? "Bạn (Mic)" : "Đối phương",
      draftStart: 0,
    };
  }
  let tabCh = makeChannelState("tab");
  let micCh = makeChannelState("mic");
  let draftAnimTimer = null;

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

  // Active Speaker Name Detector across Google Meet, Discord, Zoom, Teams & YouTube
  function detectActiveSpeakerName() {
    const h = location.hostname;
    try {
      if (h.includes("meet.google.com")) {
        const speaking = document.querySelector('[data-is-speaking="true"] [data-self-name], [class*="speaking"] [data-self-name]');
        if (speaking?.textContent?.trim()) return speaking.textContent.trim().slice(0, 28);
        const names = Array.from(document.querySelectorAll('[data-self-name], .zWGUib, .cS7aqe')).map((n) => (n.textContent || "").trim()).filter(Boolean);
        if (names.length > 0) return names[0].slice(0, 28);
        return "Google Meet";
      }
      if (h.includes("discord.com")) {
        const spk = document.querySelector('[class*="avatarSpeaking"]');
        const tile = spk?.closest('[class*="voiceUser"], [class*="tile"], [class*="participant"]');
        const nm = tile?.querySelector('[class*="username"], [class*="name"], [data-dnd-name]')?.textContent?.trim();
        if (nm) return nm.slice(0, 28);
        return "Discord";
      }
      if (h.includes("zoom.us")) {
        const nm = document.querySelector('.active-speaker-name, .video-avatar__avatar-name')?.textContent?.trim();
        if (nm) return nm.slice(0, 28);
        return "Zoom";
      }
      if (h.includes("teams.microsoft.com")) {
        const nm = document.querySelector('[data-tid="participant-name"]')?.textContent?.trim();
        if (nm) return nm.slice(0, 28);
        return "Teams";
      }
      if (h.includes("youtube.com")) {
        const ch = document.querySelector('#owner #channel-name a, ytd-video-owner-renderer ytd-channel-name a')?.textContent?.trim();
        if (ch) return ch.slice(0, 28);
        return "YouTube";
      }
    } catch {}
    return "Đối phương";
  }

  // Root container (Zero innerHTML — 100% Trusted Types CSP safe!)
  const host = el(
    "div",
    "position:fixed;bottom:22px;right:22px;z-index:2147483647;font-family:Inter,system-ui,-apple-system,sans-serif;"
  );
  host.id = "s2t-floating-root";

  const fab = el(
    "button",
    "display:none;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;border:1px solid rgba(34,211,238,.45);cursor:pointer;color:#fff;font-weight:800;font-size:13px;background:linear-gradient(90deg,#06B6D4,#3B82F6,#8B5CF6);box-shadow:0 10px 28px rgba(6,182,212,.45);"
  );
  fab.type = "button";
  fab.title = "S2T v7.0 — Cửa sổ nổi Realtime, Dual-Stream & Bắt m3u8/Audio";

  const logoImg = el("img", "width:20px;height:20px;border-radius:50%;background:#fff;padding:1px;");
  logoImg.src = chrome.runtime.getURL("s2t-logo.png");
  logoImg.alt = "S2T";
  const fabLabel = el("span", "", "S2T Live");
  const badgeEl = el("span", "background:rgba(15,23,42,.42);padding:1px 7px;border-radius:999px;font-size:11px;", "0");
  badgeEl.id = "s2t-media-badge";
  fab.append(logoImg, fabLabel, badgeEl);

  // S2T v7.0 Floating Panel (exact S2T Document PiP dark-glass card UI)
  const panel = el(
    "div",
    "display:none;width:460px;max-width:95vw;border-radius:16px;overflow:hidden;background:#070b14;color:#f8fafc;border:1px solid rgba(34,211,238,.36);box-shadow:0 24px 60px rgba(0,0,0,.78);margin-bottom:10px;"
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

  // Studio Sub-bar: AUTO | Thu âm Tab | + Mic (Bạn) | Dịch | Media (N) | Mở S2T
  const bar = el(
    "div",
    "padding:8px 12px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;background:#0b1120;border-bottom:1px solid #1e293b;"
  );
  const leftControls = el("div", "display:flex;flex-wrap:wrap;align-items:center;gap:6px;");
  const langToggle = el(
    "button",
    "background:#111827;color:#38bdf8;border:1px solid rgba(34,211,238,.35);border-radius:8px;padding:4px 8px;font-size:11px;font-weight:800;cursor:pointer;",
    "AUTO"
  );
  langToggle.type = "button";
  langToggle.title = "Ngôn ngữ nhận dạng (AUTO / VI / EN)";

  const recBtn = el(
    "button",
    "background:#06B6D4;color:#020617;border:none;border-radius:8px;padding:5px 10px;font-weight:800;font-size:11px;cursor:pointer;",
    "Thu âm Tab"
  );
  recBtn.type = "button";

  const micToggle = el(
    "button",
    "background:#111827;color:#cbd5e1;border:1px solid #334155;border-radius:8px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;",
    "+ Mic (Bạn)"
  );
  micToggle.type = "button";
  micToggle.title = "Dual-Stream: Bật thêm Micro để tách riêng giọng Bạn (tím) vs Đối phương (cyan)";

  const transToggle = el(
    "button",
    "background:#111827;color:#cbd5e1;border:1px solid #334155;border-radius:8px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;",
    "Dịch: Tắt"
  );
  transToggle.type = "button";
  transToggle.title = "Dịch song ngữ realtime bằng 9Router (j): Tắt -> VI -> EN";

  leftControls.append(langToggle, recBtn, micToggle, transToggle);

  const rightControls = el("div", "display:flex;align-items:center;gap:6px;");
  const mediaBtn = el(
    "button",
    "background:#111827;color:#cbd5e1;border:1px solid #334155;border-radius:8px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;",
    "Media (0)"
  );
  mediaBtn.type = "button";
  const fwdBtn = el(
    "button",
    "background:rgba(59,130,246,.2);color:#93c5fd;border:1px solid rgba(59,130,246,.4);border-radius:8px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;",
    "Mở S2T"
  );
  fwdBtn.type = "button";
  rightControls.append(mediaBtn, fwdBtn);
  bar.append(leftControls, rightControls);

  // Status strip
  const statusStrip = el(
    "div",
    "padding:5px 12px;background:#080e1c;border-bottom:1px solid #1e293b;font-size:11px;color:#94a3b8;display:flex;align-items:center;justify-content:space-between;"
  );
  const statusLbl = el("span", "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;", "Sẵn sàng · Tự nhận tên người nói & ngôn ngữ");
  statusStrip.appendChild(statusLbl);

  // Collapsible detected m3u8/audio streams drawer
  const streamsWrap = el(
    "div",
    "display:none;padding:8px 12px;background:#050914;border-bottom:1px solid #1e293b;max-height:110px;overflow-y:auto;"
  );
  const streamsList = el("div", "font-size:11px;color:#cbd5e1;", "Chưa phát hiện nguồn m3u8/audio.");
  streamsWrap.appendChild(streamsList);

  // Scrolling Segment Card Feed
  const liveBox = el(
    "div",
    "height:310px;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px;background:#070b14;"
  );

  // Footer
  const footer = el(
    "div",
    "padding:8px 14px;background:#050914;border-top:1px solid #1e293b;display:flex;align-items:center;justify-content:space-between;font-size:11px;"
  );
  const footerLeft = el("span", "color:#94a3b8;", "Zipformer-VI ~120ms · Dual-Stream Mic + Tab");
  const footerRight = el("span", "color:#22d3ee;font-weight:800;", "S2T v7.3");
  footer.append(footerLeft, footerRight);

  panel.append(hdr, bar, statusStrip, streamsWrap, liveBox, footer);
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
    } else {
      recBtn.textContent = "Thu âm Tab";
      recBtn.style.background = "#06B6D4";
      recBtn.style.color = "#020617";
      statusDot.style.background = "#ffffff";
    }
  }

  function renderLiveLines() {
    liveBox.replaceChildren();
    const activeDrafts = [tabCh, micCh].filter((c) => (c.draftText || "").trim().length > 0);
    if (liveLines.length === 0 && activeDrafts.length === 0) {
      const emptyCard = el(
        "div",
        "padding:14px;border-radius:12px;background:#0e1526;border:1px solid #1e293b;color:#94a3b8;font-size:13px;line-height:1.5;",
        isTabRecording
          ? "Đang thu âm trực tiếp từ tab hiện tại (16kHz). Chữ sẽ in trực tiếp từng từ kiểu phụ đề YouTube và tự ghép thành câu..."
          : "Bấm 'Thu âm Tab' để bắt thẳng âm thanh YouTube / Meet / Discord. Bật thêm '+ Mic (Bạn)' khi họp để tự tách giọng Bạn vs Đối phương."
      );
      liveBox.appendChild(emptyCard);
      return;
    }

    liveLines.slice(-45).forEach((l, idx, arr) => {
      const isLast = idx === arr.length - 1 && activeDrafts.length === 0;
      const isMe = l.channel === "mic";
      const card = el(
        "div",
        `padding:11px 13px;border-radius:12px;transition:all .2s ease;background:${
          isLast ? (isMe ? "rgba(46,16,101,.65)" : "rgba(8,32,50,.92)") : "#0e1526"
        };border:1px solid ${
          isLast ? (isMe ? "#a78bfa" : "#22d3ee") : "#1e293b"
        };${isLast ? "box-shadow:0 0 18px rgba(34,211,238,.14);" : ""}`
      );
      const topRow = el("div", "display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;");
      const spkPill = el(
        "span",
        `display:inline-flex;align-items:center;gap:6px;padding:2px 9px;border-radius:999px;background:${
          isMe ? "rgba(139,92,246,.2)" : "rgba(6,182,212,.14)"
        };border:1px solid ${
          isMe ? "rgba(167,139,250,.48)" : "rgba(34,211,238,.38)"
        };color:${isMe ? "#c4b5fd" : "#22d3ee"};font-size:11px;font-weight:700;`,
        `• ${l.speaker || (isMe ? "Bạn (Mic)" : "Người nói 1")}`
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

      if (l.translation) {
        const trEl = el(
          "div",
          "margin-top:6px;padding-top:6px;border-top:1px solid rgba(51,65,85,.65);font-size:13px;line-height:1.45;color:#c4b5fd;",
          l.translation
        );
        card.appendChild(trEl);
      }
      liveBox.appendChild(card);
    });

    // Live YouTube-style word-by-word Draft Card (uncommitted words with cyan cursor)
    activeDrafts.forEach((ch) => {
      const words = ch.draftText.trim().split(/\s+/);
      const visCount = Math.max(1, Math.min(words.length, ch.shownWords || words.length));
      const visibleStr = words.slice(0, visCount).join(" ");
      const isMe = ch.kind === "mic";
      const dCard = el(
        "div",
        `padding:11px 13px;border-radius:12px;background:${
          isMe ? "rgba(46,16,101,.62)" : "rgba(8,32,50,.94)"
        };border:1px dashed ${isMe ? "#a78bfa" : "#22d3ee"};box-shadow:0 0 18px rgba(34,211,238,.18);`
      );
      const topRow = el("div", "display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;");
      const spkPill = el(
        "span",
        `display:inline-flex;align-items:center;gap:6px;padding:2px 9px;border-radius:999px;background:${
          isMe ? "rgba(139,92,246,.22)" : "rgba(6,182,212,.18)"
        };border:1px solid ${isMe ? "#a78bfa" : "#22d3ee"};color:${isMe ? "#e9d5ff" : "#67e8f9"};font-size:11px;font-weight:700;`,
        `• ${ch.draftSpeaker} · Đang nói`
      );
      const tsText = el("span", "font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#38bdf8;", `${fmtSec(ch.draftStart)} - live`);
      topRow.append(spkPill, tsText);

      const body = el("div", "font-size:14.5px;line-height:1.52;color:#ffffff;font-weight:500;");
      body.appendChild(document.createTextNode(visibleStr + " "));
      body.appendChild(el("span", "display:inline-block;width:7px;height:14px;background:#22d3ee;vertical-align:middle;border-radius:2px;opacity:.9;"));
      dCard.append(topRow, body);
      liveBox.appendChild(dCard);
    });

    liveBox.scrollTop = liveBox.scrollHeight;
  }

  function stepWordStreamAnimation() {
    let needMore = false;
    for (const ch of [tabCh, micCh]) {
      const total = ch.draftText ? ch.draftText.trim().split(/\s+/).length : 0;
      if (total > 0 && ch.shownWords < total) {
        ch.shownWords += 1;
        needMore = true;
      }
    }
    if (needMore) {
      renderLiveLines();
    } else if (draftAnimTimer) {
      clearInterval(draftAnimTimer);
      draftAnimTimer = null;
    }
  }

  function kickWordAnimation(ch, newText) {
    const clean = (newText || "").trim();
    const prevWords = ch.draftText ? ch.draftText.trim().split(/\s+/) : [];
    const nextWords = clean ? clean.split(/\s+/) : [];
    // Keep already-revealed prefix words intact; animate ONLY newly arrived words word-by-word!
    let common = 0;
    while (common < prevWords.length && common < nextWords.length && prevWords[common].toLowerCase() === nextWords[common].toLowerCase()) {
      common++;
    }
    ch.draftText = clean;
    ch.shownWords = Math.min(nextWords.length, Math.max(common, ch.shownWords > 0 ? Math.min(ch.shownWords, common) : 0));
    if (ch.shownWords < nextWords.length) ch.shownWords = Math.min(nextWords.length, ch.shownWords + 1);
    renderLiveLines();
    if (!draftAnimTimer && ch.shownWords < nextWords.length) {
      draftAnimTimer = setInterval(stepWordStreamAnimation, 55);
    }
  }

  function commitDraftAsSentence(ch, finalSentence, capStart, capEnd, spkName, detLang, latMs) {
    const clean = (finalSentence || "").trim();
    ch.draftText = "";
    ch.shownWords = 0;
    if (!clean) {
      renderLiveLines();
      return;
    }
    ch.prompt = (ch.prompt + " " + clean).trim().slice(-180);
    ch.prevTail = clean.split(/\s+/).slice(-8).join(" ");
    const line = {
      start: capStart,
      end: capEnd,
      speaker: spkName,
      channel: ch.kind,
      text: clean,
      detected_language: detLang || "",
      latency_ms: latMs || 0,
    };
    liveLines.push(line);
    statusLbl.textContent = `${latMs ? latMs + "ms · " : ""}${liveLines.length} câu · ${spkName}`;
    renderLiveLines();
    maybeTranslateLine(line);
  }

  function maybeTranslateLine(lineObj) {
    if (!liveTransTarget || !lineObj?.text) return;
    chrome.runtime.sendMessage(
      { type: "S2T_LIVE_TRANSLATE", server: s2tServer, text: lineObj.text, target_lang: liveTransTarget },
      (res) => {
        const tr = String(res?.translated_text || "").trim();
        if (res?.ok && tr && tr !== lineObj.text) {
          lineObj.translation = tr;
          renderLiveLines();
        }
      }
    );
  }

  // YouTube CC instant supplement when CC is enabled
  setInterval(() => {
    if (!isTabRecording) return;
    const ytNodes = document.querySelectorAll(".ytp-caption-segment");
    if (ytNodes.length > 0) {
      const cap = Array.from(ytNodes).map((n) => (n.textContent || "").trim()).filter(Boolean).join(" ").trim();
      if (cap && cap !== lastYtCap) {
        lastYtCap = cap;
        const sec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
        const ln = { start: Math.max(0, sec - 2), end: sec, speaker: `${detectActiveSpeakerName()} (CC)`, channel: "tab", text: cap };
        liveLines.push(ln);
        renderLiveLines();
        maybeTranslateLine(ln);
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
      if (src && (src.startsWith("http") || src.startsWith("blob:"))) found.add(src);
    });
    detectedStreams = Array.from(found).slice(0, 20);
    updateBadgeAndVisibility();
  }

  // 16kHz PCM16 WAV helpers
  function dDownsample(f32, inRate) {
    if (inRate === D_SR) return new Float32Array(f32);
    const ratio = inRate / D_SR;
    const len = Math.max(1, Math.round(f32.length / ratio));
    const out = new Float32Array(len);
    let pos = 0;
    for (let i = 0; i < len; i++) {
      const next = Math.min(f32.length, Math.round((i + 1) * ratio));
      let s = 0, c = 0;
      for (let j = pos; j < next; j++) { s += f32[j]; c++; }
      out[i] = c > 0 ? s / c : 0;
      pos = next;
    }
    return out;
  }

  function dEncodeWavB64(samples) {
    const buf = new ArrayBuffer(44 + samples.length * 2);
    const v = new DataView(buf);
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true);
    ws(8, "WAVE"); ws(12, "fmt "); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, D_SR, true); v.setUint32(28, D_SR * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    ws(36, "data"); v.setUint32(40, samples.length * 2, true);
    let off = 44;
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      off += 2;
    }
    const bytes = new Uint8Array(buf);
    let bin = "";
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  function flushChannel(ch, forceCommit = false) {
    if (ch.inFlight || !ch.active) return;
    if (ch.samples < D_SR * 0.6 || ch.speechSamples < D_SR * 0.14) {
      if (forceCommit && ch.draftText) {
        const nowSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        commitDraftAsSentence(ch, ch.draftText, ch.draftStart, nowSec, ch.draftSpeaker, detectedLang, 0);
      }
      if (ch.samples >= D_SR * 4.5) {
        ch.bufs = []; ch.samples = 0; ch.newSamplesSinceFlush = 0; ch.speechSamples = 0; ch.silenceBlocks = 0; ch.chunkStartAt = Date.now();
      }
      return;
    }

    const capEnd = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    const capStart = Math.max(0, Math.min(capEnd - 1, Math.round((ch.chunkStartAt - startedAt) / 1000)));
    const spkName = ch.kind === "mic" ? "Bạn (Mic)" : detectActiveSpeakerName();
    ch.draftSpeaker = spkName;
    if (!ch.draftText) ch.draftStart = capStart;

    const fresh = new Float32Array(ch.samples);
    let p = 0;
    for (const a of ch.bufs) { fresh.set(a, p); p += a.length; }
    const combined = new Float32Array(ch.overlap.length + fresh.length);
    combined.set(ch.overlap, 0);
    combined.set(fresh, ch.overlap.length);

    const durSec = ch.samples / D_SR;
    const isPause = ch.silenceBlocks >= 6;
    const shouldCommitWindow = forceCommit || isPause || durSec >= 5.0;
    ch.newSamplesSinceFlush = 0;

    if (shouldCommitWindow) {
      ch.overlap = fresh.length > D_OVERLAP ? fresh.slice(fresh.length - D_OVERLAP) : fresh;
      ch.bufs = []; ch.samples = 0; ch.speechSamples = 0; ch.silenceBlocks = 0; ch.chunkStartAt = Date.now();
    }

    ch.inFlight = true;
    const wavB64 = dEncodeWavB64(combined);
    const sendLang = activeLang === "auto" && detectedLang ? detectedLang : activeLang;
    chrome.runtime.sendMessage(
      { type: "S2T_LIVE_CHUNK", server: s2tServer, wavB64, language: sendLang, prompt: ch.prompt, prev_tail: ch.prevTail },
      (json) => {
        ch.inFlight = false;
        const txt = String(json?.text || "").trim();
        if (json?.ok && txt && !txt.includes("đã được nhận dạng thành công")) {
          if (json.detected_language) {
            detectedLang = String(json.detected_language);
            if (activeLang === "auto") langToggle.textContent = `AUTO · ${detectedLang.toUpperCase()}`;
          }
          const wordCount = txt.split(/\s+/).length;
          const endsSentence = /[.?!…]$/.test(txt);
          if (shouldCommitWindow || (endsSentence && wordCount >= 5) || wordCount >= 18) {
            if (!shouldCommitWindow) {
              ch.overlap = fresh.length > D_OVERLAP ? fresh.slice(fresh.length - D_OVERLAP) : fresh;
              ch.bufs = []; ch.samples = 0; ch.speechSamples = 0; ch.silenceBlocks = 0; ch.chunkStartAt = Date.now();
            }
            commitDraftAsSentence(ch, txt, ch.draftStart || capStart, capEnd, spkName, json.detected_language, json.latency_ms);
          } else {
            statusLbl.textContent = `${json.latency_ms ? json.latency_ms + "ms · " : ""}Đang in từng chữ (${spkName})...`;
            kickWordAnimation(ch, txt);
          }
        }
        if (ch.active && ch.newSamplesSinceFlush >= D_SR * 0.9 && ch.speechSamples >= D_SR * 0.14) {
          flushChannel(ch, false);
        }
      }
    );
  }

  function attachProcessorToStream(ctx, stream, ch) {
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const silent = ctx.createGain();
    silent.gain.value = 0;
    src.connect(proc);
    proc.connect(silent);
    silent.connect(ctx.destination);
    const inRate = ctx.sampleRate || 48000;
    const vadThresh = ch.kind === "mic" ? 0.003 : 0.0055;
    proc.onaudioprocess = (ev) => {
      if (!ch.active) return;
      const inp = ev.inputBuffer.getChannelData(0);
      let sq = 0;
      for (let i = 0; i < inp.length; i++) sq += inp[i] * inp[i];
      const rms = Math.sqrt(sq / inp.length);
      const ds = dDownsample(inp, inRate);
      if (ch.samples === 0) ch.chunkStartAt = Date.now();
      ch.bufs.push(ds);
      ch.samples += ds.length;
      ch.newSamplesSinceFlush += ds.length;
      if (rms >= vadThresh) { ch.speechSamples += ds.length; ch.silenceBlocks = 0; }
      else { ch.silenceBlocks++; }
      if (ch.samples > D_SR * 7.0 && ch.bufs.length > 4) {
        const drop = ch.bufs.shift();
        ch.samples -= drop.length;
      }
      const dur = ch.samples / D_SR;
      const shouldUpdate = ch.newSamplesSinceFlush >= D_SR * 0.9 && ch.speechSamples >= D_SR * 0.14;
      const shouldCommit = (dur >= 1.4 && ch.silenceBlocks >= 6 && ch.speechSamples > 0) || dur >= 5.0;
      if (!ch.inFlight && (shouldCommit || shouldUpdate)) {
        flushChannel(ch, shouldCommit);
      }
    };
    return { src, proc };
  }

  async function startMicChannel() {
    if (micCh.active && micStream) return true;
    if (!navigator.mediaDevices?.getUserMedia) {
      statusLbl.textContent = "Trình duyệt không hỗ trợ thu Micro trên trang này.";
      return false;
    }
    try {
      const mStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      micStream = mStream;
      micCh = makeChannelState("mic");
      micCh.active = true;
      if (!isTabRecording) startedAt = Date.now();
      micCh.chunkStartAt = Date.now();
      micCtx = new AudioContext();
      if (micCtx.state === "suspended") {
        try { await micCtx.resume(); } catch {}
      }
      const attached = attachProcessorToStream(micCtx, mStream, micCh);
      micProc = attached.proc;
      dualMicEnabled = true;
      updateMicPill();
      statusLbl.textContent = isTabRecording
        ? `Dual-Stream đang bật: ${detectActiveSpeakerName()} + Bạn (Mic)`
        : "Đang nghe trực tiếp Mic (Bạn) · 16kHz...";
      renderLiveLines();
      return true;
    } catch (err) {
      dualMicEnabled = false;
      updateMicPill();
      statusLbl.textContent = `Không bật được Mic: ${err?.name === "NotAllowedError" ? "Bạn chưa cấp quyền Micro" : (err?.message || "Lỗi thiết bị")}`;
      return false;
    }
  }

  async function stopMicChannel() {
    const endNow = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    if ((micCh.draftText || "").trim()) {
      commitDraftAsSentence(micCh, micCh.draftText, micCh.draftStart || Math.max(0, endNow - 2), endNow, "Bạn (Mic)", detectedLang, 0);
    }
    micCh.active = false;
    if (micProc) { try { micProc.disconnect(); } catch {} micProc = null; }
    if (micCtx) { try { await micCtx.close(); } catch {} micCtx = null; }
    if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
    dualMicEnabled = false;
    updateMicPill();
  }

  async function startDirectMediaCapture() {
    let stream = null;
    const mediaNodes = Array.from(document.querySelectorAll("video, audio"));
    const playingNode = mediaNodes.find((n) => !n.paused && !n.ended && n.readyState >= 2) || mediaNodes.find((n) => n.readyState >= 1);
    if (playingNode && typeof (playingNode.captureStream || playingNode.mozCaptureStream) === "function") {
      try {
        const cap = playingNode.captureStream ? playingNode.captureStream() : playingNode.mozCaptureStream();
        const aTracks = cap.getAudioTracks();
        if (aTracks.length > 0) stream = new MediaStream(aTracks);
      } catch {}
    }
    if (!stream && navigator.mediaDevices?.getDisplayMedia) {
      try {
        const disp = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
        const aTracks = disp.getAudioTracks();
        if (aTracks.length > 0) {
          stream = new MediaStream(aTracks);
          disp.getVideoTracks().forEach((t) => t.stop());
        } else {
          disp.getTracks().forEach((t) => t.stop());
        }
      } catch {}
    }
    if (!stream) return false;

    directStream = stream;
    directMode = true;
    directChunks = [];
    tabCh = makeChannelState("tab");
    tabCh.active = true;
    startedAt = Date.now();
    tabCh.chunkStartAt = startedAt;

    directCtx = new AudioContext();
    if (directCtx.state === "suspended") {
      try { await directCtx.resume(); } catch {}
    }
    const mixDest = directCtx.createMediaStreamDestination();
    const tabAttached = attachProcessorToStream(directCtx, stream, tabCh);
    tabProc = tabAttached.proc;
    tabAttached.src.connect(mixDest);

    // If user enabled + Mic (Bạn), ensure live mic channel is running too!
    if (dualMicEnabled && !micCh.active) {
      await startMicChannel();
    }

    try {
      directRec = new MediaRecorder(mixDest.stream, { mimeType: "audio/webm" });
      directRec.ondataavailable = (e) => { if (e.data.size > 0) directChunks.push(e.data); };
      directRec.start(1000);
    } catch {}

    setRecButtonState(true);
    statusLbl.textContent = dualMicEnabled
      ? `Dual-Stream: ${detectActiveSpeakerName()} + Bạn (Mic)`
      : `Đang nghe trực tiếp: ${detectActiveSpeakerName()} (16kHz)`;
    renderLiveLines();
    return true;
  }

  async function stopDirectMediaCapture(saveToDb) {
    directMode = false;
    tabCh.active = false;
    if (draftAnimTimer) { clearInterval(draftAnimTimer); draftAnimTimer = null; }
    const endNow = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    if ((tabCh.draftText || "").trim()) {
      commitDraftAsSentence(tabCh, tabCh.draftText, tabCh.draftStart || Math.max(0, endNow - 3), endNow, tabCh.draftSpeaker, detectedLang, 0);
    }
    if (micCh.active) {
      await stopMicChannel();
    }
    if (tabProc) { try { tabProc.disconnect(); } catch {} tabProc = null; }
    if (directCtx) { try { await directCtx.close(); } catch {} directCtx = null; }
    let fullBlob = null;
    if (directRec && directRec.state !== "inactive") {
      fullBlob = await new Promise((resolve) => {
        directRec.onstop = () => resolve(new Blob(directChunks, { type: "audio/webm" }));
        try { directRec.stop(); } catch { resolve(null); }
      });
    }
    directRec = null;
    if (directStream) { directStream.getTracks().forEach((t) => t.stop()); directStream = null; }
    setRecButtonState(false);

    if (!saveToDb) return null;
    if (fullBlob && fullBlob.size > 2000) {
      statusLbl.textContent = "Đang tách nhạc nền & chép lại bằng AI chính xác cao...";
      const b64 = await new Promise((resolve) => {
        const rd = new FileReader();
        rd.onloadend = () => resolve(String(rd.result || "").split(",")[1] || "");
        rd.readAsDataURL(fullBlob);
      });
      return await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { type: "S2T_UPLOAD_CALL", server: s2tServer, audioB64: b64, mimeType: "audio/webm", language: activeLang, title: document.title.slice(0, 70), source_info: `Extension v7.8 (${location.hostname}): ${location.href}` },
          (res) => resolve(res?.data?.data?.id || null)
        );
      });
    }
    if (liveLines.length > 0) {
      return await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          {
            type: "S2T_SAVE_TRANSCRIPT",
            server: s2tServer,
            payload: { title: document.title.slice(0, 70), transcript: liveLines.map((l) => l.text).join(" "), segments: liveLines, source_info: `Extension v7.0 (${location.hostname}): ${location.href}` },
          },
          (res) => resolve(res?.data?.data?.id || null)
        );
      });
    }
    return null;
  }

  function updateMicPill() {
    micToggle.style.background = dualMicEnabled ? "rgba(139,92,246,.28)" : "#111827";
    micToggle.style.borderColor = dualMicEnabled ? "#a78bfa" : "#334155";
    micToggle.style.color = dualMicEnabled ? "#e9d5ff" : "#cbd5e1";
    micToggle.textContent = dualMicEnabled ? "Mic: Bật" : "+ Mic (Bạn)";
  }

  fab.addEventListener("click", () => {
    panel.style.display = panel.style.display === "none" ? "block" : "none";
    if (panel.style.display === "block") renderLiveLines();
    scanDomMedia();
  });

  langToggle.addEventListener("click", () => {
    activeLang = activeLang === "auto" ? "vi" : activeLang === "vi" ? "en" : "auto";
    if (activeLang === "auto") detectedLang = "";
    langToggle.textContent = activeLang.toUpperCase();
    chrome.runtime.sendMessage({ type: "S2T_SET_LIVE_LANG", lang: activeLang }, () => {});
  });

  micToggle.addEventListener("click", async () => {
    if (micCh.active) {
      await stopMicChannel();
      statusLbl.textContent = isTabRecording ? `Đã tắt Mic · Tiếp tục thu Tab` : "Đã tắt Mic (Bạn)";
    } else {
      statusLbl.textContent = "Đang xin quyền & bật Mic (Bạn)...";
      await startMicChannel();
    }
  });

  transToggle.addEventListener("click", () => {
    liveTransTarget = liveTransTarget === "" ? "vi" : liveTransTarget === "vi" ? "en" : "";
    transToggle.textContent = liveTransTarget ? `Dịch → ${liveTransTarget.toUpperCase()}` : "Dịch: Tắt";
    transToggle.style.background = liveTransTarget ? "rgba(6,182,212,.22)" : "#111827";
    transToggle.style.borderColor = liveTransTarget ? "#22d3ee" : "#334155";
    transToggle.style.color = liveTransTarget ? "#67e8f9" : "#cbd5e1";
  });

  mediaBtn.addEventListener("click", () => {
    mediaExpanded = !mediaExpanded;
    streamsWrap.style.display = mediaExpanded ? "block" : "none";
  });

  recBtn.addEventListener("click", async () => {
    if (isTabRecording) {
      statusLbl.textContent = "Đang lưu vào DB S2T...";
      if (directMode) {
        const savedId = await stopDirectMediaCapture(true);
        statusLbl.textContent = savedId ? `Đã lưu vào DB S2T (#${savedId})` : "Đã dừng";
      } else {
        chrome.runtime.sendMessage({ type: "S2T_STOP_TAB_LIVE", saveToDb: true }, (res) => {
          setRecButtonState(false);
          statusLbl.textContent = res?.savedId ? `Đã lưu vào DB S2T (#${res.savedId})` : "Đã dừng";
        });
      }
    } else {
      statusLbl.textContent = "Đang kết nối âm thanh tab...";
      startedAt = Date.now();
      const okDirect = await startDirectMediaCapture();
      if (okDirect) return;
      chrome.runtime.sendMessage(
        { type: "S2T_START_TAB_LIVE", server: s2tServer, lang: activeLang, title: document.title.slice(0, 70) },
        (res) => {
          if (res?.ok) {
            setRecButtonState(true);
            renderLiveLines();
          } else {
            setRecButtonState(false);
            statusLbl.textContent = "Hãy bấm icon S2T trên thanh Chrome";
          }
        }
      );
    }
  });

  fwdBtn.addEventListener("click", () => {
    window.open(`${s2tServer}/?import_url=${encodeURIComponent(location.href)}&title=${encodeURIComponent(document.title)}`, "_blank");
  });

  closeBtn.addEventListener("click", async () => {
    if (isTabRecording || micCh.active) {
      statusLbl.textContent = "Đang lưu vào DB S2T...";
      if (directMode) {
        const savedId = await stopDirectMediaCapture(true);
        panel.style.display = "none";
        if (savedId) window.open(`${s2tServer}/audio/${savedId}`, "_blank");
      } else {
        if (micCh.active) await stopMicChannel();
        if (isTabRecording) {
          chrome.runtime.sendMessage({ type: "S2T_STOP_TAB_LIVE", saveToDb: true }, (res) => {
            setRecButtonState(false);
            panel.style.display = "none";
            if (res?.savedId) window.open(`${s2tServer}/audio/${res.savedId}`, "_blank");
          });
        } else if (liveLines.length > 0) {
          chrome.runtime.sendMessage(
            {
              type: "S2T_SAVE_TRANSCRIPT",
              server: s2tServer,
              payload: { title: `Mic Live — ${document.title.slice(0, 55)}`, transcript: liveLines.map((l) => l.text).join(" "), segments: liveLines, source_info: `Extension Mic v7.3 (${location.hostname})` },
            },
            (res) => {
              panel.style.display = "none";
              if (res?.data?.data?.id) window.open(`${s2tServer}/audio/${res.data.data.id}`, "_blank");
            }
          );
        } else {
          panel.style.display = "none";
        }
      }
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
      const line = msg.line || { start: msg.start || 0, end: (msg.start || 0) + 3, speaker: detectActiveSpeakerName(), channel: "tab", text: msg.text || "" };
      if (!line.speaker || line.speaker === "Người nói 1") line.speaker = detectActiveSpeakerName();
      if (line.text) {
        host.style.display = "block";
        fab.style.display = "inline-flex";
        panel.style.display = "block";
        liveLines.push(line);
        if (line.detected_language) {
          detectedLang = String(line.detected_language);
          if (activeLang === "auto") langToggle.textContent = `AUTO · ${detectedLang.toUpperCase()}`;
        }
        statusLbl.textContent = `${line.latency_ms ? line.latency_ms + "ms · " : ""}${liveLines.length} dòng · ${line.speaker}`;
        renderLiveLines();
        maybeTranslateLine(line);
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
