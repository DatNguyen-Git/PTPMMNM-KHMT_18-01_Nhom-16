import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  BookmarkPlus,
  Copy,
  Download,
  Edit3,
  Languages,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Save,
  Search,
  Sparkles,
  StickyNote,
  Trash2,
  Users,
  KeyRound,
  Volume2,
  VolumeX,
  Wand2,
  X,
  BookOpen,
  Radio,
} from "lucide-react";
import { Header } from "@/components/Header";
import { FloatingTranscriptPiP } from "@/components/FloatingTranscriptPiP";
import { S2TMemoryChatbot } from "@/components/S2TMemoryChatbot";
import { S2TSelect } from "@/components/S2TSelect";

interface Segment {
  start: number;
  end: number;
  speaker?: string;
  text: string;
  translated_text?: string;
}

interface NoteItem {
  id: string;
  start_time: number;
  quote: string;
  content: string;
  created_at?: string;
}

interface RecordingDetail {
  id: number;
  topic_id: number;
  topic_name: string;
  title: string;
  recorded_at: string;
  source_info: string;
  duration_sec: number;
  status: string;
  effective_transcript: string;
  ai_summary: string;
  ai_tags: string[];
  ai_provider: string;
  asr_model: string;
  denoise_applied?: boolean;
  transcript_edited_at?: string | null;
  segments: Segment[];
  audio_url: string;
  mime_type?: string;
  media_type?: 'audio' | 'video' | 'youtube' | 'live';
  youtube_id?: string;
}

function fmtTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) return "00:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function highlightText(text: string, query: string): string {
  const safe = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const q = query.trim();
  if (!q) return safe;
  const esc = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return safe.replace(new RegExp(`(${esc})`, "gi"), "<mark>$1</mark>");
}

export function AudioDetailView() {
  const { audioId } = useParams();
  const navigate = useNavigate();
  const [rec, setRec] = useState<RecordingDetail | null>(null);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"sync" | "summary" | "edit">("sync");
  const [analyzing, setAnalyzing] = useState(false);
  const [wordQuery, setWordQuery] = useState("");
  const [editText, setEditText] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  // Audio playback & live follow-along state
  const audioRef = useRef<HTMLMediaElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const segRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const transcriptBoxRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [curTime, setCurTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);

  // Inline segment edit state
  const [editingSegIdx, setEditingSegIdx] = useState<number | null>(null);
  const [editingSegText, setEditingSegText] = useState("");

  // AI Engine & BYOK API Key config (stored only in browser localStorage)
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [pendingAiAction, setPendingAiAction] = useState<{ type: 'translate'; target: 'en' | 'vi' } | { type: 'translate_multi'; targets: string[] } | { type: 'summarize' } | null>(null);
  const [multiLangs, setMultiLangs] = useState<string[]>(['en', 'ja']);
  const [multiSegs, setMultiSegs] = useState<Record<string, Record<number, string>>>({});
  const [glossaryRules, setGlossaryRules] = useState<Array<{ find: string; replace: string }>>([]);
  const [gFind, setGFind] = useState('');
  const [gRep, setGRep] = useState('');
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [ytActive, setYtActive] = useState(false);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const sendYtCmd = (func: string, args: unknown[] = []) => {
    try {
      ytIframeRef.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "*");
    } catch {}
  };
  const [aiCfg, setAiCfg] = useState<{ provider: string; api_key: string; ollama_url: string; ollama_model: string }>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("s2t_ai_cfg") || "{}");
      const hasCustomKey = (saved.provider === "gemini" || saved.provider === "groq") && Boolean((saved.api_key || "").trim());
      const prov = saved.v >= 65 && saved.provider && saved.provider !== "local"
        ? saved.provider
        : hasCustomKey
        ? saved.provider
        : "9router";
      return {
        provider: prov,
        api_key: saved.api_key || "",
        ollama_url: saved.ollama_url || "http://127.0.0.1:11434",
        ollama_model: saved.ollama_model || "qwen2.5:1.5b",
      };
    } catch {
      return { provider: "9router", api_key: "", ollama_url: "http://127.0.0.1:11434", ollama_model: "qwen2.5:1.5b" };
    }
  });
  const [peaks, setPeaks] = useState<number[]>([]);
  const [activeIdx, setActiveIdx] = useState<number>(-1);

  // AI Translation state
  const [translating, setTranslating] = useState(false);
  const [translatedSegs, setTranslatedSegs] = useState<Record<number, string>>({});
  const [translatedFull, setTranslatedFull] = useState<string>("");
  const [transLang, setTransLang] = useState<"en" | "vi" | null>(null);
  const [transProvider, setTransProvider] = useState<string>("");

  // Notes & Speaker Rename
  const [noteInput, setNoteInput] = useState("");
  const [speakerDrafts, setSpeakerDrafts] = useState<Record<string, string>>({});

  // Speech Enhancement A/B state (Original vs Enhanced)
  const [enhancing, setEnhancing] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [hasEnhanced, setHasEnhanced] = useState(false);
  const [useEnhanced, setUseEnhanced] = useState(false);

  // Floating Text-Selection Hover Toolbar (bôi đen text -> thêm vào Ghi chú / Sao chép)
  const [selMenu, setSelMenu] = useState<{ text: string; x: number; y: number; time: number } | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  };

  const loadAll = async () => {
    if (!audioId) return;
    setLoading(true);
    try {
      const [rRes, nRes] = await Promise.all([
        fetch(`/api.php?action=recording&id=${audioId}`),
        fetch(`/api/v1/transcription/${audioId}/notes`),
      ]);
      const rJson = await rRes.json();
      if (rJson.ok && rJson.data) {
        const d: RecordingDetail = rJson.data;
        setRec(d);
        setEditText(d.effective_transcript || "");
        setEditTitle(d.title || "");
        setDuration(Number(d.duration_sec || 0));
        const spks = Array.from(new Set((d.segments || []).map((s) => s.speaker || "Người nói 1")));
        const map: Record<string, string> = {};
        spks.forEach((sp) => { map[sp] = sp; });
        setSpeakerDrafts(map);
        if (d.denoise_applied) setHasEnhanced(true);
      }
      const nJson = await nRes.json().catch(() => []);
      if (Array.isArray(nJson)) setNotes(nJson);
    } finally {
      setLoading(false);
    }
  };

  const loadGlossary = async () => {
    try {
      const r = await fetch("/api.php?action=glossary");
      const j = await r.json();
      if (j.ok && Array.isArray(j.data)) setGlossaryRules(j.data);
    } catch {}
  };

  useEffect(() => {
    loadAll();
    loadGlossary();
  }, [audioId]);



  // Decode audio waveform peaks
  useEffect(() => {
    if (!rec) return;
    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch(`/audio.php?id=${rec.id}${useEnhanced ? '&enhanced=1' : ''}`);
        const buf = await resp.arrayBuffer();
        const Ctx = window.AudioContext || (window as any).webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        const decoded = await ctx.decodeAudioData(buf);
        const ch = decoded.getChannelData(0);
        const bars = 120;
        const step = Math.max(1, Math.floor(ch.length / bars));
        const arr: number[] = [];
        for (let i = 0; i < bars; i++) {
          let m = 0;
          for (let j = 0; j < step; j++) {
            const v = Math.abs(ch[i * step + j] || 0);
            if (v > m) m = v;
          }
          arr.push(m);
        }
        if (!cancelled) setPeaks(arr);
        ctx.close().catch(() => {});
      } catch {
        if (!cancelled) setPeaks(Array.from({ length: 100 }, (_, i) => 0.25 + 0.55 * Math.abs(Math.sin(i * 0.35))));
      }
    })();
    return () => { cancelled = true; };
  }, [rec?.id, useEnhanced]);

  // Draw Cyan -> Blue -> Violet waveform
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks.length) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const ratio = duration > 0 ? curTime / duration : 0;
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, "#06b6d4");
    grad.addColorStop(0.5, "#3b82f6");
    grad.addColorStop(1, "#8b5cf6");
    const barW = w / peaks.length;
    for (let i = 0; i < peaks.length; i++) {
      const barH = Math.max(5, peaks[i] * (h - 12));
      const y = (h - barH) / 2;
      ctx.fillStyle = i / peaks.length <= ratio ? grad : "rgba(148,163,184,0.28)";
      ctx.beginPath();
      ctx.roundRect(i * barW + 1, y, Math.max(2.5, barW - 2.5), barH, 2);
      ctx.fill();
    }
  }, [peaks, curTime, duration]);

  // Auto-follow active segment during playback
  const segments = useMemo(() => {
    if (!rec) return [];
    if (rec.segments?.length) return rec.segments;
    return [{ start: 0, end: Math.max(1, rec.duration_sec), speaker: "Người nói 1", text: rec.effective_transcript }];
  }, [rec]);

  // High-frequency 60fps time sync while playing so active sentence jumps immediately without 300ms lag
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    const tick = () => {
      const el = audioRef.current;
      if (el && !el.paused) {
        setCurTime(el.currentTime);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing]);

  useEffect(() => {
    if (!segments.length) return;
    // Match exact active sentence, or smoothly keep/advance to the latest started sentence across brief silence gaps
    let idx = segments.findIndex((s) => curTime >= s.start - 0.08 && curTime <= s.end + 0.12);
    if (idx === -1) {
      for (let i = segments.length - 1; i >= 0; i--) {
        if (curTime >= segments[i].start - 0.08) {
          idx = i;
          break;
        }
      }
    }
    if (idx !== -1 && idx !== activeIdx) {
      setActiveIdx(idx);
      const box = transcriptBoxRef.current;
      const card = segRefs.current[idx];
      if (box && card) {
        const targetTop = card.offsetTop - box.offsetTop - Math.max(0, (box.clientHeight - card.clientHeight) / 2);
        box.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
      }
    }
  }, [curTime, segments, activeIdx]);

  const uniqueSpeakers = useMemo(() => Array.from(new Set(segments.map((s) => s.speaker || "Người nói 1"))), [segments]);

  const seekTo = (t: number, autoPlay = true) => {
    const el = audioRef.current;
    if (!el) return;
    const target = Math.max(0, t);
    el.currentTime = target;
    setCurTime(target);
    if (rec?.media_type === "youtube" && rec?.youtube_id) {
      if (autoPlay && !ytActive) setYtActive(true);
      sendYtCmd("mute");
      sendYtCmd("seekTo", [target, true]);
      if (autoPlay) sendYtCmd("playVideo");
    }
    if (autoPlay) el.play().catch(() => {});
  };

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      if (rec?.media_type === "youtube" && rec?.youtube_id && !ytActive) setYtActive(true);
      el.play().catch(() => {});
    } else {
      el.pause();
      sendYtCmd("pauseVideo");
    }
  };

  useEffect(() => {
    if (!rec || activeIdx < 0 || !segments[activeIdx]) return;
    try {
      const ch = new BroadcastChannel("s2t-overlay-sync");
      const trMap: Record<string, string> = {};
      if (transLang && translatedSegs[activeIdx]) trMap[transLang] = translatedSegs[activeIdx];
      Object.entries(multiSegs).forEach(([lg, segMap]) => {
        if (segMap[activeIdx]) trMap[lg] = segMap[activeIdx];
      });
      const payload = {
        audioId: rec.id,
        title: rec.title,
        speaker: segments[activeIdx].speaker || "Người nói 1",
        text: segments[activeIdx].text,
        translations: trMap,
      };
      ch.postMessage(payload);
      ch.close();
      fetch("/api.php?action=overlay_push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }).catch(() => {});
    } catch {}
  }, [rec?.id, activeIdx, segments, translatedSegs, transLang, multiSegs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || "").toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === "j") {
        seekTo(curTime - 5, false);
      } else if (e.key.toLowerCase() === "l") {
        seekTo(curTime + 5, false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [curTime]);

  const handleTranslate = async (target: "en" | "vi", cfgOverride?: typeof aiCfg) => {
    if (!rec) return;
    setTranslating(true);
    try {
      const res = await fetch(`/api.php?action=translate&id=${rec.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
        body: JSON.stringify({ target_lang: target, ...(cfgOverride || aiCfg) }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || "Dịch thất bại");
      const d = json.data;
      const map: Record<number, string> = {};
      (d.translated_segments || []).forEach((s: any, i: number) => { map[i] = s.translated_text || ""; });
      setTranslatedSegs(map);
      setTranslatedFull(d.translated_text || "");
      setTransLang(target);
      setTransProvider(d.provider || "");
      showToast(`Đã dịch sang ${target === "en" ? "Tiếng Anh" : "Tiếng Việt"} (${d.provider})!`);
    } catch (e: any) {
      showToast(e?.message || "Lỗi dịch AI");
    } finally {
      setTranslating(false);
    }
  };

  const handleTranslateMulti = async (targets: string[], cfgOverride?: typeof aiCfg) => {
    if (!rec || !targets.length) return;
    setTranslating(true);
    try {
      const res = await fetch(`/api.php?action=translate_multi&id=${rec.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
        body: JSON.stringify({ target_langs: targets.slice(0, 3), ...(cfgOverride || aiCfg) }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || "Dịch đa ngôn ngữ thất bại");
      const results = json.data?.results || {};
      const nextMulti: Record<string, Record<number, string>> = {};
      Object.entries(results).forEach(([lg, data]: [string, any]) => {
        const m: Record<number, string> = {};
        (data?.translated_segments || []).forEach((s: any, i: number) => { m[i] = s.translated_text || ""; });
        nextMulti[lg] = m;
      });
      setMultiSegs(nextMulti);
      showToast(`Đã dịch đồng thời ${Object.keys(nextMulti).map((x) => x.toUpperCase()).join(" + ")}!`);
    } catch (e: any) {
      showToast(e?.message || "Lỗi dịch đa ngôn ngữ");
    } finally {
      setTranslating(false);
    }
  };

  const handleSpeakText = (txt: string, langCode = "vi-VN") => {
    if (!txt || typeof window === "undefined" || !("speechSynthesis" in window)) {
      showToast("Trình duyệt không hỗ trợ đọc giọng nói TTS.");
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(txt);
    u.lang = langCode;
    window.speechSynthesis.speak(u);
  };

  const handleSaveGlossary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gFind.trim()) return;
    const res = await fetch("/api.php?action=glossary", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
      body: JSON.stringify({ op: "add", find: gFind.trim(), replace: gRep.trim() }),
    });
    const j = await res.json();
    if (j.ok) {
      setGlossaryRules(j.data || []);
      setGFind("");
      setGRep("");
      showToast("Đã thêm thuật ngữ vào Từ điển S2T!");
    }
  };

  const handleDeleteGlossary = async (index: number) => {
    const res = await fetch("/api.php?action=glossary", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
      body: JSON.stringify({ op: "delete", index }),
    });
    const j = await res.json();
    if (j.ok) setGlossaryRules(j.data || []);
  };

  const requestAiAction = (act: { type: 'translate'; target: 'en' | 'vi' } | { type: 'translate_multi'; targets: string[] } | { type: 'summarize' }) => {
    if (aiCfg.provider === "9router") {
      if (act.type === "translate") {
        handleTranslate(act.target, aiCfg);
      } else if (act.type === "translate_multi") {
        handleTranslateMulti(act.targets, aiCfg);
      } else if (act.type === "summarize") {
        handleAnalyze(aiCfg);
      }
      return;
    }
    setPendingAiAction(act);
    setAiModalOpen(true);
  };

  const saveAiCfg = (next: typeof aiCfg) => {
    if ((next.provider === "gemini" || next.provider === "groq") && !next.api_key.trim()) {
      showToast("Vui lòng nhập API Key hoặc chuyển sang 9Router (j)!");
      return;
    }
    setAiCfg(next);
    localStorage.setItem("s2t_ai_cfg", JSON.stringify({ ...next, v: 65 }));
    setAiModalOpen(false);
    const act = pendingAiAction;
    setPendingAiAction(null);
    if (act?.type === "translate") {
      handleTranslate(act.target, next);
    } else if (act?.type === "translate_multi") {
      handleTranslateMulti(act.targets, next);
    } else if (act?.type === "summarize") {
      handleAnalyze(next);
    } else {
      showToast(`Đã chọn AI: ${next.provider === "9router" ? "9Router (model j)" : next.provider.toUpperCase()}`);
    }
  };

  const handleSaveInlineSegment = async (idx: number) => {
    if (!rec || !editingSegText.trim()) return;
    const res = await fetch(`/api.php?action=update_segment&id=${rec.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
      body: JSON.stringify({ index: idx, text: editingSegText.trim() }),
    });
    const json = await res.json();
    if (json.ok) {
      setEditingSegIdx(null);
      showToast("Đã sửa câu lời chép & cập nhật chỉ mục tìm kiếm tức thì!");
      loadAll();
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rec) return;
    const res = await fetch(`/api.php?action=update_transcript&id=${rec.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
      body: JSON.stringify({ title: editTitle, edited_transcript: editText }),
    });
    const json = await res.json();
    if (json.ok) {
      showToast("Đã lưu lời chép & cập nhật chỉ mục tìm kiếm tức thì!");
      loadAll();
    }
  };

  const handleAnalyze = async (cfgOverride?: typeof aiCfg) => {
    if (!rec || analyzing) return;
    setAnalyzing(true);
    setTab("summary");
    showToast("Đang chạy Phân tích & Tóm tắt AI (9Router j)...");
    try {
      const res = await fetch(`/api.php?action=analyze&id=${rec.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
        body: JSON.stringify(cfgOverride || aiCfg),
      });
      const json = await res.json();
      if (res.ok && json.ok && json.data) {
        setRec(json.data);
        showToast(`Đã cập nhật Phân tích & Tóm tắt AI (${json.data.ai_provider || "9router/j"})!`);
      } else {
        showToast(json.error || "Phân tích & Tóm tắt AI thất bại, vui lòng thử lại!");
      }
    } catch {
      showToast("Lỗi kết nối khi gọi Phân tích & Tóm tắt AI!");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleRenameSpeaker = async (oldName: string) => {
    if (!rec) return;
    const newName = (speakerDrafts[oldName] || "").trim();
    if (!newName || newName === oldName) return;
    const res = await fetch(`/api.php?action=rename_speaker&id=${rec.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
      body: JSON.stringify({ old_speaker: oldName, new_speaker: newName }),
    });
    if ((await res.json()).ok) {
      showToast(`Đã đổi "${oldName}" → "${newName}"!`);
      loadAll();
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rec || !noteInput.trim()) return;
    const quote = activeIdx >= 0 && segments[activeIdx] ? segments[activeIdx].text.slice(0, 80) : "";
    const res = await fetch(`/api/v1/transcription/${rec.id}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ start_time: Number(curTime.toFixed(2)), quote, content: noteInput.trim() }),
    });
    if (res.ok) {
      setNoteInput("");
      showToast(`Đã lưu ghi chú tại mốc ${fmtTime(curTime)}!`);
      loadAll();
    }
  };

  const handleRetranscribe = async () => {
    if (!rec) return;
    setTranscribing(true);
    showToast("Đang chạy AI Transcript (chép lời & tách người nói)...");
    try {
      const res = await fetch(`/api.php?action=retry&id=${rec.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
        body: "{}",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Chép lời thất bại");
      showToast("✅ Đã chạy lại Transcript thành công!");
      await loadAll();
    } catch (e: any) {
      showToast(e?.message || "Lỗi chạy Transcript");
    } finally {
      setTranscribing(false);
    }
  };

  const handleEnhanceVoice = async () => {
    if (!rec) return;
    setEnhancing(true);
    showToast("Đang lọc tiếng ồn gió/quạt bằng AI DeepFilterNet3 (48kHz Full-Band)...");
    try {
      const res = await fetch(`/api.php?action=enhance&id=${rec.id}`, {
        method: "POST",
        headers: { "X-User-Role": "editor" },
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || "Enhance thất bại");
      const savedPos = audioRef.current?.currentTime || 0;
      setHasEnhanced(true);
      setUseEnhanced(true);
      showToast("Đã lọc tiếng ồn gió/quạt xong! Đang phát bản giọng nói rõ nét (Enhanced).");
      window.setTimeout(() => {
        if (audioRef.current) {
          audioRef.current.currentTime = savedPos;
          audioRef.current.play().catch(() => {});
        }
      }, 300);
    } catch (e: any) {
      showToast(e?.message || "Lỗi Enhance giọng nói");
    } finally {
      setEnhancing(false);
    }
  };

  const handleTranscriptMouseUp = () => {
    const sel = window.getSelection();
    const txt = sel ? sel.toString().trim() : "";
    if (!txt || txt.length < 2 || !sel || sel.rangeCount === 0) {
      setSelMenu(null);
      return;
    }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      setSelMenu(null);
      return;
    }
    setSelMenu({
      text: txt,
      x: Math.max(120, Math.min(window.innerWidth - 140, rect.left + rect.width / 2)),
      y: Math.max(60, rect.top - 12),
      time: curTime,
    });
  };

  const handleSaveSelectionToNote = async () => {
    if (!rec || !selMenu) return;
    const res = await fetch(`/api/v1/transcription/${rec.id}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        start_time: Number(selMenu.time.toFixed(2)),
        quote: selMenu.text.slice(0, 120),
        content: `Trích dẫn: "${selMenu.text}"`,
      }),
    });
    if (res.ok) {
      showToast(`Đã thêm đoạn bôi đen vào Ghi chú (mốc ${fmtTime(selMenu.time)})!`);
      setSelMenu(null);
      window.getSelection()?.removeAllRanges();
      loadAll();
    }
  };

  const handleDeleteNote = async (nid: string) => {
    await fetch(`/api/v1/notes/${nid}`, { method: "DELETE" });
    setNotes((prev) => prev.filter((n) => n.id !== nid));
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <Header />
        <div className="max-w-6xl mx-auto p-10 text-center text-muted-foreground">Đang tải bản ghi S2T...</div>
      </div>
    );
  }
  if (!rec) {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <Header />
        <div className="max-w-4xl mx-auto p-10 text-center space-y-4">
          <h2 className="text-xl font-bold">Không tìm thấy bản ghi #{audioId}</h2>
          <button onClick={() => navigate("/")} className="s2t-btn-primary px-4 py-2 rounded-xl cursor-pointer">
            Quay lại kho ghi âm S2T
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <Header />
      {selMenu && (
        <div
          style={{ position: "fixed", left: selMenu.x, top: selMenu.y, transform: "translate(-50%, -100%)", zIndex: 70 }}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-950/95 border border-cyan-400/70 shadow-2xl backdrop-blur-md"
        >
          <button
            type="button"
            onClick={handleSaveSelectionToNote}
            className="s2t-btn-primary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer"
          >
            <BookmarkPlus className="h-3.5 w-3.5" /> Thêm vào Ghi chú
          </button>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(selMenu.text);
              showToast("Đã sao chép đoạn bôi đen!");
              setSelMenu(null);
            }}
            className="px-2 py-1 rounded-lg text-xs font-semibold text-cyan-200 hover:bg-white/10 cursor-pointer"
          >
            Sao chép
          </button>
          <button
            type="button"
            onClick={() => setSelMenu(null)}
            className="px-1.5 py-1 text-xs text-slate-400 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}
      {toast && (
        <div className="fixed top-20 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900/95 border border-cyan-400/60 text-cyan-200 text-sm font-semibold shadow-2xl">
          {toast}
        </div>
      )}

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-5">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate("/")}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-cyan-500/30 hover:bg-accent text-sm font-medium cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" /> Kho ghi âm
            </button>
            <div>
              <h1 className="text-xl font-extrabold tracking-tight">{rec.title}</h1>
              <div className="text-xs text-muted-foreground">
                #{rec.id} · {rec.topic_name} · {rec.recorded_at} · ASR: {rec.asr_model || "S2T"}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => { navigator.clipboard.writeText(rec.effective_transcript); showToast("Đã sao chép lời chép!"); }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-cyan-500/30 hover:bg-accent text-xs font-semibold cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" /> Sao chép
            </button>
            <a href={`/api.php?action=export&id=${rec.id}&format=txt`} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-cyan-500/30 hover:bg-accent text-xs font-semibold">
              <Download className="h-3.5 w-3.5" /> .TXT
            </a>
            <button
              type="button"
              disabled={transcribing}
              onClick={handleRetranscribe}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-cyan-500/50 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-600 dark:text-cyan-300 cursor-pointer"
              title="Chạy AI chép lời (Transcript) cho bản ghi này"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {transcribing ? "Đang Transcript..." : "Transcript"}
            </button>
            <FloatingTranscriptPiP
              mode="playback"
              title={rec.title}
              segments={segments}
              activeIndex={activeIdx}
              translations={translatedSegs}
              onSeek={(sec) => seekTo(sec, true)}
              activeSpeaker={activeIdx >= 0 ? (segments[activeIdx]?.speaker || "") : ""}
              activeText={activeIdx >= 0 ? (segments[activeIdx]?.text || "") : rec.effective_transcript.slice(0, 180)}
              activeTranslation={activeIdx >= 0 ? (translatedSegs[activeIdx] || "") : ""}
            />
            <a href={`/api.php?action=export&id=${rec.id}&format=srt`} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-cyan-500/30 hover:bg-accent text-xs font-semibold">
              <Download className="h-3.5 w-3.5" /> .SRT
            </a>
            <a href={`/api.php?action=export&id=${rec.id}&format=vtt`} className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-cyan-500/30 hover:bg-accent text-xs font-semibold">
              .VTT
            </a>
            <a href={`/api.php?action=export&id=${rec.id}&format=ass`} className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-violet-500/35 hover:bg-accent text-xs font-semibold" title="Xuất phụ đề .ASS chuẩn OBS/VLC/Premiere">
              .ASS
            </a>
            <a href={`/overlay/${rec.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-xs font-bold">
              <Radio className="h-3.5 w-3.5" /> OBS Overlay
            </a>
            <button type="button" onClick={() => setGlossaryOpen((v) => !v)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-violet-500/40 hover:bg-accent text-xs font-semibold cursor-pointer">
              <BookOpen className="h-3.5 w-3.5" /> Từ điển ({glossaryRules.length})
            </button>
          </div>
        </div>

        {/* Split-Screen 2-Column Studio Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div data-testid="s2t-media-col" className="lg:col-span-5 lg:sticky lg:top-20 lg:max-h-[calc(100vh-5.5rem)] lg:overflow-y-auto lg:pr-1 space-y-4">
            {/* Sticky Pro Audio Waveform Player */}
        <section className="s2t-card rounded-2xl p-4 space-y-3">
          {rec.media_type === "youtube" && rec.youtube_id && (
            <div className="rounded-xl overflow-hidden border border-cyan-500/30 bg-black aspect-video max-h-[340px] w-full relative">
              {ytActive ? (
                <iframe
                  ref={ytIframeRef}
                  src={`https://www.youtube-nocookie.com/embed/${rec.youtube_id}?autoplay=1&mute=1&enablejsapi=1&playsinline=1&rel=0`}
                  title={rec.title}
                  onLoad={() => {
                    sendYtCmd("mute");
                    sendYtCmd("setPlaybackRate", [speed]);
                    if (audioRef.current && !audioRef.current.paused) {
                      sendYtCmd("seekTo", [audioRef.current.currentTime, true]);
                      sendYtCmd("playVideo");
                    }
                  }}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setYtActive(true);
                    audioRef.current?.play().catch(() => {});
                  }}
                  className="w-full h-full relative group cursor-pointer block"
                  title="Bấm để phát đồng thời Video YouTube, Audio & Transcript"
                >
                  <img
                    src={`https://i.ytimg.com/vi/${rec.youtube_id}/hqdefault.jpg`}
                    alt={rec.title}
                    loading="lazy"
                    className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition"
                  />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/15 transition">
                    <span className="s2t-btn-primary h-14 w-14 rounded-full flex items-center justify-center shadow-2xl">
                      <Play className="h-6 w-6 ml-0.5" />
                    </span>
                  </span>
                </button>
              )}
            </div>
          )}
          <audio
            ref={(el) => { audioRef.current = el; }}
            src={`/audio.php?id=${rec.id}${useEnhanced ? "&enhanced=1" : ""}`}
            onPlay={() => {
              setPlaying(true);
              if (rec?.media_type === "youtube" && rec?.youtube_id) {
                if (!ytActive) setYtActive(true);
                sendYtCmd("mute");
                sendYtCmd("seekTo", [audioRef.current?.currentTime || 0, true]);
                sendYtCmd("setPlaybackRate", [speed]);
                sendYtCmd("playVideo");
              }
            }}
            onPause={() => {
              setPlaying(false);
              sendYtCmd("pauseVideo");
            }}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || rec.duration_sec)}
            onTimeUpdate={(e) => setCurTime(e.currentTarget.currentTime)}
            className="hidden"
          />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={togglePlay} className="s2t-btn-primary h-11 w-11 rounded-full flex items-center justify-center cursor-pointer">
              {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ml-0.5" />}
            </button>
            <button type="button" onClick={() => seekTo(curTime - 5, false)} className="p-2 rounded-xl border border-cyan-500/30 hover:bg-accent cursor-pointer" title="Lùi 5 giây">
              <RotateCcw className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => seekTo(curTime + 5, false)} className="p-2 rounded-xl border border-cyan-500/30 hover:bg-accent cursor-pointer" title="Tới 5 giây">
              <RotateCw className="h-4 w-4" />
            </button>
            <div className="font-mono text-sm font-semibold min-w-[105px]">
              {fmtTime(curTime)} <span className="text-muted-foreground">/ {fmtTime(duration)}</span>
            </div>
            <div className="inline-flex items-center rounded-xl border border-cyan-500/30 bg-background overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  const v = Math.max(0.5, Number((speed - 0.25).toFixed(2)));
                  setSpeed(v);
                  if (audioRef.current) audioRef.current.playbackRate = v;
                  sendYtCmd("setPlaybackRate", [v]);
                }}
                className="px-2 py-1.5 text-xs font-bold hover:bg-accent cursor-pointer"
                title="Giảm tốc độ"
              >
                −
              </button>
              <S2TSelect compact value={String(speed)} onChange={(val) => { const v = Number(val); setSpeed(v); if (audioRef.current) audioRef.current.playbackRate = v; sendYtCmd("setPlaybackRate", [v]); }} ariaLabel="Tốc độ phát" className="w-[78px] font-mono font-bold" options={[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5].map((v) => ({ value: String(v), label: String(v) + "x" }))} />
              <button
                type="button"
                onClick={() => {
                  const v = Math.min(2.5, Number((speed + 0.25).toFixed(2)));
                  setSpeed(v);
                  if (audioRef.current) audioRef.current.playbackRate = v;
                  sendYtCmd("setPlaybackRate", [v]);
                }}
                className="px-2 py-1.5 text-xs font-bold hover:bg-accent cursor-pointer"
                title="Tăng tốc độ"
              >
                +
              </button>
            </div>

            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-cyan-500/30 bg-background">
              <button
                type="button"
                onClick={() => {
                  const next = !muted;
                  setMuted(next);
                  if (audioRef.current) audioRef.current.muted = next;
                }}
                className="cursor-pointer"
                title={muted ? "Bật âm thanh" : "Tắt tiếng"}
              >
                {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  setMuted(v === 0);
                  if (audioRef.current) {
                    audioRef.current.volume = v;
                    audioRef.current.muted = v === 0;
                  }
                }}
                aria-label="Âm lượng"
                className="w-20 accent-cyan-400 cursor-pointer"
              />
              <span className="font-mono text-[11px] text-muted-foreground w-8 text-right">{Math.round((muted ? 0 : volume) * 100)}%</span>
            </div>

            <button
              type="button"
              disabled={transcribing}
              onClick={handleRetranscribe}
              className="s2t-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              title="Chạy AI Transcript (chép lời & tách người nói lại cho bản ghi này)"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {transcribing ? "Đang chạy Transcript..." : "Chạy Transcript"}
            </button>

            <button
              type="button"
              disabled={enhancing}
              onClick={handleEnhanceVoice}
              className="s2t-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              title="Lọc tiếng ồn, gió, quạt & làm rõ giọng nói"
            >
              <Wand2 className="h-3.5 w-3.5" />
              {enhancing ? "Đang lọc ồn..." : "Làm rõ giọng (Enhance)"}
            </button>

            {hasEnhanced && (
              <div className="inline-flex rounded-xl border border-cyan-500/35 overflow-hidden text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setUseEnhanced(false)}
                  className={`px-2.5 py-1 cursor-pointer ${!useEnhanced ? "s2t-pill-active" : "bg-background"}`}
                >
                  Gốc
                </button>
                <button
                  type="button"
                  onClick={() => setUseEnhanced(true)}
                  className={`px-2.5 py-1 cursor-pointer ${useEnhanced ? "s2t-pill-active" : "bg-background"}`}
                >
                  Đã lọc ồn
                </button>
              </div>
            )}

            <div className="flex-1 min-w-[220px]">
              <canvas
                ref={canvasRef}
                width={760}
                height={56}
                onClick={(e) => {
                  if (!duration) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  seekTo(ratio * duration, true);
                }}
                className="w-full h-14 rounded-xl bg-background/80 border border-cyan-500/25 cursor-pointer block"
                title="Bấm trực tiếp lên sóng âm để tua"
              />
            </div>
          </div>
        </section>
            <aside className="space-y-4">
            {/* AI Summary */}
            <div className="s2t-card rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-sm flex items-center gap-1.5"><Sparkles className="h-4 w-4 text-cyan-400" /> Tóm tắt AI</h3>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/25">{rec.ai_provider || "9router/j"}</span>
                  <button type="button" onClick={() => setTab("summary")} className="text-[11px] font-semibold text-cyan-400 hover:underline cursor-pointer">Xem đầy đủ</button>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-foreground/90 whitespace-pre-line line-clamp-5">{rec.ai_summary || "Chưa có tóm tắt AI. Bấm nút bên dưới để phân tích bằng 9Router (j)."}</p>
              <div className="flex flex-wrap gap-1.5">
                {(rec.ai_tags || []).map((tg) => (
                  <span key={tg} className="px-2 py-0.5 rounded-full text-[11px] font-semibold s2t-pill">#{tg}</span>
                ))}
              </div>
              <button type="button" disabled={analyzing} onClick={() => requestAiAction({ type: "summarize" })} className="w-full py-1.5 rounded-xl text-xs font-semibold s2t-pill cursor-pointer disabled:opacity-60">
                {analyzing ? "Đang phân tích & tóm tắt AI..." : "↻ Phân tích & Tóm tắt AI lại"}
              </button>
            </div>

            {/* Speaker Diarization Rename */}
            <div className="s2t-card rounded-2xl p-4 space-y-2.5">
              <h3 className="font-bold text-sm flex items-center gap-1.5"><Users className="h-4 w-4" /> Phân biệt Người nói</h3>
              <p className="text-xs text-muted-foreground">Đổi tên hàng loạt cho toàn bộ phân đoạn &amp; tệp .SRT:</p>
              {uniqueSpeakers.map((sp, idx) => (
                <div key={sp} className="flex items-center gap-1.5">
                  <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${idx % 2 === 0 ? "bg-cyan-400" : "bg-violet-400"}`} />
                  <input
                    type="text"
                    value={speakerDrafts[sp] ?? sp}
                    onChange={(e) => setSpeakerDrafts({ ...speakerDrafts, [sp]: e.target.value })}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-cyan-500/30 bg-background text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleRenameSpeaker(sp)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold s2t-pill cursor-pointer"
                  >
                    Đổi
                  </button>
                </div>
              ))}
            </div>

            {/* Timestamped Notes */}
            <div className="s2t-card rounded-2xl p-4 space-y-3">
              <h3 className="font-bold text-sm flex items-center gap-1.5"><StickyNote className="h-4 w-4" /> Ghi chú theo mốc thời gian</h3>
              <form onSubmit={handleAddNote} className="space-y-2">
                <textarea
                  rows={2}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={`Ghi chú tại mốc ${fmtTime(curTime)}...`}
                  className="w-full px-2.5 py-2 rounded-xl border border-cyan-500/30 bg-background text-xs"
                />
                <button type="submit" className="s2t-btn-primary w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer">
                  <BookmarkPlus className="h-3.5 w-3.5" /> Lưu ghi chú tại {fmtTime(curTime)}
                </button>
              </form>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {notes.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Chưa có ghi chú nào.</p>
                ) : (
                  notes.map((n) => (
                    <div key={n.id} className="p-2.5 rounded-xl bg-background/70 border border-border/70 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <button type="button" onClick={() => seekTo(n.start_time, true)} className="font-mono font-bold text-cyan-400 hover:underline cursor-pointer">
                          {fmtTime(n.start_time)}
                        </button>
                        <button type="button" onClick={() => handleDeleteNote(n.id)} className="p-1 hover:text-red-400 cursor-pointer">
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <p className="text-foreground/90">{n.content}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </aside>
          </div>
          <div data-testid="s2t-transcript-col" className="lg:col-span-7 space-y-4">
            
            <div className="s2t-card rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTab("sync")}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${tab === "sync" ? "s2t-pill-active" : "s2t-pill"}`}
                  >
                    Lời chép đồng bộ (Nhảy theo âm thanh)
                  </button>
                  <button
                    type="button"
                    data-testid="s2t-tab-summary"
                    onClick={() => setTab("summary")}
                    className={`inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${tab === "summary" ? "s2t-pill-active" : "s2t-pill"}`}
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Phân tích &amp; Tóm tắt AI
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab("edit")}
                    className={`inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${tab === "edit" ? "s2t-pill-active" : "s2t-pill"}`}
                  >
                    <Edit3 className="h-3.5 w-3.5" /> Hiệu đính toàn văn
                  </button>
                </div>

                {/* AI Provider Config */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAiModalOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold border border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20 cursor-pointer"
                    title="Chọn Model AI (Google Gemini / Groq / Ollama Local)"
                  >
                    <KeyRound className="h-3.5 w-3.5" /> AI: {aiCfg.provider.toUpperCase()}
                  </button>
                </div>
              </div>

              {tab === "summary" ? (
                <div data-testid="s2t-ai-summary-panel" className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border/70">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-cyan-400" />
                      <h3 className="text-sm font-bold">Báo cáo Phân tích &amp; Tóm tắt AI</h3>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                        {rec.ai_provider || "9router/j"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!rec.ai_summary}
                        onClick={() => { navigator.clipboard.writeText(rec.ai_summary || ""); showToast("Đã sao chép bản tóm tắt AI!"); }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-cyan-500/30 hover:bg-accent text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <Copy className="h-3.5 w-3.5" /> Sao chép
                      </button>
                      <button
                        type="button"
                        data-testid="s2t-run-analyze-btn"
                        disabled={analyzing}
                        onClick={() => requestAiAction({ type: "summarize" })}
                        className="s2t-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {analyzing ? "Đang phân tích (9Router j)..." : "Phân tích & Tóm tắt AI"}
                      </button>
                    </div>
                  </div>

                  {analyzing ? (
                    <div className="p-6 rounded-xl border border-cyan-500/30 bg-cyan-500/5 text-center space-y-2">
                      <div className="text-sm font-bold text-cyan-400">Đang tổng hợp ý chính &amp; hành động bằng 9Router (j)...</div>
                      <p className="text-xs text-muted-foreground">Thường mất 3–10 giây tùy độ dài bản ghi.</p>
                    </div>
                  ) : rec.ai_summary ? (
                    <div className="space-y-4">
                      {rec.ai_summary.split(/\n(?=(?:Ý chính nổi bật:|Ghi nhớ & Hành động:))/g).map((block, bIdx) => {
                        const lines = block.trim().split("\n").filter(Boolean);
                        const first = lines[0] || "";
                        const isSection = first.endsWith(":");
                        const heading = isSection ? first.slice(0, -1) : "Tổng quan nội dung";
                        const bodyLines = isSection ? lines.slice(1) : lines;
                        const bullets = bodyLines.filter((l) => l.trim().startsWith("- "));
                        return (
                          <div key={bIdx} className="p-4 rounded-xl border border-cyan-500/25 bg-background/70 space-y-2">
                            <div className="text-xs font-bold uppercase tracking-wider text-cyan-400">{heading}</div>
                            {bullets.length > 0 ? (
                              <ul className="space-y-1.5 text-sm leading-relaxed text-foreground/95 list-disc pl-5">
                                {bullets.map((b, i) => <li key={i}>{b.replace(/^\s*-\s*/, "")}</li>)}
                              </ul>
                            ) : (
                              <p className="text-sm leading-relaxed text-foreground/95 whitespace-pre-line">{bodyLines.join("\n")}</p>
                            )}
                          </div>
                        );
                      })}
                      {(rec.ai_tags || []).length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <span className="text-xs font-semibold text-muted-foreground">Thẻ thông minh:</span>
                          {(rec.ai_tags || []).map((tg) => (
                            <span key={tg} className="px-2.5 py-1 rounded-full text-xs font-semibold s2t-pill">#{tg}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-6 rounded-xl border border-dashed border-cyan-500/35 text-center space-y-3">
                      <p className="text-sm text-muted-foreground">Bản ghi này chưa có báo cáo Phân tích &amp; Tóm tắt AI.</p>
                      <button
                        type="button"
                        onClick={() => requestAiAction({ type: "summarize" })}
                        className="s2t-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" /> Chạy Phân tích &amp; Tóm tắt AI ngay
                      </button>
                    </div>
                  )}
                </div>
              ) : tab === "sync" ? (
                <>
                  {/* S2T Simultaneous Multi-Language Bar + TTS + Glossary */}
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-background/70 border border-border/70">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-semibold text-muted-foreground mr-1">Dịch đồng thời (tối đa 3):</span>
                      {(["en", "vi", "ja", "ko", "zh", "fr"] as const).map((lg) => {
                        const on = multiLangs.includes(lg);
                        return (
                          <button key={lg} type="button" onClick={() => { if (on) setMultiLangs(multiLangs.filter((x) => x !== lg)); else if (multiLangs.length < 3) setMultiLangs([...multiLangs, lg]); }} className={`px-2 py-0.5 rounded-md font-mono font-bold uppercase cursor-pointer transition ${on ? "s2t-pill-active" : "s2t-pill opacity-70 hover:opacity-100"}`}>
                            {lg}
                          </button>
                        );
                      })}
                      <button type="button" disabled={translating || multiLangs.length === 0} onClick={() => requestAiAction({ type: "translate_multi", targets: multiLangs })} className="s2t-btn-primary px-2.5 py-1 rounded-lg font-bold text-xs cursor-pointer disabled:opacity-50">
                        Dịch {multiLangs.length} ngôn ngữ
                      </button>
                    </div>
                    <button type="button" onClick={() => handleSpeakText(translatedFull || rec.effective_transcript, transLang === "en" ? "en-US" : "vi-VN")} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-cyan-500/35 hover:bg-accent text-xs font-semibold cursor-pointer" title="Đọc to bản dịch / lời chép bằng giọng nói TTS offline">
                      <Volume2 className="h-3.5 w-3.5" /> Đọc TTS
                    </button>
                  </div>

                  {glossaryOpen && (
                    <div className="p-3 rounded-xl border border-violet-500/35 bg-background/80 space-y-2.5 s2t-animate-in">
                      <div className="text-xs font-bold flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5"><BookOpen className="h-3.5 w-3.5" /> Từ điển thuật ngữ chuyên ngành (Glossary — tự chuẩn hóa khi dịch)</span>
                        <span className="text-muted-foreground font-normal">{glossaryRules.length} quy tắc</span>
                      </div>
                      <form onSubmit={handleSaveGlossary} className="flex flex-wrap gap-2">
                        <input value={gFind} onChange={(e) => setGFind(e.target.value)} placeholder="Từ gốc (VD: Katalulia)" className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-lg border border-cyan-500/30 bg-background text-xs" />
                        <input value={gRep} onChange={(e) => setGRep(e.target.value)} placeholder="Thay bằng (VD: Catalunya)" className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-lg border border-cyan-500/30 bg-background text-xs" />
                        <button type="submit" className="s2t-btn-primary px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer">Thêm</button>
                      </form>
                      {glossaryRules.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {glossaryRules.map((r, i) => (
                            <span key={i} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-violet-500/15 border border-violet-500/30">
                              <span className="font-mono">{r.find}</span> → <span className="font-bold text-cyan-300">{r.replace}</span>
                              <button type="button" onClick={() => handleDeleteGlossary(i)} className="hover:text-rose-400 cursor-pointer"><X className="h-3 w-3" /></button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* In-Transcript Word Search */}
                  <div className="relative">
                    <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={wordQuery}
                      onChange={(e) => setWordQuery(e.target.value)}
                      placeholder="Tìm từ ngay trong lời chép bản ghi này (VD: An, FastAPI, Google Meet)..."
                      className="w-full pl-9 pr-4 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm"
                    />
                  </div>

                  {/* Multi-Speaker Synced Follow-Along Segments */}
                  <div ref={transcriptBoxRef} onMouseUp={handleTranscriptMouseUp} className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1 select-text relative">
                    {segments.map((seg, idx) => {
                      const spk = seg.speaker || "Người nói 1";
                      const spkNum = uniqueSpeakers.indexOf(spk);
                      const isActive = idx === activeIdx;
                      const isFirst = spkNum % 2 === 0;
                      if (wordQuery.trim() && !seg.text.toLowerCase().includes(wordQuery.trim().toLowerCase())) {
                        return null;
                      }
                      return (
                        <div
                          key={idx}
                          ref={(el) => { segRefs.current[idx] = el; }}
                          onDoubleClick={() => seekTo(seg.start, true)}
                          title="Nhấn đúp chuột để phát đoạn thoại này · Bôi đen chữ để thêm vào Ghi chú"
                          className={`p-3.5 rounded-xl border cursor-text transition-all ${
                            isActive
                              ? "border-cyan-400 bg-gradient-to-r from-cyan-500/15 via-blue-500/15 to-violet-500/15 shadow-lg scale-[1.01]"
                              : "border-border/70 bg-background/60 hover:border-cyan-500/45"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                isFirst
                                  ? "bg-cyan-500/18 text-cyan-300 border border-cyan-400/40"
                                  : "bg-violet-500/18 text-violet-300 border border-violet-400/40"
                              }`}
                            >
                              ● {spk}
                            </span>
                            <span className="font-mono text-xs text-muted-foreground">
                              {fmtTime(seg.start)} – {fmtTime(seg.end)} {isActive ? "🔊 Đang nói" : ""}
                            </span>
                          </div>
                          {editingSegIdx === idx ? (
                            <div className="space-y-2 mt-1" onClick={(ev) => ev.stopPropagation()}>
                              <textarea
                                rows={2}
                                value={editingSegText}
                                onChange={(e) => setEditingSegText(e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-cyan-400 bg-background text-sm"
                              />
                              <div className="flex gap-1.5 justify-end">
                                <button type="button" onClick={() => setEditingSegIdx(null)} className="px-2.5 py-1 rounded-lg text-xs border border-border cursor-pointer">Hủy</button>
                                <button type="button" onClick={() => handleSaveInlineSegment(idx)} className="s2t-btn-primary px-3 py-1 rounded-lg text-xs font-bold cursor-pointer">Lưu câu này</button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-2">
                              <p
                                className="text-sm leading-relaxed flex-1"
                                dangerouslySetInnerHTML={{ __html: highlightText(seg.text, wordQuery) }}
                              />
                              <button
                                type="button"
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  setEditingSegIdx(idx);
                                  setEditingSegText(seg.text);
                                }}
                                title="Sửa trực tiếp câu này nếu nhận dạng sai"
                                className="shrink-0 p-1.5 rounded-lg border border-cyan-500/25 hover:bg-accent cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                          {Object.entries(multiSegs).map(([lg, map]) => map[idx] ? (
                            <div key={lg} className="mt-1.5 pt-1.5 border-t border-border/50 text-xs text-violet-300 flex items-start gap-2">
                              <span className="px-1.5 py-0.5 rounded bg-violet-500/20 font-mono font-bold uppercase text-[10px] shrink-0">{lg}</span>
                              <span>{map[idx]}</span>
                            </div>
                          ) : null)}
                          {translatedSegs[idx] && (
                            <p className="mt-2 pt-2 border-t border-border/50 text-xs text-cyan-300/90 italic">
                              🌐 {translatedSegs[idx]}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {translatedFull && (
                    <div className="rounded-xl p-3.5 border border-violet-500/30 bg-violet-500/8 text-xs space-y-1">
                      <div className="font-bold s2t-gradient-text">
                        🌐 Bản dịch toàn văn ({transLang?.toUpperCase()} · {transProvider})
                      </div>
                      <p className="text-foreground/90 leading-relaxed">{translatedFull}</p>
                    </div>
                  )}
                </>
              ) : (
                <form onSubmit={handleSaveEdit} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-1">Tiêu đề bản ghi</label>
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted-foreground mb-1">Nội dung lời chép (sửa &amp; cập nhật chỉ mục tìm kiếm ngay)</label>
                    <textarea
                      rows={10}
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-cyan-500/30 bg-background text-sm leading-relaxed"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">
                      {rec.transcript_edited_at ? `Hiệu đính gần nhất: ${rec.transcript_edited_at}` : "Bản nháp ASR"}
                    </span>
                    <button type="submit" className="s2t-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer">
                      <Save className="h-4 w-4" /> Lưu lời chép
                    </button>
                  </div>
                </form>
              )}
            </div>
          
          </div>
        </div>
      </main>
      {aiModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setAiModalOpen(false)}>
          <div className="w-full max-w-lg rounded-2xl bg-card border border-cyan-500/40 p-6 shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold flex items-center gap-2"><KeyRound className="h-4 w-4" /> Chọn Model AI Tóm tắt &amp; Dịch (Local nhẹ / API Key)</h2>
              <button type="button" onClick={() => setAiModalOpen(false)} className="p-1 rounded-lg hover:bg-accent cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <p className="text-xs text-muted-foreground">
              Mặc định dùng <strong>9Router (model j)</strong> tự động sẵn dùng, hoặc chuyển sang <strong>Google Gemini</strong>, <strong>Groq</strong>, <strong>Ollama Local</strong>.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                { id: "9router", label: "9Router (model j — Mặc định)" },
                { id: "gemini", label: "Google Gemini Free API" },
                { id: "groq", label: "Groq Free (Llama 3.3 70B)" },
                { id: "ollama", label: "Ollama Local (Qwen2.5 / Gemma3)" },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAiCfg({ ...aiCfg, provider: opt.id })}
                  className={`p-2.5 rounded-xl text-xs font-bold text-left cursor-pointer ${aiCfg.provider === opt.id ? "s2t-pill-active" : "s2t-pill"}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {(aiCfg.provider === "gemini" || aiCfg.provider === "groq") && (
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Nhập {aiCfg.provider === "gemini" ? "Google Gemini API Key" : "Groq API Key"} (miễn phí):
                </label>
                <input
                  type="password"
                  value={aiCfg.api_key}
                  onChange={(e) => setAiCfg({ ...aiCfg, api_key: e.target.value })}
                  placeholder={aiCfg.provider === "gemini" ? "AIzaSy..." : "gsk_..."}
                  className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm font-mono"
                />
                <p className="text-[11px] text-cyan-400 mt-1">
                  Lấy key miễn phí tại: {aiCfg.provider === "gemini" ? "aistudio.google.com/apikey" : "console.groq.com/keys"}
                </p>
              </div>
            )}

            {aiCfg.provider === "ollama" && (
              <div className="space-y-2.5">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">Địa chỉ Ollama Local</label>
                  <input
                    type="text"
                    value={aiCfg.ollama_url}
                    onChange={(e) => setAiCfg({ ...aiCfg, ollama_url: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">Model nhẹ khuyên dùng (hỗ trợ Tiếng Việt &amp; máy yếu/mobile)</label>
                  <S2TSelect value={aiCfg.ollama_model} onChange={(v) => setAiCfg({ ...aiCfg, ollama_model: v })} ariaLabel="" className="w-full" options={[{ value: "qwen2.5:1.5b", label: "Qwen2.5-1.5B (~1.1GB — Tiếng Việt tốt nhất &lt;2B)" }, { value: "gemma3:1b", label: "Gemma-3-1B (~700MB — Siêu nhẹ, tóm tắt nhanh)" }, { value: "qwen2.5:0.5b", label: "Qwen2.5-0.5B (~400MB — Chạy mượt trên điện thoại)" }, { value: "smollm2:1.7b", label: "SmolLM2-1.7B (~1.1GB — Tối ưu thiết bị biên)" }]} />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAiModalOpen(false)} className="px-4 py-2 rounded-xl text-xs border border-border cursor-pointer">Đóng</button>
              <button type="button" onClick={() => saveAiCfg(aiCfg)} className="s2t-btn-primary px-4 py-2 rounded-xl text-xs font-bold cursor-pointer">{pendingAiAction ? "Xác nhận & Chạy ngay" : "Lưu cấu hình AI"}</button>
            </div>
          </div>
        </div>
      )}
      <S2TMemoryChatbot />
    </div>
  );
}
