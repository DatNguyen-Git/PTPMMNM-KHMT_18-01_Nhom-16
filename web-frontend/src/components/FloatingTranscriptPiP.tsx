import { useEffect, useRef, useState } from "react";
import { PictureInPicture2, Mic, Square, Save, Trash2, X, Radio } from "lucide-react";

export interface LiveLine {
  start: number;
  end: number;
  speaker: string;
  text: string;
}

interface FloatingTranscriptPiPProps {
  mode: "playback" | "live";
  title?: string;
  activeSpeaker?: string;
  activeText?: string;
  activeTranslation?: string;
  onSaved?: () => void;
}

export function FloatingTranscriptPiP({
  mode,
  title = "Phiên thu trực tiếp S2T",
  activeSpeaker = "",
  activeText = "",
  activeTranslation = "",
  onSaved,
}: FloatingTranscriptPiPProps) {
  const [pipOpen, setPipOpen] = useState(false);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [liveLang, setLiveLang] = useState<"vi-VN" | "en-US">("vi-VN");
  const [listening, setListening] = useState(false);
  const [liveLines, setLiveLines] = useState<LiveLine[]>([]);
  const [interimText, setInterimText] = useState("");
  const [savePromptOpen, setSavePromptOpen] = useState(false);
  const [saveTitle, setSaveTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [tabNotice, setTabNotice] = useState(false);

  const pipWinRef = useRef<Window | null>(null);
  const recRef = useRef<any>(null);
  const startedAtRef = useRef<number>(Date.now());
  const linesRef = useRef<LiveLine[]>([]);

  useEffect(() => {
    linesRef.current = liveLines;
  }, [liveLines]);

  // Tab switch detection: remind user / keep PiP synced when switching tabs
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

  const startSpeechRecognition = (lang: "vi-VN" | "en-US" = liveLang) => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setLiveLines((prev) => [
        ...prev,
        {
          start: Math.round((Date.now() - startedAtRef.current) / 1000),
          end: Math.round((Date.now() - startedAtRef.current) / 1000) + 3,
          speaker: "Hệ thống S2T",
          text: "Trình duyệt chưa bật Web Speech API — bạn có thể dùng Chrome/Edge để nhận dạng giọng nói trực tiếp realtime.",
        },
      ]);
      return;
    }
    stopSpeechRecognition();
    startedAtRef.current = Date.now();
    const sr = new SR();
    sr.lang = lang;
    sr.continuous = true;
    sr.interimResults = true;
    sr.onresult = (ev: any) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const txt = String(res[0]?.transcript || "").trim();
        if (res.isFinal && txt) {
          const sec = Math.max(0, Math.round((Date.now() - startedAtRef.current) / 1000));
          setLiveLines((prev) => [
            ...prev,
            { start: Math.max(0, sec - 3), end: sec, speaker: "Người nói trực tiếp", text: txt },
          ]);
        } else {
          interim += txt + " ";
        }
      }
      setInterimText(interim.trim());
    };
    sr.onerror = () => {
      setListening(false);
    };
    sr.onend = () => {
      setListening(false);
    };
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

  // Sync live HTML inside Document PiP window whenever transcript changes
  const renderIntoPiP = () => {
    const win = pipWinRef.current;
    if (!win || win.closed) return;
    const bodyEl = win.document.getElementById("s2t-pip-content");
    if (!bodyEl) return;
    if (mode === "playback") {
      const spk = activeSpeaker ? `<div style="font-size:11px;font-weight:700;color:#22d3ee;margin-bottom:4px;">${activeSpeaker}</div>` : "";
      const txt = activeText || "Đang chờ phát âm thanh / video để hiển thị lời chép đồng bộ realtime...";
      const tr = activeTranslation ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid rgba(148,163,184,.25);color:#c4b5fd;font-size:13px;">🌐 ${activeTranslation}</div>` : "";
      bodyEl.innerHTML = `${spk}<div style="font-size:15px;line-height:1.5;color:#f8fafc;font-weight:500;">${txt}</div>${tr}`;
    } else {
      const items = liveLines.slice(-6).map((l) => `<div style="margin-bottom:6px;padding:6px 8px;border-radius:8px;background:rgba(30,41,59,.85);border-left:3px solid #06b6d4;"><span style="font-size:10px;color:#38bdf8;font-weight:700;">[${l.start}s] ${l.speaker}</span><div style="font-size:13px;color:#f8fafc;">${l.text}</div></div>`).join("");
      const interim = interimText ? `<div style="font-size:13px;color:#94a3b8;font-style:italic;padding:4px 8px;">🎙 ${interimText}...</div>` : "";
      bodyEl.innerHTML = items || interim ? `${items}${interim}` : `<div style="font-size:13px;color:#94a3b8;padding:12px 0;">🎙 Đang lắng nghe cuộc họp / YouTube / phim... Nói hoặc phát âm thanh để hiện lời chép realtime.</div>`;
      bodyEl.scrollTop = bodyEl.scrollHeight;
    }
  };

  useEffect(() => {
    renderIntoPiP();
  }, [activeSpeaker, activeText, activeTranslation, liveLines, interimText, mode, pipOpen]);

  const openPiPWindow = async () => {
    setTabNotice(false);
    const dpip = (window as any).documentPictureInPicture;
    if (dpip && typeof dpip.requestWindow === "function") {
      try {
        const win: Window = await dpip.requestWindow({ width: 460, height: 270 });
        pipWinRef.current = win;
        win.document.title = `S2T Realtime — ${title}`;
        win.document.body.style.cssText = "margin:0;background:#0f172a;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;display:flex;flex-direction:column;height:100vh;";
        win.document.body.innerHTML = `
          <div style="background:linear-gradient(90deg,#06b6d4,#3b82f6,#8b5cf6);padding:8px 12px;display:flex;align-items:center;justify-content:space-between;">
            <div style="font-weight:800;font-size:13px;color:#fff;display:flex;align-items:center;gap:6px;">
              <span>●</span> S2T Cửa sổ nổi Realtime
            </div>
            <button id="s2t-pip-close" style="background:rgba(15,23,42,.35);color:#fff;border:none;border-radius:6px;padding:3px 9px;font-size:12px;cursor:pointer;font-weight:600;">Đóng & Lưu</button>
          </div>
          <div id="s2t-pip-content" style="flex:1;overflow-y:auto;padding:12px;"></div>
          <div style="padding:6px 12px;background:#020617;border-top:1px solid #1e293b;font-size:11px;color:#94a3b8;display:flex;justify-content:space-between;">
            <span>Luôn nổi trên mọi tab (Meet, Discord, YouTube, Phim)</span>
            <span style="color:#22d3ee;">S2T v5.0</span>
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
            <div className="font-bold">Bạn vừa chuyển tab!</div>
            <div className="text-slate-300">Bật Cửa sổ nổi PiP để xem lời chép realtime ngay trên Meet/YouTube/Phim.</div>
          </div>
          <button
            type="button"
            onClick={openPiPWindow}
            className="px-2.5 py-1 rounded-md bg-cyan-500 text-slate-950 font-bold text-xs shrink-0"
          >
            Bật nổi
          </button>
          <button type="button" onClick={() => setTabNotice(false)} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {fallbackOpen && (
        <div className="fixed bottom-5 left-5 z-50 w-96 max-w-[92vw] rounded-2xl overflow-hidden shadow-2xl border border-cyan-500/40 bg-slate-950/95 text-slate-100 backdrop-blur">
          <div className="bg-gradient-to-r from-cyan-500 via-blue-600 to-violet-600 px-3 py-2 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <PictureInPicture2 className="w-4 h-4" />
              <span>S2T Cửa sổ nổi Realtime</span>
            </div>
            <div className="flex items-center gap-1.5">
              {mode === "live" && (
                <>
                  <select
                    value={liveLang}
                    onChange={(e) => {
                      const nl = e.target.value as "vi-VN" | "en-US";
                      setLiveLang(nl);
                      if (listening) startSpeechRecognition(nl);
                    }}
                    className="bg-slate-900/60 text-white text-[11px] rounded px-1.5 py-0.5 border border-white/20"
                  >
                    <option value="vi-VN">Tiếng Việt</option>
                    <option value="en-US">English</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => (listening ? stopSpeechRecognition() : startSpeechRecognition(liveLang))}
                    className="px-2 py-0.5 rounded bg-slate-900/50 text-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    {listening ? <Square className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                    {listening ? "Dừng" : "Thu"}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleClosePiP}
                className="px-2 py-0.5 rounded bg-slate-900/60 hover:bg-rose-600 text-white text-[11px] font-semibold"
              >
                Đóng
              </button>
            </div>
          </div>
          <div className="p-3 max-h-56 overflow-y-auto space-y-2 text-sm">
            {mode === "playback" ? (
              <div>
                {activeSpeaker && <div className="text-xs font-bold text-cyan-400 mb-1">{activeSpeaker}</div>}
                <p className="leading-relaxed">{activeText || "Phát audio/video để xem phụ đề nổi đồng bộ theo thời gian thực..."}</p>
                {activeTranslation && (
                  <p className="mt-2 pt-2 border-t border-slate-800 text-violet-300 text-xs">🌐 {activeTranslation}</p>
                )}
              </div>
            ) : (
              <>
                {liveLines.length === 0 && !interimText && (
                  <p className="text-xs text-slate-400">🎙 Đang thu lời thoại trực tiếp từ cuộc họp / phim / YouTube...</p>
                )}
                {liveLines.slice(-6).map((l, idx) => (
                  <div key={idx} className="p-2 rounded-lg bg-slate-900 border-l-2 border-cyan-400">
                    <div className="text-[10px] font-bold text-cyan-400">[{l.start}s] {l.speaker}</div>
                    <div className="text-xs text-slate-100">{l.text}</div>
                  </div>
                ))}
                {interimText && <div className="text-xs italic text-slate-400">🎙 {interimText}...</div>}
              </>
            )}
          </div>
        </div>
      )}

      {savePromptOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-cyan-500/30 rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                💾 Lưu phiên lời chép nổi vào kho S2T?
              </h3>
              <button type="button" onClick={() => setSavePromptOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Bạn vừa thu được <strong>{liveLines.length} đoạn thoại</strong> từ Cửa sổ nổi Realtime. Bạn có muốn lưu lại vào kho S2T để tra cứu & tóm tắt AI không?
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
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                <Trash2 className="w-3.5 h-3.5" /> Không lưu
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmSave}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-cyan-500 via-blue-500 to-violet-500 text-white text-xs font-bold shadow"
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
