import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AudioLines,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FolderOpen,
  Grid,
  List,
  Mic,
  Play,
  Plus,
  Search,
  Settings,
  Sparkles,
  Square,
  Tag,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { Header } from "@/components/Header";
import { FloatingTranscriptPiP } from "@/components/FloatingTranscriptPiP";
import { S2TMemoryChatbot } from "@/components/S2TMemoryChatbot";

interface TopicItem {
  id: number;
  name: string;
  description?: string;
}

interface SegmentItem {
  start: number;
  end: number;
  speaker?: string;
  text: string;
}

interface RecordingItem {
  id: number;
  topic_id: number;
  topic_name: string;
  title: string;
  recorded_at: string;
  source_info: string;
  duration_sec: number;
  status: "pending" | "processing" | "done" | "error";
  error_message?: string | null;
  effective_transcript: string;
  snippet_html: string;
  ai_summary: string;
  ai_tags: string[];
  ai_provider: string;
  asr_model: string;
  denoise_applied?: boolean;
  segments: SegmentItem[];
  audio_url: string;
}

function fmtDur(sec: number): string {
  const total = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function fmtDateVi(d: string): string {
  if (!d) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : d;
}

export function Dashboard() {
  const navigate = useNavigate();
  const [topics, setTopics] = useState<TopicItem[]>([]);
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [searchMode, setSearchMode] = useState<"hybrid" | "keyword">("hybrid");
  const [selectedTopic, setSelectedTopic] = useState<string>("");
  const [selectedStatus, setSelectedStatus] = useState<string>("");
  const [selectedTag, setSelectedTag] = useState<string>("");
  const [sortBy, setSortBy] = useState<string>("newest");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);

  // Upload & Mic modal state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadTab, setUploadTab] = useState<"file" | "youtube">("file");
  const [ytUrl, setYtUrl] = useState("");
  const [upTitle, setUpTitle] = useState("");
  const [upTopic, setUpTopic] = useState("1");
  const [upDate, setUpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [upSource, setUpSource] = useState("Tự thu nhóm 16");
  const [upDenoise, setUpDenoise] = useState(false);
  const [upConsent, setUpConsent] = useState(true);
  const [upFile, setUpFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [recordingMic, setRecordingMic] = useState(false);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // New topic quick input
  const [newTopicName, setNewTopicName] = useState("");
  const [organizing, setOrganizing] = useState(false);
  const [transcribingId, setTranscribingId] = useState<number | null>(null);

  const showToast = (msg: string, err = false) => {
    setToast({ msg, err });
    window.setTimeout(() => setToast(null), 4000);
  };

  const handleRetranscribe = async (id: number) => {
    setTranscribingId(id);
    showToast("Đang chạy ASR Transcript (chép lời & tách người nói)...");
    try {
      const res = await fetch(`/api.php?action=retry&id=${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
        body: "{}",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Chép lời thất bại");
      showToast("✅ Đã chép lời (Transcript) thành công!");
      await loadRecordings();
    } catch (e: any) {
      showToast(e?.message || "Lỗi chạy Transcript", true);
    } finally {
      setTranscribingId(null);
    }
  };

  const handleAiOrganize = async () => {
    setOrganizing(true);
    try {
      const res = await fetch("/api.php?action=ai_organize", {
        method: "POST",
        headers: { "X-User-Role": "editor" },
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Phân loại AI thất bại");
      if (Array.isArray(json.topics)) setTopics(json.topics);
      if (Array.isArray(json.data)) setRecordings(json.data);
      showToast(`✨ AI đã tự động phân loại & sắp xếp ${json.updated ?? 0} bản ghi vào các chủ đề thông minh!`);
    } catch (e: any) {
      showToast(e?.message || "Lỗi phân loại bằng AI", true);
    } finally {
      setOrganizing(false);
    }
  };

  const loadTopics = async () => {
    const res = await fetch("/api.php?action=topics");
    const json = await res.json();
    if (json.ok) {
      setTopics(json.data || []);
      if (json.data?.length && !upTopic) setUpTopic(String(json.data[0].id));
    }
  };

  const loadRecordings = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        action: "search",
        q: query.trim(),
        topic_id: selectedTopic,
        status: selectedStatus,
        tag: selectedTag,
        sort: sortBy,
        mode: searchMode,
      });
      const res = await fetch(`/api.php?${params.toString()}`);
      const json = await res.json();
      if (json.ok) setRecordings(json.data || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTopics();
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      loadRecordings();
    }, 180);
    return () => window.clearTimeout(t);
  }, [query, searchMode, selectedTopic, selectedStatus, selectedTag, sortBy]);

  // Derived KPI stats (OpenTranscribe-inspired)
  const stats = useMemo(() => {
    const total = recordings.length;
    const done = recordings.filter((r) => r.status === "done").length;
    const totalSec = recordings.reduce((acc, r) => acc + Number(r.duration_sec || 0), 0);
    const allTags = new Set<string>();
    const allSpeakers = new Set<string>();
    for (const r of recordings) {
      (r.ai_tags || []).forEach((t) => allTags.add(t));
      (r.segments || []).forEach((s) => {
        if (s.speaker) allSpeakers.add(`${r.id}:${s.speaker}`);
      });
    }
    return { total, done, totalSec, tagList: Array.from(allTags).slice(0, 12), speakerCount: allSpeakers.size };
  }, [recordings]);

  const toggleMic = async () => {
    if (recordingMic && mediaRecRef.current) {
      mediaRecRef.current.stop();
      setRecordingMic(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunksRef.current = [];
      const mr = new MediaRecorder(stream);
      mediaRecRef.current = mr;
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        const f = new File([blob], `s2t_mic_${Date.now()}.webm`, { type: blob.type });
        setUpFile(f);
        if (!upTitle) setUpTitle(`Bản thu trực tiếp ${new Date().toLocaleTimeString("vi-VN")}`);
        showToast(`Đã ghi âm xong (${(blob.size / 1024).toFixed(1)} KB) — sẵn sàng chép lời!`);
      };
      mr.start();
      setRecordingMic(true);
    } catch (e: any) {
      showToast(`Không thể truy cập Micro: ${e?.message || "Từ chối quyền"}`, true);
    }
  };

  const handleYoutubeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ytUrl.trim()) {
      showToast("Vui lòng dán đường dẫn YouTube hợp lệ.", true);
      return;
    }
    setUploading(true);
    try {
      const res = await fetch("/api.php?action=import_youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
        body: JSON.stringify({ url: ytUrl.trim(), title: upTitle.trim(), topic_id: Number(upTopic || 1) }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Không thể nhập từ YouTube");
      setUploadOpen(false);
      setYtUrl("");
      setUpTitle("");
      showToast("Đã tải âm thanh từ YouTube, chép lời & phân tích AI thành công!");
      await loadRecordings();
    } catch (err: any) {
      showToast(err?.message || "Lỗi tải YouTube", true);
    } finally {
      setUploading(false);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!upFile) {
      showToast("Vui lòng chọn tệp âm thanh hoặc thu âm trực tiếp.", true);
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("title", upTitle.trim() || upFile.name);
      fd.append("topic_id", upTopic || "1");
      fd.append("recorded_at", upDate);
      fd.append("source_info", upSource);
      fd.append("consent_confirmed", upConsent ? "1" : "0");
      if (upDenoise) fd.append("denoise", "1");
      fd.append("audio", upFile);

      const res = await fetch("/api.php?action=upload", {
        method: "POST",
        headers: { "X-User-Role": "editor" },
        body: fd,
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Tải lên thất bại");
      setUploadOpen(false);
      setUpTitle("");
      setUpFile(null);
      showToast("Đã tải lên, chép lời & phân tích AI thành công!");
      await loadRecordings();
    } catch (err: any) {
      showToast(err?.message || "Lỗi tải lên", true);
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: number, title: string) => {
    if (!window.confirm(`Xác nhận gỡ bản ghi "${title}"? Cả tệp âm thanh và kết quả tìm kiếm sẽ bị xóa đồng bộ.`)) return;
    const res = await fetch(`/api.php?action=delete&id=${id}`, {
      method: "POST",
      headers: { "X-User-Role": "editor" },
    });
    const json = await res.json();
    if (json.ok) {
      showToast(`Đã gỡ bản ghi #${id}.`);
      loadRecordings();
    } else {
      showToast(json.error || "Không thể xóa bản ghi", true);
    }
  };

  const handleAnalyze = async (id: number) => {
    showToast("Đang chạy AI tóm tắt & gắn Smart Tags...");
    const res = await fetch(`/api.php?action=analyze&id=${id}`, {
      method: "POST",
      headers: { "X-User-Role": "editor" },
    });
    const json = await res.json();
    if (json.ok) {
      showToast("Đã cập nhật Tóm tắt AI & Smart Tags!");
      loadRecordings();
    } else {
      showToast(json.error || "Không thể phân tích AI", true);
    }
  };

  const handleCreateTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTopicName.trim()) return;
    const res = await fetch("/api.php?action=topics", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
      body: JSON.stringify({ name: newTopicName.trim() }),
    });
    const json = await res.json();
    if (json.ok) {
      setNewTopicName("");
      showToast(`Đã thêm chủ đề "${json.data.name}"`);
      loadTopics();
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <Header
        onFileSelect={() => setUploadOpen(true)}
        onRecordStart={() => setUploadOpen(true)}
        onQuickTranscription={() => setUploadOpen(true)}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed top-20 right-5 z-50 px-4 py-3 rounded-xl shadow-2xl border text-sm font-semibold backdrop-blur-md ${
            toast.err
              ? "bg-red-950/90 border-red-500/60 text-red-200"
              : "bg-slate-900/95 border-cyan-400/60 text-cyan-200"
          }`}
        >
          {toast.msg}
        </div>
      )}

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* HERO BANNER — S2T Brand Identity + Quick Actions (Speakr + OpenTranscribe merged) */}
        <section className="relative overflow-hidden rounded-2xl border border-cyan-500/30 bg-card p-6 sm:p-7 shadow-xl">
          <div
            className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full opacity-25 blur-3xl"
            style={{ background: "linear-gradient(135deg, #06b6d4, #3b82f6, #8b5cf6)" }}
          />
          <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
            <div className="flex items-start sm:items-center gap-4">
              <img
                src="/s2t-logo.png"
                alt="S2T"
                className="h-14 sm:h-16 w-auto object-contain drop-shadow-[0_0_18px_rgba(6,182,212,0.45)]"
              />
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold s2t-pill mb-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>S2T Studio · Đề tài 10 · Nhóm 16</span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                  Kho ghi âm AI — <span className="s2t-gradient-text">Chép lời, Tách người nói &amp; Tra cứu</span>
                </h1>
                <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
                  Hỗ trợ nhận dạng tiếng Việt (faster-whisper / Groq / Gemini), khử nhiễu MVSEP, phân tách nhiều người nói, tóm tắt AI &amp; tìm kiếm ngữ nghĩa tức thì.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="s2t-btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Tải ghi âm / Thu âm
              </button>
              <button
                type="button"
                onClick={() => navigate("/schedules")}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium border border-cyan-500/30 bg-background/60 hover:bg-accent cursor-pointer"
              >
                <Clock className="h-4 w-4" />
                Lịch hẹn &amp; Meet/Discord
              </button>
              <button
                type="button"
                onClick={() => navigate("/settings")}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium border border-cyan-500/30 bg-background/60 hover:bg-accent cursor-pointer"
              >
                <Settings className="h-4 w-4" />
                Cài đặt
              </button>
              <button
                type="button"
                disabled={organizing}
                onClick={handleAiOrganize}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm font-bold border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-600 dark:text-cyan-300 cursor-pointer"
                title="AI tự động phân loại chủ đề, gắn thẻ và sắp xếp toàn bộ kho file đã lưu"
              >
                <Sparkles className="h-4 w-4" />
                {organizing ? "Đang phân loại AI..." : "Phân loại & Sắp xếp AI"}
              </button>
              <FloatingTranscriptPiP mode="live" onSaved={loadRecordings} />
              <button type="button" onClick={() => navigate("/overlay")} className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm font-semibold border border-cyan-500/35 bg-background/60 hover:bg-accent cursor-pointer" title="Mở OBS Browser-Source Overlay (Livestream / Họp / Lớp học)">OBS Overlay</button>
              <a
                href="http://127.0.0.1:8002"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium border border-violet-500/30 bg-background/60 hover:bg-accent"
              >
                <ExternalLink className="h-4 w-4" />
                Embed Demo
              </a>
            </div>
          </div>
        </section>

        {/* 4 KPI STAT CARDS (OpenTranscribe-inspired) */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="s2t-card rounded-2xl p-4 flex items-center gap-3.5">
            <div className="h-11 w-11 rounded-xl flex items-center justify-center bg-cyan-500/12 border border-cyan-500/25">
              <AudioLines className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs text-muted-foreground font-medium">Tổng bản ghi</div>
              <div className="text-2xl font-extrabold font-mono">{stats.total}</div>
            </div>
          </div>
          <div className="s2t-card rounded-2xl p-4 flex items-center gap-3.5">
            <div className="h-11 w-11 rounded-xl flex items-center justify-center bg-blue-500/12 border border-blue-500/25">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs text-muted-foreground font-medium">Đã chép lời &amp; AI</div>
              <div className="text-2xl font-extrabold font-mono">{stats.done}</div>
            </div>
          </div>
          <div className="s2t-card rounded-2xl p-4 flex items-center gap-3.5">
            <div className="h-11 w-11 rounded-xl flex items-center justify-center bg-indigo-500/12 border border-indigo-500/25">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs text-muted-foreground font-medium">Tổng thời lượng</div>
              <div className="text-2xl font-extrabold font-mono">{fmtDur(stats.totalSec)}</div>
            </div>
          </div>
          <div className="s2t-card rounded-2xl p-4 flex items-center gap-3.5">
            <div className="h-11 w-11 rounded-xl flex items-center justify-center bg-violet-500/12 border border-violet-500/25">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs text-muted-foreground font-medium">Người nói / Thẻ AI</div>
              <div className="text-2xl font-extrabold font-mono">
                {stats.speakerCount} <span className="text-sm text-muted-foreground">/ {stats.tagList.length}</span>
              </div>
            </div>
          </div>
        </section>

        {/* SMART SEARCH, TOPIC PILLS, SMART TAGS & SORT BAR (Speakr-inspired) */}
        <section className="s2t-card rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm kiếm từ khóa, tên riêng hoặc ngữ nghĩa... (Ctrl + K)"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-cyan-500/30 bg-background text-sm focus:outline-none focus:ring-2 focus:ring-cyan-400"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={searchMode}
                onChange={(e) => setSearchMode(e.target.value as "hybrid" | "keyword")}
                aria-label="Chế độ tìm kiếm"
                className="px-3 py-2.5 rounded-xl border border-cyan-500/30 bg-background text-sm font-medium"
              >
                <option value="hybrid">✨ AI Hybrid (Từ khóa + Ngữ nghĩa)</option>
                <option value="keyword">🔍 Từ khóa chính xác</option>
              </select>
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                aria-label="Lọc trạng thái"
                className="px-3 py-2.5 rounded-xl border border-cyan-500/30 bg-background text-sm"
              >
                <option value="">Mọi trạng thái</option>
                <option value="done">Hoàn thành</option>
                <option value="processing">Đang xử lý</option>
                <option value="error">Lỗi</option>
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                aria-label="Sắp xếp"
                className="px-3 py-2.5 rounded-xl border border-cyan-500/30 bg-background text-sm"
              >
                <option value="newest">Sắp xếp: Mới nhất</option>
                <option value="oldest">Cũ nhất</option>
                <option value="duration_desc">Thời lượng giảm dần</option>
                <option value="duration_asc">Thời lượng tăng dần</option>
                <option value="title_asc">Tên A → Z</option>
              </select>
              <div className="inline-flex rounded-xl border border-cyan-500/30 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  title="Xem dạng lưới"
                  className={`p-2.5 cursor-pointer ${viewMode === "grid" ? "s2t-pill-active" : "bg-background"}`}
                >
                  <Grid className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  title="Xem dạng danh sách"
                  className={`p-2.5 cursor-pointer ${viewMode === "list" ? "s2t-pill-active" : "bg-background"}`}
                >
                  <List className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Topic Filter Pills + Quick Add Topic */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground mr-1">
                <FolderOpen className="h-3.5 w-3.5" /> Chủ đề:
              </span>
              <button
                type="button"
                onClick={() => setSelectedTopic("")}
                className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                  selectedTopic === "" ? "s2t-pill-active" : "s2t-pill"
                }`}
              >
                Tất cả
              </button>
              {topics.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTopic(String(t.id))}
                  className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer ${
                    selectedTopic === String(t.id) ? "s2t-pill-active" : "s2t-pill"
                  }`}
                >
                  {t.name}
                </button>
              ))}
            </div>
            <form onSubmit={handleCreateTopic} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newTopicName}
                onChange={(e) => setNewTopicName(e.target.value)}
                placeholder="+ Chủ đề mới..."
                className="px-2.5 py-1 rounded-lg border border-cyan-500/30 bg-background text-xs w-36"
              />
              <button type="submit" className="px-2.5 py-1 rounded-lg text-xs font-semibold s2t-pill cursor-pointer">
                Tạo
              </button>
            </form>
          </div>

          {/* Smart Tags Filter Bar */}
          {stats.tagList.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground mr-1">
                <Tag className="h-3.5 w-3.5" /> Thẻ AI (Smart Tags):
              </span>
              {selectedTag && (
                <button
                  type="button"
                  onClick={() => setSelectedTag("")}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-500/15 text-red-400 border border-red-500/30 cursor-pointer"
                >
                  Bỏ lọc #{selectedTag} <X className="h-3 w-3" />
                </button>
              )}
              {stats.tagList.map((tg) => (
                <button
                  key={tg}
                  type="button"
                  onClick={() => setSelectedTag(selectedTag === tg ? "" : tg)}
                  className={`px-2.5 py-0.5 rounded-full text-xs font-semibold cursor-pointer ${
                    selectedTag === tg ? "s2t-pill-active" : "s2t-pill"
                  }`}
                >
                  #{tg}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* RECORDINGS GRID / LIST (Rich Speakr + Scriberr Cards) */}
        <section>
          {loading ? (
            <div className="text-center py-14 text-muted-foreground text-sm">Đang tải thư viện ghi âm S2T...</div>
          ) : recordings.length === 0 ? (
            <div className="s2t-card rounded-2xl p-12 text-center space-y-3">
              <AudioLines className="h-10 w-10 mx-auto" />
              <h3 className="text-lg font-bold">Chưa có bản ghi âm nào phù hợp</h3>
              <p className="text-sm text-muted-foreground">
                Hãy tải lên tệp âm thanh mới hoặc thu âm trực tiếp từ Micro để S2T tự động chép lời và phân tích AI.
              </p>
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="s2t-btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
              >
                <Upload className="h-4 w-4" /> Tải bản ghi đầu tiên
              </button>
            </div>
          ) : (
            <div className={viewMode === "grid" ? "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4" : "space-y-3"}>
              {recordings.map((rec) => {
                const speakers = Array.from(new Set((rec.segments || []).map((s) => s.speaker).filter(Boolean)));
                const statusVi =
                  rec.status === "done"
                    ? "Hoàn thành"
                    : rec.status === "error"
                    ? "Lỗi ASR"
                    : rec.status === "processing"
                    ? "Đang xử lý"
                    : "Chờ xử lý";
                return (
                  <article
                    key={rec.id}
                    onClick={() => navigate(`/audio/${rec.id}`)}
                    className="s2t-card s2t-studio-card s2t-animate-in rounded-2xl p-5 cursor-pointer flex flex-col justify-between gap-3.5"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-9 w-9 rounded-xl shrink-0 flex items-center justify-center bg-gradient-to-br from-cyan-500/15 via-blue-500/15 to-violet-500/15 border border-cyan-500/30">
                            <AudioLines className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-bold text-base leading-snug truncate" title={rec.title}>
                              {rec.title}
                            </h3>
                            <div className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                              <span>{rec.topic_name}</span>
                              <span>·</span>
                              <span>{fmtDateVi(rec.recorded_at)}</span>
                              <span>·</span>
                              <span className="font-mono">{fmtDur(rec.duration_sec)}</span>
                            </div>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                            rec.status === "done"
                              ? "bg-cyan-500/15 text-cyan-400 border border-cyan-500/30"
                              : rec.status === "error"
                              ? "bg-red-500/15 text-red-400 border border-red-500/30"
                              : "bg-violet-500/15 text-violet-400 border border-violet-500/30"
                          }`}
                        >
                          {statusVi}
                        </span>
                      </div>

                      {/* Highlighted Transcript Snippet */}
                      <div
                        className="text-xs sm:text-sm text-muted-foreground line-clamp-2 leading-relaxed"
                        dangerouslySetInnerHTML={{ __html: rec.snippet_html || "<em>(Chưa có lời chép)</em>" }}
                      />

                      {/* AI Summary Box (Speakr-inspired) */}
                      {rec.ai_summary && (
                        <div className="rounded-xl p-2.5 text-xs bg-gradient-to-r from-cyan-500/8 via-blue-500/8 to-violet-500/8 border border-cyan-500/20">
                          <div className="font-semibold s2t-gradient-text mb-0.5 flex items-center gap-1">
                            <Sparkles className="h-3 w-3" /> Tóm tắt AI
                          </div>
                          <p className="text-foreground/85 line-clamp-2">{rec.ai_summary}</p>
                        </div>
                      )}

                      {/* Smart Tags + Speaker Count */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {speakers.length > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-violet-500/15 text-violet-300 border border-violet-500/30">
                            <Users className="h-3 w-3" /> {speakers.length} người nói
                          </span>
                        )}
                        {(rec.ai_tags || []).slice(0, 4).map((tg) => (
                          <button
                            key={tg}
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setSelectedTag(tg);
                            }}
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold s2t-pill cursor-pointer"
                          >
                            #{tg}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Card Action Footer */}
                    <div
                      className="flex items-center justify-between pt-3 border-t border-border/60 gap-2"
                      onClick={(ev) => ev.stopPropagation()}
                    >
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => navigate(`/audio/${rec.id}`)}
                          className="s2t-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5" /> Nghe
                        </button>
                        <button
                          type="button"
                          disabled={transcribingId === rec.id}
                          onClick={() => handleRetranscribe(rec.id)}
                          title="Chạy AI Transcript (chép lời & tách người nói)"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-600 dark:text-cyan-300 cursor-pointer"
                        >
                          <AudioLines className="h-3.5 w-3.5" />
                          {transcribingId === rec.id ? "Đang chép..." : "Transcript"}
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleAnalyze(rec.id)}
                          title="Phân tích AI lại"
                          className="p-1.5 rounded-lg border border-cyan-500/25 hover:bg-accent cursor-pointer"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                        </button>
                        <a
                          href={`/api.php?action=export&id=${rec.id}&format=srt`}
                          title="Tải phụ đề .SRT"
                          className="p-1.5 rounded-lg border border-cyan-500/25 hover:bg-accent"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleDelete(rec.id, rec.title)}
                          title="Gỡ bản ghi"
                          className="p-1.5 rounded-lg border border-red-500/25 hover:bg-red-500/15 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* UPLOAD & LIVE MICROPHONE MODAL */}
      {uploadOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !uploading && setUploadOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-card border border-cyan-500/35 p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <img src="/s2t-logo.png" alt="S2T" className="h-7 w-auto" />
                <h2 className="text-lg font-bold">Tải ghi âm / Thu trực tiếp vào S2T</h2>
              </div>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="p-1.5 rounded-lg hover:bg-accent cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex gap-2 border-b border-border/60 pb-2.5">
              <button
                type="button"
                onClick={() => setUploadTab("file")}
                className={`flex-1 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${uploadTab === "file" ? "s2t-pill-active" : "s2t-pill"}`}
              >
                📁 Tải tệp / Thu Micro
              </button>
              <button
                type="button"
                onClick={() => setUploadTab("youtube")}
                className={`flex-1 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${uploadTab === "youtube" ? "s2t-pill-active" : "s2t-pill"}`}
              >
                ▶ Nhập từ Link YouTube
              </button>
            </div>

            {uploadTab === "youtube" ? (
              <form onSubmit={handleYoutubeSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">Đường dẫn YouTube (tối đa 120s đầu) *</label>
                  <input
                    type="url"
                    required
                    value={ytUrl}
                    onChange={(e) => setYtUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=... hoặc https://youtu.be/..."
                    className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">Tiêu đề tùy chỉnh (để trống để tự lấy từ YouTube)</label>
                  <input
                    type="text"
                    value={upTitle}
                    onChange={(e) => setUpTitle(e.target.value)}
                    placeholder="VD: Bài giảng IELTS / Video hội thảo..."
                    className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">Chủ đề</label>
                  <select
                    value={upTopic}
                    onChange={(e) => setUpTopic(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm"
                  >
                    {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setUploadOpen(false)} className="px-4 py-2 rounded-xl text-sm border border-border hover:bg-accent cursor-pointer">Hủy</button>
                  <button type="submit" disabled={uploading} className="s2t-btn-primary px-5 py-2 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50">
                    {uploading ? "Đang tải YouTube & chép lời..." : "Tải từ YouTube & Chép lời AI"}
                  </button>
                </div>
              </form>
            ) : (
            <form onSubmit={handleUploadSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Tên bản ghi *</label>
                <input
                  type="text"
                  required
                  value={upTitle}
                  onChange={(e) => setUpTitle(e.target.value)}
                  placeholder="VD: Phỏng vấn sinh viên An"
                  className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">Chủ đề *</label>
                  <select
                    value={upTopic}
                    onChange={(e) => setUpTopic(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm"
                  >
                    {topics.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-muted-foreground mb-1">Ngày thu *</label>
                  <input
                    type="date"
                    required
                    value={upDate}
                    onChange={(e) => setUpDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Nguồn bản ghi</label>
                <input
                  type="text"
                  value={upSource}
                  onChange={(e) => setUpSource(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">
                  Tệp âm thanh (WAV, MP3, OGG, FLAC, M4A, WEBM · ≤ 120s) *
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={(e) => setUpFile(e.target.files?.[0] || null)}
                    className="flex-1 text-xs px-2.5 py-2 rounded-xl border border-cyan-500/30 bg-background"
                  />
                  <button
                    type="button"
                    onClick={toggleMic}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                      recordingMic ? "bg-red-600 text-white" : "s2t-pill"
                    }`}
                  >
                    {recordingMic ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                    {recordingMic ? "Dừng thu" : "Thu Micro"}
                  </button>
                </div>
                {upFile && <p className="text-xs text-cyan-400 mt-1">Đã chọn: {upFile.name}</p>}
              </div>

              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={upDenoise}
                  onChange={(e) => setUpDenoise(e.target.checked)}
                  className="mt-0.5"
                />
                <span>Khử nhiễu &amp; tách giọng nói trước khi chép lời (MVSEP Free API)</span>
              </label>

              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={upConsent}
                  onChange={(e) => setUpConsent(e.target.checked)}
                  className="mt-0.5"
                />
                <span>Tôi xác nhận người nói đã đồng ý cho phép lưu trữ và xử lý bản ghi âm này.</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUploadOpen(false)}
                  className="px-4 py-2 rounded-xl text-sm border border-border hover:bg-accent cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  className="s2t-btn-primary px-5 py-2 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {uploading ? "Đang chép lời & phân tích AI..." : "Tải lên & Chép lời AI"}
                </button>
              </div>
            </form>
            )}
          </div>
        </div>
      )}
      <S2TMemoryChatbot />
    </div>
  );
}
