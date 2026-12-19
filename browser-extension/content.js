(() => {
  if (window.__s2tExtInjected) return;
  window.__s2tExtInjected = true;

  const CALL_HOSTS = ["meet.google.com", "discord.com", "zoom.us", "teams.microsoft.com", "youtube.com", "www.youtube.com"];
  const isCallOrVideoHost = CALL_HOSTS.some((h) => location.hostname.includes(h));
  let detectedStreams = [];
  let s2tServer = "http://127.0.0.1:8000";
  let liveLines = [];
  let recognition = null;
  let listening = false;
  let startedAt = Date.now();

  try {
    chrome.storage?.local?.get(["s2tServer"], (d) => {
      if (d?.s2tServer) s2tServer = d.s2tServer.replace(/\/$/, "");
    });
  } catch {}

  function scanDomMedia() {
    const found = new Set(detectedStreams);
    document.querySelectorAll("video, audio, source").forEach((el) => {
      const src = el.currentSrc || el.getAttribute("src") || "";
      if (src && (src.startsWith("http") || src.startsWith("blob:"))) {
        found.add(src);
      }
    });
    detectedStreams = Array.from(found).slice(0, 20);
    updateBadgeAndVisibility();
  }

  // Create floating S2T icon + expandable panel
  const host = document.createElement("div");
  host.id = "s2t-floating-root";
  host.style.cssText = "position:fixed;bottom:22px;right:22px;z-index:2147483647;font-family:system-ui,-apple-system,sans-serif;";

  const fab = document.createElement("button");
  fab.type = "button";
  fab.title = "S2T — Chuyển tiếp media & Transcript Realtime trực tiếp";
  fab.style.cssText = "display:none;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;border:none;cursor:pointer;color:#fff;font-weight:800;font-size:13px;background:linear-gradient(90deg,#06B6D4,#3B82F6,#8B5CF6);box-shadow:0 10px 28px rgba(6,182,212,.42);";
  fab.innerHTML = `<img src="${chrome.runtime.getURL("s2t-logo.png")}" style="width:20px;height:20px;border-radius:50%;background:#fff;padding:1px;" /><span>S2T Live</span><span id="s2t-media-badge" style="background:rgba(15,23,42,.35);padding:1px 7px;border-radius:999px;font-size:11px;">0</span>`;

  const panel = document.createElement("div");
  panel.style.cssText = "display:none;width:380px;max-width:92vw;border-radius:16px;overflow:hidden;background:#0f172a;color:#f8fafc;border:1px solid rgba(6,182,212,.5);box-shadow:0 20px 50px rgba(0,0,0,.6);margin-bottom:10px;";
  panel.innerHTML = `
    <div style="background:linear-gradient(90deg,#06B6D4,#3B82F6,#8B5CF6);padding:10px 14px;display:flex;align-items:center;justify-content:space-between;">
      <div style="font-weight:800;font-size:13px;">S2T — Transcript Nổi &amp; Chuyển tiếp</div>
      <button id="s2t-panel-close" style="background:rgba(15,23,42,.35);color:#fff;border:none;border-radius:8px;padding:3px 9px;cursor:pointer;font-size:12px;font-weight:700;">Đóng</button>
    </div>
    <div style="padding:10px 12px;display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid #1e293b;">
      <select id="s2t-lang-sel" style="background:#1e293b;color:#fff;border:1px solid #334155;border-radius:8px;padding:4px 8px;font-size:12px;">
        <option value="vi-VN">Tiếng Việt</option>
        <option value="en-US">English</option>
      </select>
      <button id="s2t-rec-toggle" style="flex:1;background:#06B6D4;color:#020617;border:none;border-radius:8px;padding:6px 10px;font-weight:800;font-size:12px;cursor:pointer;">🎙 Bật Transcript Realtime</button>
      <button id="s2t-forward-btn" style="background:#3B82F6;color:#fff;border:none;border-radius:8px;padding:6px 10px;font-weight:700;font-size:12px;cursor:pointer;">↗ Mở S2T</button>
    </div>
    <div id="s2t-live-box" style="height:170px;overflow-y:auto;padding:10px 12px;font-size:13px;line-height:1.5;">
      <div style="color:#94a3b8;font-size:12px;">Bấm <b>Bật Transcript Realtime</b> để hiển thị lời thoại trực tiếp ngay trong cuộc gọi Meet/Discord hoặc khi xem phim/YouTube.</div>
    </div>
    <div id="s2t-streams-wrap" style="padding:8px 12px;background:#020617;border-top:1px solid #1e293b;max-height:110px;overflow-y:auto;">
      <div style="font-size:11px;font-weight:700;color:#22d3ee;margin-bottom:4px;">📡 Nguồn m3u8 / Audio / Video phát hiện tự động:</div>
      <div id="s2t-streams-list" style="font-size:11px;color:#cbd5e1;">Đang quét nguồn media...</div>
    </div>
  `;

  host.appendChild(panel);
  host.appendChild(fab);
  document.documentElement.appendChild(host);

  function renderStreams() {
    const listEl = panel.querySelector("#s2t-streams-list");
    const badgeEl = fab.querySelector("#s2t-media-badge");
    if (badgeEl) badgeEl.textContent = String(detectedStreams.length);
    if (!listEl) return;
    if (detectedStreams.length === 0) {
      listEl.innerHTML = `<span style="color:#64748b;">Chưa thấy nguồn m3u8/audio — vẫn có thể chép lời trực tiếp cuộc gọi.</span>`;
      return;
    }
    listEl.innerHTML = detectedStreams.slice(0, 5).map((u) => {
      const shortUrl = u.length > 52 ? u.slice(0, 52) + "…" : u;
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${u}">${shortUrl}</span>
        <button data-s2t-url="${u}" class="s2t-send-media" style="background:#8B5CF6;color:#fff;border:none;border-radius:6px;padding:2px 7px;font-size:10px;font-weight:700;cursor:pointer;flex-shrink:0;">Chuyển S2T</button>
      </div>`;
    }).join("");
    listEl.querySelectorAll(".s2t-send-media").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mediaUrl = btn.getAttribute("data-s2t-url") || location.href;
        const target = `${s2tServer}/?import_url=${encodeURIComponent(mediaUrl)}&title=${encodeURIComponent(document.title)}`;
        window.open(target, "_blank");
      });
    });
  }

  function updateBadgeAndVisibility() {
    const show = isCallOrVideoHost || detectedStreams.length > 0;
    fab.style.display = show ? "inline-flex" : "none";
    renderStreams();
  }

  function renderLiveLines(interim = "") {
    const box = panel.querySelector("#s2t-live-box");
    if (!box) return;
    const html = liveLines.slice(-8).map((l) => `<div style="margin-bottom:6px;padding:5px 8px;border-radius:8px;background:#1e293b;border-left:3px solid #06B6D4;"><div style="font-size:10px;color:#38bdf8;font-weight:700;">[${l.start}s] ${l.speaker}</div><div>${l.text}</div></div>`).join("");
    const intHtml = interim ? `<div style="color:#94a3b8;font-style:italic;">🎙 ${interim}...</div>` : "";
    box.innerHTML = html + intHtml || `<div style="color:#94a3b8;font-size:12px;">🎙 Đang lắng nghe cuộc gọi / video...</div>`;
    box.scrollTop = box.scrollHeight;
  }

  function stopRec() {
    try { recognition?.stop(); } catch {}
    recognition = null;
    listening = false;
    const btn = panel.querySelector("#s2t-rec-toggle");
    if (btn) btn.textContent = "🎙 Bật Transcript Realtime";
  }

  function startRec() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      alert("Trình duyệt không hỗ trợ Web Speech API realtime.");
      return;
    }
    stopRec();
    startedAt = Date.now();
    const langSel = panel.querySelector("#s2t-lang-sel");
    const sr = new SR();
    sr.lang = langSel ? langSel.value : "vi-VN";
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
    sr.onend = () => { listening = false; };
    recognition = sr;
    sr.start();
    listening = true;
    const btn = panel.querySelector("#s2t-rec-toggle");
    if (btn) btn.textContent = "⏹ Dừng Transcript";
    renderLiveLines();
  }

  fab.addEventListener("click", () => {
    panel.style.display = panel.style.display === "none" ? "block" : "none";
    scanDomMedia();
  });

  panel.querySelector("#s2t-rec-toggle")?.addEventListener("click", () => {
    if (listening) stopRec(); else startRec();
  });

  panel.querySelector("#s2t-forward-btn")?.addEventListener("click", () => {
    window.open(`${s2tServer}/?import_url=${encodeURIComponent(location.href)}&title=${encodeURIComponent(document.title)}`, "_blank");
  });

  panel.querySelector("#s2t-panel-close")?.addEventListener("click", async () => {
    stopRec();
    panel.style.display = "none";
    if (liveLines.length > 0 && confirm(`Bạn có muốn lưu ${liveLines.length} đoạn lời chép vừa thu vào kho S2T không?`)) {
      try {
        await fetch(`${s2tServer}/api.php?action=save_live_transcript`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
          body: JSON.stringify({
            title: `Extension Live — ${document.title.slice(0, 60)}`,
            transcript: liveLines.map((l) => l.text).join(" "),
            segments: liveLines,
            source_info: `Extension (${location.hostname})`,
          }),
        });
        liveLines = [];
        alert("✅ Đã lưu lời chép trực tiếp vào kho S2T!");
      } catch {
        alert("Không thể kết nối máy chủ S2T tại " + s2tServer);
      }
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

  chrome.runtime.sendMessage({ type: "S2T_GET_STREAMS" }, (res) => {
    if (res?.streams?.length) {
      detectedStreams = Array.from(new Set([...res.streams, ...detectedStreams])).slice(0, 20);
    }
    scanDomMedia();
  });

  const obs = new MutationObserver(() => scanDomMedia());
  obs.observe(document.documentElement, { childList: true, subtree: true });
})();
