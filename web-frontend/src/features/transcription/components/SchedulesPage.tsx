import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Bell,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Headphones,
  Plus,
  Puzzle,
  Square,
  Trash2,
  Video,
} from "lucide-react";
import { Header } from "@/components/Header";
import { S2TSelect } from "@/components/S2TSelect";

interface ScheduleItem {
  id: number;
  title: string;
  platform: string;
  meeting_url: string;
  scheduled_at: string;
  duration_min: number;
  notes: string;
  status: string;
}

export function SchedulesPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<ScheduleItem[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [title, setTitle] = useState("");
  const [platform, setPlatform] = useState("Google Meet");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [scheduledAt, setScheduledAt] = useState(() => {
    const d = new Date(Date.now() + 15 * 60000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [durationMin, setDurationMin] = useState(30);
  const [notes, setNotes] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  // Built-in Live Tab Audio Capture (Google Meet / Discord / Zoom without needing extension!)
  const [capturing, setCapturing] = useState(false);
  const [capSec, setCapSec] = useState(0);
  const [capTitle, setCapTitle] = useState("Cuộc họp Google Meet / Discord");
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const showToast = (m: string) => {
    setToast(m);
    window.setTimeout(() => setToast(null), 4000);
  };

  const loadSchedules = async () => {
    const res = await fetch("/api.php?action=schedules");
    const json = await res.json();
    if (json.ok) setItems(json.data || []);
  };

  useEffect(() => {
    loadSchedules();
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const res = await fetch("/api.php?action=schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
      body: JSON.stringify({ title, platform, meeting_url: meetingUrl, scheduled_at: scheduledAt, duration_min: durationMin, notes }),
    });
    const json = await res.json();
    if (json.ok) {
      setTitle(""); setMeetingUrl(""); setNotes("");
      showToast("Đã đặt lịch hẹn họp & hẹn giờ nhắc nhở!");
      loadSchedules();
    }
  };

  const handleDelete = async (id: number) => {
    await fetch(`/api.php?action=schedule_delete&id=${id}`, { method: "POST", headers: { "X-User-Role": "editor" } });
    loadSchedules();
  };

  const handleMarkDone = async (id: number) => {
    await fetch(`/api.php?action=schedule_status&id=${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
      body: JSON.stringify({ status: "completed" }),
    });
    loadSchedules();
  };

  const toggleTabCapture = async () => {
    if (capturing && recRef.current) {
      recRef.current.stop();
      if (timerRef.current) window.clearInterval(timerRef.current);
      setCapturing(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
      const audioTracks = stream.getAudioTracks();
      if (!audioTracks.length) {
        stream.getTracks().forEach((t) => t.stop());
        showToast("Hãy tick chọn 'Share tab audio / Chia sẻ âm thanh tab' khi chọn tab Google Meet hoặc Discord!");
        return;
      }
      const audioStream = new MediaStream(audioTracks);
      chunksRef.current = [];
      setCapSec(0);
      const mr = new MediaRecorder(audioStream, { mimeType: "audio/webm" });
      recRef.current = mr;
      mr.ondataavailable = (ev) => { if (ev.data.size > 0) chunksRef.current.push(ev.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        const fd = new FormData();
        fd.append("title", capTitle.trim() || `Cuộc gọi ${new Date().toLocaleTimeString("vi-VN")}`);
        fd.append("topic_id", "2");
        fd.append("recorded_at", new Date().toISOString().slice(0, 10));
        fd.append("source_info", "Thu âm cuộc gọi trực tiếp (Tab Capture)");
        fd.append("consent_confirmed", "1");
        fd.append("audio", new File([blob], `call_${Date.now()}.webm`, { type: "audio/webm" }));
        showToast("Đang gửi bản thu cuộc gọi về S2T để chép lời & tách người nói...");
        const res = await fetch("/api.php?action=upload", { method: "POST", headers: { "X-User-Role": "editor" }, body: fd });
        const json = await res.json();
        if (json.ok && json.data) {
          showToast("Đã lưu bản ghi cuộc gọi thành công!");
          navigate(`/audio/${json.data.id}`);
        }
      };
      mr.start();
      setCapturing(true);
      timerRef.current = window.setInterval(() => setCapSec((s) => s + 1), 1000);
    } catch (e: any) {
      showToast(`Đã hủy hoặc trình duyệt từ chối thu tab: ${e?.message || ""}`);
    }
  };

  const countdownLabel = (iso: string) => {
    const diff = new Date(iso).getTime() - now;
    if (isNaN(diff)) return iso;
    if (diff <= 0) return "Đã đến giờ!";
    const mins = Math.floor(diff / 60000);
    const secs = Math.floor((diff % 60000) / 1000);
    if (mins >= 60) return `Còn ${Math.floor(mins / 60)}g ${mins % 60}p`;
    return `Còn ${mins}p ${secs}s`;
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <Header />
      {toast && (
        <div className="fixed top-20 right-5 z-50 px-4 py-2.5 rounded-xl bg-slate-900/95 border border-cyan-400/60 text-cyan-200 text-sm font-semibold shadow-2xl">
          {toast}
        </div>
      )}

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate("/")} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-cyan-500/30 hover:bg-accent text-sm cursor-pointer">
              <ArrowLeft className="h-4 w-4" /> Kho ghi âm
            </button>
            <div>
              <h1 className="text-2xl font-extrabold s2t-gradient-text">Đặt lịch hẹn giờ &amp; Kết nối Google Meet / Discord</h1>
              <p className="text-xs text-muted-foreground">Hẹn giờ ghi âm cuộc họp, đếm ngược tự động và thu âm trực tiếp từ tab trình duyệt hoặc Chrome/Edge Extension.</p>
            </div>
          </div>
        </div>

        {/* Live Call Capture + Extension Box */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="s2t-card rounded-2xl p-5 space-y-3">
            <h2 className="font-bold text-base flex items-center gap-2"><Headphones className="h-5 w-5" /> Thu âm trực tiếp Tab Google Meet / Discord / Zoom</h2>
            <p className="text-xs text-muted-foreground">
              Không cần cài gì thêm: bấm nút bên dưới, chọn tab <strong>Google Meet / Discord / Zoom</strong> và tick <em>"Chia sẻ âm thanh tab"</em> — S2T tự động lưu, chép lời &amp; tách người nói!
            </p>
            <input
              type="text"
              value={capTitle}
              onChange={(e) => setCapTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm"
              placeholder="Tên cuộc gọi..."
            />
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleTabCapture}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold cursor-pointer ${
                  capturing ? "bg-red-600 text-white" : "s2t-btn-primary"
                }`}
              >
                {capturing ? <Square className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                {capturing ? `Dừng & Lưu vào S2T (${String(Math.floor(capSec / 60)).padStart(2, "0")}:${String(capSec % 60).padStart(2, "0")})` : "Bắt đầu thu âm Tab cuộc gọi"}
              </button>
            </div>
          </div>

          <div className="s2t-card rounded-2xl p-5 space-y-2.5">
            <h2 className="font-bold text-base flex items-center gap-2"><Puzzle className="h-5 w-5" /> Tiện ích mở rộng Chrome / Edge (S2T Extension)</h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Mã nguồn Extension Manifest V3 đã có sẵn trong thư mục <code className="px-1.5 py-0.5 rounded bg-background border border-border">browser-extension/</code>:
            </p>
            <ol className="text-xs text-foreground/85 space-y-1 list-decimal list-inside">
              <li>Mở <code>chrome://extensions</code> hoặc <code>edge://extensions</code> → bật <strong>Developer mode</strong>.</li>
              <li>Bấm <strong>Load unpacked</strong> → chọn thư mục <code>browser-extension/</code>.</li>
              <li>Mở Google Meet / Discord → bấm icon <strong>S2T</strong> trên thanh công cụ để thu &amp; đồng bộ trực tiếp về kho S2T!</li>
            </ol>
          </div>
        </section>

        {/* Create Schedule + Upcoming List */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form onSubmit={handleCreate} className="s2t-card rounded-2xl p-5 space-y-3">
            <h2 className="font-bold text-base flex items-center gap-2"><CalendarClock className="h-5 w-5" /> Tạo lịch hẹn &amp; hẹn giờ mới</h2>
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">Tên cuộc họp / lịch ghi âm *</label>
              <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="VD: Họp nhóm BTL trên Google Meet" className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Nền tảng</label>
                <S2TSelect
                  value={platform}
                  onChange={(v) => setPlatform(v)}
                  ariaLabel="Nền tảng cuộc họp"
                  className="w-full"
                  options={[
                    { value: "Google Meet", label: "Google Meet" },
                    { value: "Discord", label: "Discord" },
                    { value: "Zoom", label: "Zoom" },
                    { value: "Microsoft Teams", label: "Microsoft Teams" },
                    { value: "Ghi âm trực tiếp", label: "Ghi âm trực tiếp" },
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Thời lượng (phút)</label>
                <input type="number" min={5} max={240} value={durationMin} onChange={(e) => setDurationMin(Number(e.target.value))} className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">Thời gian bắt đầu *</label>
              <input type="datetime-local" required value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">Link phòng họp (tùy chọn)</label>
              <input type="url" value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} placeholder="https://meet.google.com/..." className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-muted-foreground mb-1">Ghi chú chuẩn bị</label>
              <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Nội dung cần ghi âm..." className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm" />
            </div>
            <button type="submit" className="s2t-btn-primary w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-bold cursor-pointer">
              <Plus className="h-4 w-4" /> Đặt lịch &amp; Hẹn giờ
            </button>
          </form>

          <div className="lg:col-span-2 s2t-card rounded-2xl p-5 space-y-3">
            <h2 className="font-bold text-base flex items-center gap-2"><Bell className="h-5 w-5" /> Danh sách lịch hẹn &amp; Đếm ngược ({items.length})</h2>
            {items.length === 0 ? (
              <p className="text-sm text-muted-foreground py-8 text-center">Chưa có lịch hẹn nào. Tạo lịch bên trái để hẹn giờ họp Google Meet / Discord!</p>
            ) : (
              <div className="space-y-3">
                {items.map((it) => (
                  <div key={it.id} className="p-4 rounded-xl border border-cyan-500/25 bg-background/60 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm">{it.title}</span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold s2t-pill">{it.platform}</span>
                        <span className="font-mono text-xs font-bold text-cyan-400">
                          {it.status === "completed" ? "Đã xong" : countdownLabel(it.scheduled_at)}
                        </span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {it.scheduled_at.replace("T", " ")} · {it.duration_min} phút {it.notes ? `· ${it.notes}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {it.meeting_url && (
                        <a href={it.meeting_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold s2t-pill">
                          <ExternalLink className="h-3.5 w-3.5" /> Mở phòng
                        </a>
                      )}
                      {it.status !== "completed" && (
                        <button onClick={() => handleMarkDone(it.id)} className="p-1.5 rounded-lg border border-cyan-500/30 hover:bg-accent cursor-pointer" title="Đánh dấu hoàn thành">
                          <CheckCircle2 className="h-4 w-4" />
                        </button>
                      )}
                      <button onClick={() => handleDelete(it.id)} className="p-1.5 rounded-lg border border-red-500/30 hover:bg-red-500/15 cursor-pointer" title="Xóa lịch">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
