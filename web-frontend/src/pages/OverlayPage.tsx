import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Copy, Eye, EyeOff, Mic, Square, SlidersHorizontal, Radio, Send } from "lucide-react";
import { S2TSelect } from "@/components/S2TSelect";

type BgMode = "glass" | "transparent" | "chroma";
type Preset = "livestream" | "meeting" | "classroom" | "calls";

const PRESETS: Record<Preset, { label: string; fontSize: number; align: "center" | "left"; bg: BgMode; opacity: number }> = {
  livestream: { label: "Livestream (OBS)", fontSize: 28, align: "center", bg: "chroma", opacity: 82 },
  meeting: { label: "Cuộc họp", fontSize: 22, align: "left", bg: "glass", opacity: 88 },
  classroom: { label: "Lớp học", fontSize: 32, align: "center", bg: "glass", opacity: 92 },
  calls: { label: "Cuộc gọi", fontSize: 24, align: "left", bg: "transparent", opacity: 80 },
};

const LANG_LABEL: Record<string, string> = {
  vi: "VI", en: "EN", ja: "JA", ko: "KO", zh: "ZH", fr: "FR",
};

export function OverlayPage() {
  const { audioId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const initBg = (searchParams.get("bg") as BgMode) || "glass";
  const initClean = searchParams.get("clean") === "1";
  const initSize = Number(searchParams.get("fontSize") || "28") || 28;
  const [preset, setPreset] = useState<Preset>("livestream");
  const [bgMode, setBgMode] = useState<BgMode>(["glass", "transparent", "chroma"].includes(initBg) ? initBg : "glass");
  const [fontSize, setFontSize] = useState(Math.max(18, Math.min(54, initSize)));
  const [opacity, setOpacity] = useState(86);
  const [hideControls, setHideControls] = useState(initClean);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [speaker, setSpeaker] = useState("S2T Realtime");
  const [text, setText] = useState("Đang chờ phụ đề đồng bộ từ S2T (hoặc bấm Thu Live / Test OBS)...");
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [liveOn, setLiveOn] = useState(false);
  const [liveLang, setLiveLang] = useState<"vi-VN" | "en-US">("vi-VN");
  const recRef = useRef<any>(null);
  const lastSeqRef = useRef<number>(0);

  // True OBS CEF transparent html/body background when bgMode === "transparent"
  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    if (bgMode === "transparent") {
      document.documentElement.style.background = "transparent";
      document.body.style.background = "transparent";
    } else if (bgMode === "chroma") {
      document.documentElement.style.background = "#00b140";
      document.body.style.background = "#00b140";
    } else {
      document.documentElement.style.background = "#090d16";
      document.body.style.background = "#090d16";
    }
    return () => {
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
    };
  }, [bgMode]);

  // 1) Instant same-browser BroadcastChannel sync
  useEffect(() => {
    const ch = new BroadcastChannel("s2t-overlay-sync");
    ch.onmessage = (ev) => {
      const d = ev.data || {};
      if (audioId && d.audioId && String(d.audioId) !== String(audioId)) return;
      if (d.speaker) setSpeaker(d.speaker);
      if (d.text) setText(d.text);
      if (d.translations && typeof d.translations === "object") {
        setTranslations(d.translations);
      }
    };
    return () => ch.close();
  }, [audioId]);

  // 2) Cross-process OBS Studio CEF live relay polling (350ms, works across Chrome -> OBS Browser Source!)
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch("/api.php?action=overlay_state", { cache: "no-store" });
        const json = await res.json();
        if (!alive || !json?.ok || !json?.data) return;
        const d = json.data;
        if (d.seq && Number(d.seq) === lastSeqRef.current) return;
        if (audioId && d.audioId && String(d.audioId) !== String(audioId)) return;
        if (d.seq) lastSeqRef.current = Number(d.seq);
        if (d.speaker) setSpeaker(String(d.speaker));
        if (d.text) setText(String(d.text));
        if (d.translations && typeof d.translations === "object") {
          setTranslations(d.translations);
        }
      } catch {}
    };
    poll();
    const t = window.setInterval(poll, 350);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [audioId]);

  const sendTestObsCaption = async () => {
    const payload = {
      audioId: audioId ? Number(audioId) : 0,
      speaker: "S2T Studio Live",
      text: "Kiểm thử phụ đề trực tiếp S2T trên OBS Studio — đồng bộ thành công!",
      translations: { en: "S2T live caption test on OBS Studio — synced cleanly!" },
    };
    try {
      await fetch("/api.php?action=overlay_push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch {}
  };

  const copyObsUrl = () => {
    const base = `${window.location.origin}${audioId ? `/overlay/${audioId}` : "/overlay"}?bg=transparent&clean=1&fontSize=${fontSize}`;
    navigator.clipboard?.writeText(base).catch(() => {});
    setCopiedUrl(true);
    window.setTimeout(() => setCopiedUrl(false), 2200);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "h" && document.activeElement?.tagName !== "INPUT") {
        setHideControls((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const applyPreset = (p: Preset) => {
    setPreset(p);
    setFontSize(PRESETS[p].fontSize);
    setBgMode(PRESETS[p].bg);
    setOpacity(PRESETS[p].opacity);
  };

  const toggleLiveMic = () => {
    if (liveOn) {
      try { recRef.current?.stop(); } catch {}
      recRef.current = null;
      setLiveOn(false);
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setText("Trình duyệt chưa hỗ trợ Web Speech API — dùng Chrome/Edge để bật phụ đề trực tiếp.");
      return;
    }
    const sr = new SR();
    sr.lang = liveLang;
    sr.continuous = true;
    sr.interimResults = true;
    sr.onresult = (ev: any) => {
      const last = ev.results[ev.results.length - 1];
      const t = String(last?.[0]?.transcript || "").trim();
      if (t) {
        setSpeaker(liveLang === "vi-VN" ? "Trực tiếp (VN)" : "Live (EN)");
        setText(t);
      }
    };
    sr.onend = () => setLiveOn(false);
    recRef.current = sr;
    sr.start();
    setLiveOn(true);
  };

  const rootBg =
    bgMode === "chroma"
      ? "#00b140"
      : bgMode === "transparent"
      ? "transparent"
      : "#090d16";

  const alignCls = PRESETS[preset].align === "center" ? "text-center items-center" : "text-left items-start";

  return (
    <div style={{ backgroundColor: rootBg }} className="min-h-screen w-full flex flex-col justify-between p-5 transition-colors duration-300">
      {!hideControls ? (
        <header className="max-w-5xl w-full mx-auto rounded-2xl bg-slate-950/90 border border-slate-800 px-4 py-3 text-slate-100 flex flex-wrap items-center justify-between gap-3 shadow-xl backdrop-blur">
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={() => navigate(audioId ? `/audio/${audioId}` : "/")} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold cursor-pointer">
              <ArrowLeft className="h-3.5 w-3.5" /> Quay lại S2T
            </button>
            <div className="flex items-center gap-1.5 text-xs font-bold text-cyan-400">
              <Radio className="h-3.5 w-3.5" /> OBS Browser-Source Overlay (S2T Studio)
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(Object.keys(PRESETS) as Preset[]).map((k) => (
              <button key={k} type="button" onClick={() => applyPreset(k)} className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition ${preset === k ? "bg-gradient-to-r from-cyan-500 to-violet-500 text-white" : "bg-slate-900 border border-slate-700 text-slate-300 hover:text-white"}`}>
                {PRESETS[k].label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <S2TSelect
              value={bgMode}
              onChange={(v) => setBgMode(v as BgMode)}
              ariaLabel="Chế độ nền Overlay"
              options={[
                { value: "glass", label: "Nền tối Glass" },
                { value: "chroma", label: "Phông xanh OBS (Chroma)" },
                { value: "transparent", label: "Trong suốt" },
              ]}
            />
            <label className="inline-flex items-center gap-1 text-slate-300">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <input type="range" min={18} max={46} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} className="w-16 accent-cyan-400" />
              <span className="font-mono w-7">{fontSize}</span>
            </label>
            <S2TSelect
              value={liveLang}
              onChange={(v) => setLiveLang(v as "vi-VN" | "en-US")}
              ariaLabel="Ngôn ngữ thu trực tiếp"
              options={[
                { value: "vi-VN", label: "Tiếng Việt" },
                { value: "en-US", label: "English" },
              ]}
            />
            <button type="button" onClick={toggleLiveMic} className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer ${liveOn ? "bg-rose-600 text-white" : "bg-cyan-500 text-slate-950"}`}>
              {liveOn ? <Square className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
              {liveOn ? "Dừng" : "Thu Live"}
            </button>
            <button type="button" data-testid="s2t-overlay-test-btn" onClick={sendTestObsCaption} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold cursor-pointer" title="Gửi 1 dòng phụ đề thử qua máy chủ tới OBS Browser Source">
              <Send className="h-3 w-3" /> Test OBS
            </button>
            <button type="button" onClick={copyObsUrl} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-cyan-500/40 text-cyan-300 hover:bg-slate-800 text-xs font-semibold cursor-pointer" title="Sao chép link trong suốt để dán vào OBS Browser Source">
              <Copy className="h-3 w-3" /> {copiedUrl ? "Đã copy link OBS!" : "Copy link OBS"}
            </button>
            <button type="button" onClick={() => setHideControls(true)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 hover:bg-slate-800 text-xs cursor-pointer" title="Nhấn H để ẩn/hiện thanh điều khiển khi quay OBS">
              <EyeOff className="h-3.5 w-3.5" /> Ẩn (H)
            </button>
          </div>
        </header>
      ) : !initClean ? (
        <div className="flex justify-end">
          <button type="button" onClick={() => setHideControls(false)} className="opacity-25 hover:opacity-100 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-950 text-white text-xs cursor-pointer transition">
            <Eye className="h-3.5 w-3.5" /> Hiện thanh (H)
          </button>
        </div>
      ) : (
        <div />
      )}

      <main className={`max-w-5xl w-full mx-auto mb-6 flex flex-col ${alignCls}`}>
        <div style={{ backgroundColor: `rgba(11, 15, 23, ${opacity / 100})` }} className="w-full rounded-2xl border border-cyan-500/35 px-7 py-5 shadow-2xl backdrop-blur-md space-y-2.5 s2t-animate-in">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-cyan-400">
              <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
              {speaker}
            </span>
            <span className="text-[11px] font-mono text-slate-400">S2T Overlay · {PRESETS[preset].label}</span>
          </div>
          <p style={{ fontSize: `${fontSize}px`, lineHeight: 1.38 }} className="font-bold text-white tracking-tight">
            {text}
          </p>
          {Object.keys(translations).length > 0 && (
            <div className="pt-2.5 border-t border-slate-700/70 space-y-1.5">
              {Object.entries(translations).map(([lang, line]) => (
                <div key={lang} style={{ fontSize: `${Math.max(16, Math.round(fontSize * 0.76))}px` }} className="text-violet-200 font-medium leading-snug">
                  <span className="inline-block mr-2 px-1.5 py-0.5 rounded bg-violet-500/25 text-violet-200 text-xs font-mono align-middle">
                    {LANG_LABEL[lang] || lang.toUpperCase()}
                  </span>
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
