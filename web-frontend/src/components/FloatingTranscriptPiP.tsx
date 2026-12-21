import { useEffect, useMemo, useRef, useState } from "react";
import { PictureInPicture2, Mic, Square, Save, Trash2, X, Radio } from "lucide-react";

export interface LiveLine {
  start: number;
  end: number;
  speaker?: string;
  text: string;
}

interface FloatingTranscriptPiPProps {
  mode: "playback" | "live";
  title?: string;
  segments?: LiveLine[];
  activeIndex?: number;
  translations?: Record<number, string>;
  onSeek?: (sec: number) => void;
  activeSpeaker?: string;
  activeText?: string;
  activeTranslation?: string;
  onSaved?: () => void;
}

function fmtMMSS(sec: number): string {
  if (!isFinite(sec) || sec < 0) return "00:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function escHtml(s: string): string {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function FloatingTranscriptPiP({
  mode,
  title = "Phiên thu trực tiếp S2T",
  segments = [],
  activeIndex = -1,
  translations = {},
  onSeek,
  activeSpeaker = "",
  activeText = "",
  activeTranslation = "",
  onSaved,
}: FloatingTranscriptPiPProps) {
  const [pipOpen, setPipOpen] = useState(false);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [liveLang, setLiveLang] = useState<"auto" | "vi-VN" | "en-US">("auto");
  const [liveTransTarget, setLiveTransTarget] = useState<"" | "vi" | "en">("");
  const [liveTranslations, setLiveTranslations] = useState<Record<number, string>>({});
  const [listening, setListening] = useState(false);
  const [liveLines, setLiveLines] = useState<LiveLine[]>([]);
  const [interimText, setInterimText] = useState("");
  const [savePromptOpen, setSavePromptOpen] = useState(false);
  const [saveTitle, setSaveTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [tabNotice, setTabNotice] = useState(false);

  const pipWinRef = useRef<Window | null>(null);
  const fallbackListRef = useRef<HTMLDivElement | null>(null);
  const fallbackItemRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const recRef = useRef<any>(null);
  const startedAtRef = useRef<number>(Date.now());
  const linesRef = useRef<LiveLine[]>([]);
  const onSeekRef = useRef(onSeek);
  const lastScrolledIdxRef = useRef<number>(-999);

  useEffect(() => {
    linesRef.current = liveLines;
  }, [liveLines]);

  useEffect(() => {
    onSeekRef.current = onSeek;
  }, [onSeek]);

  const speakerOrder = useMemo(() => {
    const seen: string[] = [];
    for (const s of segments) {
      const sp = s.speaker || "Người nói 1";
      if (!seen.includes(sp)) seen.push(sp);
    }
    return seen;
  }, [segments]);

  useEffect(() => {
    const onVis = () => {
      if (document.hidden && (listening || mode === "playback") && !pipWinRef.current) {
        setTabNotice(true);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [listening, mode]);

  const stopSpeechRecognition = () => {
    try {
      recRef.current?.stop();
    } catch {}
    recRef.current = null;
    setListening(false);
    setInterimText("");
  };

  const startSpeechRecognition = (lang: "auto" | "vi-VN" | "en-US" = liveLang) => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setLiveLines((prev) => [
        ...prev,
        {
          start: Math.round((Date.now() - startedAtRef.current) / 1000),
          end: Math.round((Date.now() - startedAtRef.current) / 1000) + 3,
          speaker: "Hệ thống S2T",
          text: "Trình duyệt chưa bật Web Speech API — dùng Chrome hoặc Edge để nhận dạng giọng nói trực tiếp realtime.",
        },
      ]);
      return;
    }
    stopSpeechRecognition();
    startedAtRef.current = Date.now();
    const sr = new SR();
    sr.lang = lang === "auto" ? "vi-VN" : lang;
    sr.continuous = true;
    sr.interimResults = true;
    sr.onresult = (ev: any) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const txt = String(res[0]?.transcript || "").trim();
        if (res.isFinal && txt) {
          const sec = Math.max(0, Math.round((Date.now() - startedAtRef.current) / 1000));
          setLiveLines((prev) => {
            const nextIdx = prev.length;
            if (liveTransTarget) {
              fetch("/api.php?action=live_translate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ text: txt, target_lang: liveTransTarget }),
              })
                .then((r) => r.json())
                .then((d) => {
                  if (d?.ok && d?.translated_text) {
                    setLiveTranslations((m) => ({ ...m, [nextIdx]: String(d.translated_text) }));
                  }
                })
                .catch(() => {});
            }
            return [...prev, { start: Math.max(0, sec - 3), end: sec, speaker: "Người nói 1", text: txt }];
          });
        } else {
          interim += txt + " ";
        }
      }
      setInterimText(interim.trim());
    };
    sr.onerror = () => setListening(false);
    sr.onend = () => setListening(false);
    recRef.current = sr;
    try {
      sr.start();
      setListening(true);
    } catch {}
  };

  const handleClosePiP = () => {
    stopSpeechRecognition();
    setPipOpen(false);
    setFallbackOpen(false);
    if (pipWinRef.current && !pipWinRef.current.closed) {
      try {
        pipWinRef.current.close();
      } catch {}
    }
    pipWinRef.current = null;
    if (linesRef.current.length > 0) {
      setSaveTitle(`Transcript nổi ${new Date().toLocaleTimeString("vi-VN")}`);
      setSavePromptOpen(true);
    }
  };

  // Sync scrolling line-by-line transcript feed inside Document PiP window
  const renderIntoPiP = () => {
    const win = pipWinRef.current;
    if (!win || win.closed) return;
    const bodyEl = win.document.getElementById("s2t-pip-content");
    if (!bodyEl) return;

    if (mode === "playback") {
      if (segments.length > 0) {
        const html = segments
          .map((seg, idx) => {
            const spk = seg.speaker || "Người nói 1";
            const isFirst = speakerOrder.indexOf(spk) % 2 === 0;
            const isActive = idx === activeIndex;
            const isPast = activeIndex >= 0 && idx < activeIndex;
            const tr = translations[idx] || (isActive ? activeTranslation : "");
            const pillBg = isFirst
              ? "background:rgba(6,182,212,.16);color:#67e8f9;border:1px solid rgba(34,211,238,.38);"
              : "background:rgba(139,92,246,.18);color:#ddd6fe;border:1px solid rgba(167,139,250,.4);";
            const cardStyle = isActive
              ? "background:rgba(8,32,50,.92);border:1px solid #22d3ee;box-shadow:0 0 18px rgba(34,211,238,.16);"
              : `background:#0e1526;border:1px solid #1e293b;opacity:${isPast ? "0.74" : "0.94"};`;
            const liveBadge = isActive
              ? `<span style="display:inline-flex;align-items:center;gap:5px;color:#22d3ee;font-weight:700;font-size:10px;letter-spacing:.02em;"><span style="width:6px;height:6px;border-radius:999px;background:#22d3ee;box-shadow:0 0 8px #22d3ee;"></span>Đang nói</span>`
              : "";
            const trHtml = tr
              ? `<div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(148,163,184,.18);color:#c4b5fd;font-size:12px;line-height:1.45;">${escHtml(tr)}</div>`
              : "";
            return `
              <div class="s2t-line" data-idx="${idx}" data-start="${seg.start}" style="padding:10px 12px;border-radius:12px;margin-bottom:8px;cursor:pointer;transition:all .22s ease;${cardStyle}">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px;">
                  <span style="display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:700;${pillBg}">● ${escHtml(spk)}</span>
                  <div style="display:flex;align-items:center;gap:8px;font-family:ui-monospace,monospace;font-size:10.5px;color:#94a3b8;">
                    <span>${fmtMMSS(seg.start)} – ${fmtMMSS(seg.end)}</span>
                    ${liveBadge}
                  </div>
                </div>
                <div style="font-size:13.5px;line-height:1.55;color:${isActive ? "#ffffff" : "#e2e8f0"};font-weight:${isActive ? "600" : "400"};">${escHtml(seg.text)}</div>
                ${trHtml}
              </div>`;
          })
          .join("");
        bodyEl.innerHTML = html;

        bodyEl.querySelectorAll<HTMLElement>(".s2t-line").forEach((el) => {
          el.ondblclick = () => {
            const sec = Number(el.dataset.start || "0");
            if (isFinite(sec)) onSeekRef.current?.(sec);
          };
        });

        if (activeIndex >= 0 && lastScrolledIdxRef.current !== activeIndex) {
          lastScrolledIdxRef.current = activeIndex;
          const activeEl = bodyEl.querySelector<HTMLElement>(`.s2t-line[data-idx="${activeIndex}"]`);
          activeEl?.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      } else {
        const spk = activeSpeaker
          ? `<div style="font-size:11px;font-weight:700;color:#22d3ee;margin-bottom:4px;">● ${escHtml(activeSpeaker)}</div>`
          : "";
        const txt = escHtml(activeText || "Phát âm thanh hoặc video để lời chép tự động nhảy xuống dòng realtime...");
        const tr = activeTranslation
          ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(148,163,184,.2);color:#c4b5fd;font-size:12.5px;">${escHtml(activeTranslation)}</div>`
          : "";
        bodyEl.innerHTML = `<div style="padding:12px;border-radius:12px;background:rgba(15,23,42,.8);border:1px solid rgba(34,211,238,.4);">${spk}<div style="font-size:14px;line-height:1.55;color:#f8fafc;">${txt}</div>${tr}</div>`;
      }
    } else {
      const items = liveLines
        .map((l, idx) => {
          const isLatest = idx === liveLines.length - 1;
            const cardStyle = isLatest
            ? "background:rgba(8,32,50,.92);border:1px solid #22d3ee;box-shadow:0 0 18px rgba(34,211,238,.14);"
            : "background:#0e1526;border:1px solid #1e293b;opacity:.88;";
          const tr = liveTranslations[idx] || "";
          const trHtml = tr
            ? `<div style="margin-top:6px;padding-top:6px;border-top:1px solid rgba(51,65,85,.65);color:#c4b5fd;font-size:12.5px;line-height:1.45;">${escHtml(tr)}</div>`
            : "";
          return `<div style="margin-bottom:10px;padding:11px 13px;border-radius:12px;${cardStyle}">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <span style="display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;background:rgba(6,182,212,.14);border:1px solid rgba(34,211,238,.38);font-size:11px;color:#22d3ee;font-weight:700;">• ${escHtml(l.speaker || "Người nói 1")}</span>
              <span style="font-family:ui-monospace,monospace;font-size:11px;color:#94a3b8;">${fmtMMSS(l.start)} - ${fmtMMSS(l.end)}</span>
            </div>
            <div style="font-size:14px;line-height:1.5;color:#f8fafc;">${escHtml(l.text)}</div>
            ${trHtml}
          </div>`;
        })
        .join("");
      const interim = interimText
        ? `<div style="padding:11px 13px;border-radius:12px;background:rgba(8,32,50,.94);border:1px dashed #22d3ee;box-shadow:0 0 18px rgba(34,211,238,.18);">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <span style="display:inline-flex;align-items:center;gap:5px;padding:2px 9px;border-radius:999px;background:rgba(6,182,212,.18);border:1px solid #22d3ee;font-size:11px;color:#67e8f9;font-weight:700;">• Người nói 1 · Đang nói</span>
              <span style="font-family:ui-monospace,monospace;font-size:11px;color:#38bdf8;">live</span>
            </div>
            <div style="font-size:14.5px;line-height:1.52;color:#ffffff;font-weight:500;">${escHtml(interimText)} <span style="display:inline-block;width:7px;height:14px;background:#22d3ee;vertical-align:middle;border-radius:2px;"></span></div>
          </div>`
        : "";
      bodyEl.innerHTML =
        items || interim
          ? `${items}${interim}`
          : `<div style="font-size:13px;color:#94a3b8;padding:16px 8px;text-align:center;">Đang lắng nghe cuộc họp / YouTube / phim... Nói hoặc phát âm thanh để dòng thoại tự động nối tiếp theo thời gian thực.</div>`;
      bodyEl.scrollTop = bodyEl.scrollHeight;
    }
  };

  useEffect(() => {
    renderIntoPiP();
  }, [segments, activeIndex, translations, activeSpeaker, activeText, activeTranslation, liveLines, liveTranslations, interimText, mode, pipOpen]);

  useEffect(() => {
    if (!fallbackOpen) return;
    if (mode === "playback" && activeIndex >= 0) {
      fallbackItemRefs.current[activeIndex]?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (mode === "live" && fallbackListRef.current) {
      fallbackListRef.current.scrollTop = fallbackListRef.current.scrollHeight;
    }
  }, [activeIndex, liveLines, interimText, fallbackOpen, mode]);

  const openPiPWindow = async () => {
    setTabNotice(false);
    lastScrolledIdxRef.current = -999;
    const dpip = (window as any).documentPictureInPicture;
    if (dpip && typeof dpip.requestWindow === "function") {
      try {
        const win: Window = await dpip.requestWindow({ width: 480, height: 420 });
        pipWinRef.current = win;
        win.document.title = `S2T Realtime — ${title}`;
        const styleEl = win.document.createElement("style");
        styleEl.textContent = `
          * { box-sizing: border-box; }
          body {
            margin: 0;
            background: radial-gradient(circle at top right, rgba(139,92,246,.16), transparent 48%),
                        radial-gradient(circle at bottom left, rgba(6,182,212,.14), transparent 52%),
                        #070b14;
            color: #f8fafc;
            font-family: Inter, system-ui, -apple-system, sans-serif;
            display: flex;
            flex-direction: column;
            height: 100vh;
            overflow: hidden;
          }
          #s2t-pip-content::-webkit-scrollbar { width: 6px; }
          #s2t-pip-content::-webkit-scrollbar-track { background: transparent; }
          #s2t-pip-content::-webkit-scrollbar-thumb { background: rgba(56,189,248,.35); border-radius: 999px; }
          #s2t-pip-content::-webkit-scrollbar-thumb:hover { background: rgba(139,92,246,.6); }
          .s2t-line:hover { border-color: rgba(34,211,238,.6) !important; opacity: 1 !important; }
        `;
        win.document.head.appendChild(styleEl);
        win.document.body.innerHTML = `
          <div style="background:linear-gradient(90deg,#06b6d4 0%,#3b82f6 52%,#8b5cf6 100%);padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;box-shadow:0 4px 16px rgba(0,0,0,.35);">
            <div style="min-width:0;display:flex;align-items:center;gap:8px;">
              <span style="width:8px;height:8px;border-radius:999px;background:#fff;box-shadow:0 0 10px #fff;flex-shrink:0;"></span>
              <div style="font-weight:800;font-size:13px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">S2T Cửa sổ nổi · ${escHtml(title)}</div>
            </div>
            <button id="s2t-pip-close" style="background:rgba(7,11,20,.42);color:#fff;border:1px solid rgba(255,255,255,.28);border-radius:8px;padding:4px 10px;font-size:11.5px;cursor:pointer;font-weight:700;flex-shrink:0;">Đóng &amp; Lưu</button>
          </div>
          <div id="s2t-pip-content" style="flex:1;overflow-y:auto;padding:12px;background:#070b14;"></div>
          <div style="padding:8px 14px;background:#050914;border-top:1px solid #1e293b;font-size:11px;color:#94a3b8;display:flex;justify-content:space-between;align-items:center;">
            <span>In từng chữ kiểu YouTube · Tự ghép câu</span>
            <span style="color:#22d3ee;font-weight:800;">S2T v7.1</span>
          </div>
        `;
        win.document.getElementById("s2t-pip-close")?.addEventListener("click", () => handleClosePiP());
        win.addEventListener("pagehide", () => {
          stopSpeechRecognition();
          setPipOpen(false);
          pipWinRef.current = null;
          if (linesRef.current.length > 0) {
            setSaveTitle(`Transcript nổi ${new Date().toLocaleTimeString("vi-VN")}`);
            setSavePromptOpen(true);
          }
        });
        setPipOpen(true);
        if (mode === "live") startSpeechRecognition(liveLang);
        window.setTimeout(renderIntoPiP, 60);
        return;
      } catch {
        // Fallback to in-page floating panel
      }
    }
    setFallbackOpen(true);
    if (mode === "live") startSpeechRecognition(liveLang);
  };

  const handleConfirmSave = async () => {
    setSaving(true);
    try {
      const fullText = liveLines.map((l) => l.text).join(" ");
      const res = await fetch("/api.php?action=save_live_transcript", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
        body: JSON.stringify({
          title: saveTitle.trim() || `Transcript nổi ${new Date().toLocaleTimeString("vi-VN")}`,
          transcript: fullText,
          segments: liveLines,
          source_info: "Live PiP Realtime (Họp / YouTube / Phim)",
          duration_sec: Math.max(3, liveLines.length * 4),
        }),
      });
      const json = await res.json();
      if (json.ok) {
        setLiveLines([]);
        setSavePromptOpen(false);
        onSaved?.();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={openPiPWindow}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-gradient-to-r from-cyan-500 via-blue-500 to-violet-500 hover:opacity-95 shadow-sm transition cursor-pointer"
        title="Mở cửa sổ nổi luôn nằm trên cùng khi chuyển sang tab Họp, YouTube hoặc xem Phim"
      >
        <PictureInPicture2 className="w-3.5 h-3.5" />
        <span>{pipOpen || fallbackOpen ? "Đang bật Cửa sổ nổi" : "Cửa sổ nổi Realtime (PiP)"}</span>
      </button>

      {tabNotice && !pipOpen && !fallbackOpen && (
        <div className="fixed top-16 right-4 z-50 bg-slate-900 text-white border border-cyan-500/50 rounded-xl shadow-xl p-3 flex items-center gap-3 max-w-sm">
          <Radio className="w-4 h-4 text-cyan-400 shrink-0" />
          <div className="text-xs">
            <div className="font-bold">Bạn vừa chuyển tab</div>
            <div className="text-slate-300">Bật Cửa sổ nổi PiP để xem lời chép tự động nhảy dòng trên Meet/YouTube/Phim.</div>
          </div>
          <button
            type="button"
            onClick={openPiPWindow}
            className="px-2.5 py-1 rounded-md bg-cyan-500 text-slate-950 font-bold text-xs shrink-0 cursor-pointer"
          >
            Bật nổi
          </button>
          <button type="button" onClick={() => setTabNotice(false)} className="text-slate-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {fallbackOpen && (
        <div
          data-testid="s2t-pip-floating-panel"
          className="fixed bottom-5 right-5 z-50 w-[460px] max-w-[95vw] rounded-2xl overflow-hidden shadow-2xl border border-cyan-400/35 bg-[#070b14] text-slate-100"
        >
          <div className="bg-gradient-to-r from-cyan-500 via-blue-500 to-violet-500 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-extrabold text-white min-w-0">
              <span className="h-2 w-2 rounded-full bg-white shadow-[0_0_8px_#fff] shrink-0" />
              <span className="truncate">S2T Cửa sổ nổi · {title}</span>
            </div>
            <button
              type="button"
              onClick={handleClosePiP}
              className="px-2.5 py-1 rounded-lg bg-slate-950/45 hover:bg-rose-600 text-white text-xs font-bold border border-white/20 cursor-pointer shrink-0"
            >
              Đóng &amp; Lưu
            </button>
          </div>

          {/* Synchronized Studio Sub-bar (matches S2T Extension v7.0) */}
          <div className="px-3 py-2 bg-[#0b1120] border-b border-slate-800 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              {mode === "live" && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const next = liveLang === "auto" ? "vi-VN" : liveLang === "vi-VN" ? "en-US" : "auto";
                      setLiveLang(next);
                      if (listening) startSpeechRecognition(next);
                    }}
                    className="px-2 py-1 rounded-lg bg-[#111827] text-sky-400 border border-cyan-400/35 font-extrabold cursor-pointer"
                  >
                    {liveLang === "auto" ? "AUTO" : liveLang === "vi-VN" ? "VI" : "EN"}
                  </button>
                  <button
                    type="button"
                    onClick={() => (listening ? stopSpeechRecognition() : startSpeechRecognition(liveLang))}
                    className={`px-2.5 py-1 rounded-lg font-extrabold flex items-center gap-1 cursor-pointer ${
                      listening ? "bg-rose-600 text-white" : "bg-cyan-500 text-slate-950"
                    }`}
                  >
                    {listening ? <Square className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                    {listening ? "Đang thu · Dừng" : "Thu trực tiếp"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLiveTransTarget((t) => (t === "" ? "vi" : t === "vi" ? "en" : ""))}
                    className={`px-2 py-1 rounded-lg font-bold border cursor-pointer ${
                      liveTransTarget
                        ? "bg-cyan-500/20 border-cyan-400 text-cyan-300"
                        : "bg-[#111827] border-slate-700 text-slate-300"
                    }`}
                  >
                    {liveTransTarget ? `Dịch → ${liveTransTarget.toUpperCase()}` : "Dịch: Tắt"}
                  </button>
                </>
              )}
              {mode === "playback" && (
                <span className="text-slate-400 font-semibold">
                  {segments.length} phân đoạn · Đồng bộ theo âm thanh
                </span>
              )}
            </div>
            <span className="text-[10.5px] font-mono text-cyan-400">
              {mode === "live" ? (listening ? "Đang nghe..." : "Sẵn sàng") : "Playback PiP"}
            </span>
          </div>

          <div ref={fallbackListRef} className="p-3 h-[310px] overflow-y-auto space-y-2.5 bg-[#070b14]">
            {mode === "playback" ? (
              segments.length > 0 ? (
                segments.map((seg, idx) => {
                  const spk = seg.speaker || "Người nói 1";
                  const isFirst = speakerOrder.indexOf(spk) % 2 === 0;
                  const isActive = idx === activeIndex;
                  const tr = translations[idx] || (isActive ? activeTranslation : "");
                  return (
                    <div
                      key={idx}
                      ref={(el) => {
                        fallbackItemRefs.current[idx] = el;
                      }}
                      onDoubleClick={() => onSeek?.(seg.start)}
                      title="Nhấn đúp để tua đến đoạn này"
                      className={`p-3 rounded-xl border transition-all cursor-pointer ${
                        isActive
                          ? "border-cyan-400 bg-[#082032]/95 shadow-[0_0_18px_rgba(34,211,238,.14)]"
                          : "border-slate-800 bg-[#0e1526] hover:border-cyan-500/45 opacity-85 hover:opacity-100"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            isFirst
                              ? "bg-cyan-500/15 text-cyan-300 border-cyan-400/35"
                              : "bg-violet-500/15 text-violet-300 border-violet-400/35"
                          }`}
                        >
                          • {spk}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {fmtMMSS(seg.start)} - {fmtMMSS(seg.end)} {isActive ? "· Đang nói" : ""}
                        </span>
                      </div>
                      <p className={`text-[14px] leading-relaxed ${isActive ? "text-white font-medium" : "text-slate-200"}`}>
                        {seg.text}
                      </p>
                      {tr && <p className="mt-1.5 pt-1.5 border-t border-slate-800 text-violet-300 text-[13px]">{tr}</p>}
                    </div>
                  );
                })
              ) : (
                <div className="p-3.5 rounded-xl bg-[#0e1526] border border-slate-800 text-[13px]">
                  {activeSpeaker && <div className="text-xs font-bold text-cyan-400 mb-1">• {activeSpeaker}</div>}
                  <p className="leading-relaxed text-slate-300">
                    {activeText || "Phát audio/video để xem lời chép tự động nhảy xuống dòng realtime..."}
                  </p>
                  {activeTranslation && (
                    <p className="mt-2 pt-2 border-t border-slate-800 text-violet-300 text-xs">{activeTranslation}</p>
                  )}
                </div>
              )
            ) : (
              <>
                {liveLines.length === 0 && !interimText && (
                  <div className="p-3.5 rounded-xl bg-[#0e1526] border border-slate-800 text-[13px] text-slate-400 leading-relaxed">
                    Đang lắng nghe lời thoại trực tiếp từ cuộc họp / phim / YouTube... Bật nút <strong>Dịch → VI / EN</strong> để dịch song ngữ tức thì.
                  </div>
                )}
                {liveLines.map((l, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-xl border ${
                      idx === liveLines.length - 1
                        ? "border-cyan-400 bg-[#082032]/95 shadow-[0_0_18px_rgba(34,211,238,.14)]"
                        : "border-slate-800 bg-[#0e1526] opacity-90"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] mb-1.5">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/35 font-bold text-cyan-300">
                        • {l.speaker || "Người nói 1"}
                      </span>
                      <span className="font-mono text-slate-400">
                        {fmtMMSS(l.start)} - {fmtMMSS(l.end)}
                      </span>
                    </div>
                    <div className="text-[14px] text-slate-100 leading-relaxed">{l.text}</div>
                    {liveTranslations[idx] && (
                      <div className="mt-1.5 pt-1.5 border-t border-slate-800 text-[13px] text-violet-300">
                        {liveTranslations[idx]}
                      </div>
                    )}
                  </div>
                ))}
                {interimText && (
                  <div className="p-3 rounded-xl border border-dashed border-cyan-400 bg-[#082032]/95 shadow-[0_0_18px_rgba(34,211,238,.18)]">
                    <div className="flex items-center justify-between text-[11px] mb-1.5">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400 font-bold text-cyan-300">
                        • Người nói 1 · Đang nói
                      </span>
                      <span className="font-mono text-sky-400">live</span>
                    </div>
                    <div className="text-[14.5px] leading-relaxed text-white font-medium">
                      {interimText}{" "}
                      <span className="inline-block w-[7px] h-[14px] bg-cyan-400 align-middle rounded-[2px] animate-pulse" />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="px-3.5 py-2 bg-[#050914] border-t border-slate-800 text-[11px] text-slate-400 flex items-center justify-between">
            <span>In từng chữ kiểu YouTube · Tự ghép câu</span>
            <span className="text-cyan-400 font-extrabold">S2T v7.1</span>
          </div>
        </div>
      )}

      {savePromptOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-cyan-500/30 rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Lưu phiên lời chép nổi vào kho S2T?
              </h3>
              <button type="button" onClick={() => setSavePromptOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Bạn vừa thu được <strong>{liveLines.length} đoạn thoại</strong> từ Cửa sổ nổi Realtime. Lưu lại vào kho S2T để tra cứu và tóm tắt AI?
            </p>
            <input
              type="text"
              value={saveTitle}
              onChange={(e) => setSaveTitle(e.target.value)}
              placeholder="Đặt tên bản ghi..."
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent text-sm"
            />
            <div className="max-h-28 overflow-y-auto rounded-lg bg-slate-50 dark:bg-slate-800/70 p-2.5 text-xs text-slate-700 dark:text-slate-200">
              {liveLines.map((l) => l.text).join(" ")}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setLiveLines([]);
                  setSavePromptOpen(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Không lưu
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmSave}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-cyan-500 via-blue-500 to-violet-500 text-white text-xs font-bold shadow cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> {saving ? "Đang lưu..." : "Lưu vào kho S2T"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
