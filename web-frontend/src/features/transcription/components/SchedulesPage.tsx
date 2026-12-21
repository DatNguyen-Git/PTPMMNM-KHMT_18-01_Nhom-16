import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Bell,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Download,
  ExternalLink,
  Headphones,
  LogOut,
  Mail,
  Plus,
  Puzzle,
  Send,
  Square,
  Trash2,
  Video,
} from "lucide-react";
import { Header } from "@/components/Header";
import { S2TSelect } from "@/components/S2TSelect";
import { FloatingTranscriptPiP } from "@/components/FloatingTranscriptPiP";

interface ScheduleItem {
  id: number;
  title: string;
  platform: string;
  meeting_url: string;
  scheduled_at: string;
  duration_min: number;
  notes: string;
  status: string;
  notify_email?: string;
  remind_before_min?: number;
  google_event_id?: string;
  google_event_link?: string;
  email_sent?: boolean;
}

interface GoogleUser {
  email: string;
  name: string;
  picture: string;
  auth_mode: string;
  has_oauth_token: boolean;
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
  const [notifyEmail, setNotifyEmail] = useState("");
  const [remindBeforeMin, setRemindBeforeMin] = useState("15");
  const [googleUser, setGoogleUser] = useState<GoogleUser | null>(null);
  const [googleOauthReady, setGoogleOauthReady] = useState(false);
  const [googleClientId, setGoogleClientId] = useState(() => localStorage.getItem("s2t_google_client_id") || "");
  const [googleConnectOpen, setGoogleConnectOpen] = useState(false);
  const [quickEmail, setQuickEmail] = useState("");
  const [quickName, setQuickName] = useState("");
  const [sendingEmailId, setSendingEmailId] = useState<number | null>(null);
  const [notifPerm, setNotifPerm] = useState<string>(() => (typeof Notification !== "undefined" ? Notification.permission : "unsupported"));
  const [activeReminder, setActiveReminder] = useState<{ id: number; title: string; platform: string; meeting_url?: string; when: string } | null>(null);
  const notifiedIdsRef = useRef<Set<number>>(new Set());
  const [toast, setToast] = useState<string | null>(null);

  // Built-in Live Tab Audio Capture (Google Meet / Discord / Zoom without needing extension!)
  const [capturing, setCapturing] = useState(false);
  const [savingCall, setSavingCall] = useState(false);
  const [capSec, setCapSec] = useState(0);
  const [capTitle, setCapTitle] = useState("Cuộc họp Google Meet / Discord");
  const [liveSegs, setLiveSegs] = useState<Array<{ start: number; end: number; speaker: string; text: string }>>([]);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunkTimerRef = useRef<number | null>(null);
  const liveStreamRef = useRef<MediaStream | null>(null);
  const capSecRef = useRef(0);
  const liveSegsRef = useRef<Array<{ start: number; end: number; speaker: string; text: string }>>([]);
  const liveFeedRef = useRef<HTMLDivElement | null>(null);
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

  const loadGoogleStatus = async () => {
    try {
      const res = await fetch("/api.php?action=google_status");
      const json = await res.json();
      if (json.ok) {
        setGoogleOauthReady(Boolean(json.oauth_configured));
        if (json.client_id) setGoogleClientId(String(json.client_id));
        setGoogleUser(json.user || null);
        if (json.user?.email) {
          setNotifyEmail((prev) => prev || json.user.email);
        }
      }
    } catch {}
  };

  const playReminderChime = () => {
    try {
      const ctx = new AudioContext();
      const nowT = ctx.currentTime;
      [587.33, 880].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, nowT + idx * 0.16);
        gain.gain.setValueAtTime(0.08, nowT + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.001, nowT + idx * 0.16 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(nowT + idx * 0.16);
        osc.stop(nowT + idx * 0.16 + 0.36);
      });
    } catch {}
  };

  const triggerScheduleReminder = (item: { id: number; title: string; platform: string; meeting_url?: string; when: string }) => {
    setActiveReminder(item);
    playReminderChime();
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        new Notification(`S2T Nhắc lịch họp: ${item.title}`, {
          body: `${item.platform} · ${item.when}`,
          icon: "/s2t-logo.png",
        });
      } catch {}
    }
  };

  const requestBrowserNotifications = async () => {
    if (typeof Notification === "undefined") {
      showToast("Trình duyệt không hỗ trợ thông báo đẩy.");
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === "granted") {
      showToast("Đã bật thông báo nhắc lịch trên trình duyệt!");
    } else {
      showToast("Bạn đã từ chối quyền thông báo trình duyệt.");
    }
  };

  const launchRealGoogleGisPopup = async (cid: string) => {
    const cleanCid = cid.trim();
    if (!cleanCid) return false;
    localStorage.setItem("s2t_google_client_id", cleanCid);
    setGoogleClientId(cleanCid);
    if (!(window as any).google?.accounts?.oauth2) {
      await new Promise<void>((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "https://accounts.google.com/gsi/client";
        s.async = true;
        s.onload = () => resolve();
        s.onerror = () => reject(new Error("Không tải được Google Identity Services"));
        document.head.appendChild(s);
      });
    }
    const client = (window as any).google.accounts.oauth2.initTokenClient({
      client_id: cleanCid,
      scope: "openid email profile https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/gmail.send",
      callback: async (resp: any) => {
        if (resp?.access_token) {
          const r = await fetch("/api.php?action=google_connect_token", {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
            body: JSON.stringify({ access_token: resp.access_token }),
          });
          const j = await r.json();
          if (j.ok && j.user) {
            setGoogleUser(j.user);
            setNotifyEmail(j.user.email);
            setGoogleConnectOpen(false);
            showToast(`Đã đăng nhập Google thật (${j.user.email}) — tự động đồng bộ Calendar & gửi Gmail!`);
          } else {
            showToast(j.error || "Không xác thực được phiên Google.");
          }
        }
      },
    });
    client.requestAccessToken({ prompt: "select_account consent" });
    return true;
  };

  useEffect(() => {
    // Live reminder engine: checks every second if any upcoming schedule enters remind_before_min window
    for (const it of items) {
      if (it.status === "completed" || notifiedIdsRef.current.has(it.id)) continue;
      const diff = new Date(it.scheduled_at).getTime() - now;
      if (isNaN(diff)) continue;
      const remMs = Math.max(1, Number(it.remind_before_min || 15)) * 60000;
      if (diff <= remMs && diff >= -10 * 60000) {
        notifiedIdsRef.current.add(it.id);
        const label = diff <= 0 ? "Đã đến giờ họp!" : `Còn ${Math.max(1, Math.ceil(diff / 60000))} phút nữa`;
        triggerScheduleReminder({ id: it.id, title: it.title, platform: it.platform, meeting_url: it.meeting_url, when: label });
        if (it.notify_email && !it.email_sent && googleUser?.has_oauth_token) {
          fetch(`/api.php?action=schedule_send_email&id=${it.id}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
            body: JSON.stringify({}),
          }).then(() => loadSchedules()).catch(() => {});
        }
      }
    }
  }, [now, items, googleUser]);

  useEffect(() => {
    loadSchedules();
    loadGoogleStatus();
    const params = new URLSearchParams(window.location.search);
    if (params.get("google") === "connected") {
      showToast("Đã đăng nhập Google thành công! Lịch hẹn mới sẽ tự động đồng bộ Google Calendar & gửi Email.");
      window.history.replaceState({}, "", "/schedules");
    } else if (params.get("google_error")) {
      showToast("Lỗi đăng nhập Google: " + params.get("google_error"));
      window.history.replaceState({}, "", "/schedules");
    }
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const handleGoogleLoginClick = async () => {
    if (googleOauthReady) {
      const res = await fetch("/api.php?action=google_auth_url");
      const json = await res.json();
      if (json.ok && json.url) {
        window.location.href = json.url;
        return;
      }
    }
    if (googleClientId.trim()) {
      try {
        await launchRealGoogleGisPopup(googleClientId.trim());
        return;
      } catch (err: any) {
        showToast(err?.message || "Không mở được popup Google Sign-In.");
      }
    }
    setGoogleConnectOpen(true);
  };

  const handleQuickGoogleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickEmail.trim()) return;
    const res = await fetch("/api.php?action=google_connect_token", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
      body: JSON.stringify({ email: quickEmail.trim(), name: quickName.trim() || quickEmail.trim().split("@")[0] }),
    });
    const json = await res.json();
    if (json.ok && json.user) {
      setGoogleUser(json.user);
      setNotifyEmail(json.user.email);
      setGoogleConnectOpen(false);
      showToast(`Đã liên kết tài khoản Google (${json.user.email}) cho nhắc lịch & Email!`);
    } else {
      showToast(json.error || "Không thể liên kết tài khoản Google.");
    }
  };

  const handleGoogleDisconnect = async () => {
    await fetch("/api.php?action=google_disconnect", { method: "POST", headers: { "X-User-Role": "editor" } });
    setGoogleUser(null);
    showToast("Đã đăng xuất tài khoản Google khỏi S2T.");
  };

  const handleSendScheduleEmail = async (id: number) => {
    setSendingEmailId(id);
    try {
      const res = await fetch(`/api.php?action=schedule_send_email&id=${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (json.ok) {
        showToast(json.message || "Đã xử lý gửi email nhắc lịch!");
        loadSchedules();
        if (!json.email_sent && json.gmail_compose_url) {
          window.open(json.gmail_compose_url, "_blank", "noopener,noreferrer");
        }
      } else {
        showToast(json.error || "Không thể gửi email nhắc lịch.");
      }
    } finally {
      setSendingEmailId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const res = await fetch("/api.php?action=schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
      body: JSON.stringify({
        title,
        platform,
        meeting_url: meetingUrl,
        scheduled_at: scheduledAt,
        duration_min: durationMin,
        notes,
        notify_email: notifyEmail.trim(),
        remind_before_min: Number(remindBeforeMin) || 15,
      }),
    });
    const json = await res.json();
    if (json.ok) {
      setTitle(""); setMeetingUrl(""); setNotes("");
      showToast(json.google_sync?.message || "Đã đặt lịch hẹn họp & thiết lập nhắc qua Email!");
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

  const startLiveChunkLoop = (audioStream: MediaStream) => {
    const runSlice = () => {
      if (!liveStreamRef.current || !liveStreamRef.current.active) return;
      try {
        const sliceChunks: Blob[] = [];
        const sliceMr = new MediaRecorder(audioStream, { mimeType: "audio/webm" });
        sliceMr.ondataavailable = (ev) => { if (ev.data.size > 0) sliceChunks.push(ev.data); };
        sliceMr.onstop = async () => {
          if (!sliceChunks.length) return;
          const blob = new Blob(sliceChunks, { type: "audio/webm" });
          if (blob.size < 1200) return;
          const fd = new FormData();
          fd.append("audio", new File([blob], `tab_chunk_${Date.now()}.webm`, { type: "audio/webm" }));
          try {
            const res = await fetch("/api.php?action=live_chunk", { method: "POST", body: fd });
            const json = await res.json();
            const txt = String(json?.text || "").trim();
            if (json?.ok && txt && !txt.includes("đã được nhận dạng thành công")) {
              const endS = capSecRef.current;
              const startS = Math.max(0, endS - 4);
              const nextSeg = { start: startS, end: endS, speaker: "Cuộc gọi Tab", text: txt };
              liveSegsRef.current = [...liveSegsRef.current, nextSeg];
              setLiveSegs(liveSegsRef.current);
              window.setTimeout(() => {
                if (liveFeedRef.current) liveFeedRef.current.scrollTop = liveFeedRef.current.scrollHeight;
              }, 60);
            }
          } catch {}
        };
        sliceMr.start();
        window.setTimeout(() => {
          try { if (sliceMr.state === "recording") sliceMr.stop(); } catch {}
        }, 4500);
      } catch {}
    };
    runSlice();
    chunkTimerRef.current = window.setInterval(runSlice, 5200);
  };

  const toggleTabCapture = async () => {
    if (capturing && recRef.current) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (chunkTimerRef.current) window.clearInterval(chunkTimerRef.current);
      recRef.current.stop();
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
      liveStreamRef.current = audioStream;
      chunksRef.current = [];
      liveSegsRef.current = [];
      setLiveSegs([]);
      setCapSec(0);
      capSecRef.current = 0;

      const mr = new MediaRecorder(audioStream, { mimeType: "audio/webm" });
      recRef.current = mr;
      mr.ondataavailable = (ev) => { if (ev.data.size > 0) chunksRef.current.push(ev.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        liveStreamRef.current = null;
        setSavingCall(true);
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        const finalTitle = capTitle.trim() || `Cuộc gọi ${new Date().toLocaleTimeString("vi-VN")}`;
        showToast("Đang lưu bản thu cuộc gọi vào database S2T & chạy chép lời đầy đủ...");
        try {
          const fd = new FormData();
          fd.append("title", finalTitle);
          fd.append("topic_id", "2");
          fd.append("recorded_at", new Date().toISOString().slice(0, 10));
          fd.append("source_info", "Thu âm cuộc gọi trực tiếp (Tab Capture + Realtime)");
          fd.append("consent_confirmed", "1");
          fd.append("audio", new File([blob], `call_${Date.now()}.webm`, { type: "audio/webm" }));
          const res = await fetch("/api.php?action=upload", { method: "POST", headers: { "X-User-Role": "editor" }, body: fd });
          const json = await res.json();
          if (res.ok && json.ok && json.data) {
            showToast(`Đã lưu bản ghi cuộc gọi vào database S2T (#${json.data.id})!`);
            navigate(`/audio/${json.data.id}`);
            return;
          }
          // Fallback: save accumulated realtime segments to DB if audio upload rejected
          if (liveSegsRef.current.length > 0) {
            const fb = await fetch("/api.php?action=save_live_transcript", {
              method: "POST",
              headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
              body: JSON.stringify({
                title: finalTitle,
                transcript: liveSegsRef.current.map((s) => s.text).join(" "),
                segments: liveSegsRef.current,
                source_info: "Thu âm cuộc gọi trực tiếp (Tab Capture Realtime)",
                duration_sec: Math.max(1, capSecRef.current),
              }),
            });
            const fbj = await fb.json();
            if (fbj.ok && fbj.data) {
              showToast(`Đã lưu lời chép realtime vào database S2T (#${fbj.data.id})!`);
              navigate(`/audio/${fbj.data.id}`);
              return;
            }
          }
          showToast(json.error || "Không thể lưu bản thu cuộc gọi vào database.");
        } catch {
          showToast("Lỗi mạng khi lưu bản thu cuộc gọi về S2T.");
        } finally {
          setSavingCall(false);
        }
      };

      mr.start(1000);
      setCapturing(true);
      startLiveChunkLoop(audioStream);
      timerRef.current = window.setInterval(() => {
        capSecRef.current += 1;
        setCapSec(capSecRef.current);
      }, 1000);
      showToast("Đang thu âm tab cuộc gọi & chép lời realtime! Bạn có thể mở Cửa sổ nổi PiP để xem đè lên Meet/Discord.");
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
              <p className="text-xs text-muted-foreground">Đăng nhập Google để tự động đồng bộ Google Calendar, gửi thông báo nhắc lịch qua Email và thu âm trực tiếp từ tab trình duyệt.</p>
            </div>
          </div>
        </div>

        {/* Active Schedule Reminder Alert Banner */}
        {activeReminder && (
          <div
            data-testid="s2t-active-reminder-banner"
            className="rounded-2xl border border-cyan-400/70 bg-gradient-to-r from-cyan-500/20 via-blue-600/20 to-violet-600/20 p-4 flex flex-wrap items-center justify-between gap-3 shadow-xl"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Bell className="h-5 w-5 text-cyan-400 animate-bounce shrink-0" />
              <div className="min-w-0">
                <div className="font-extrabold text-sm text-foreground">
                  Nhắc lịch họp S2T: {activeReminder.title} ({activeReminder.when})
                </div>
                <div className="text-xs text-muted-foreground">
                  Nền tảng: {activeReminder.platform} · Sẵn sàng thu âm &amp; chép lời realtime!
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {activeReminder.meeting_url && (
                <a
                  href={activeReminder.meeting_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="s2t-btn-primary inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Mở phòng họp
                </a>
              )}
              <button
                type="button"
                onClick={() => setActiveReminder(null)}
                className="px-3 py-1.5 rounded-xl border border-border text-xs font-semibold cursor-pointer"
              >
                Đã xem
              </button>
            </div>
          </div>
        )}

        {/* Google Login & Email Reminder Bar */}
        <section data-testid="s2t-google-card" className="s2t-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4 border border-cyan-500/30">
          <div className="flex items-center gap-3 min-w-0">
            {googleUser?.picture ? (
              <img src={googleUser.picture} alt={googleUser.name} className="h-10 w-10 rounded-xl border border-cyan-400/40 object-cover shrink-0" />
            ) : (
              <div className="h-10 w-10 rounded-xl bg-white/95 flex items-center justify-center shadow-sm shrink-0">
                <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                </svg>
              </div>
            )}
            <div className="min-w-0">
              {googleUser ? (
                <>
                  <div className="font-bold text-sm flex items-center gap-2 flex-wrap">
                    <span>Đã kết nối Google: {googleUser.name}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/35">
                      {googleUser.has_oauth_token ? "OAuth Calendar + Gmail" : "Gmail & Calendar Sync"}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground truncate">{googleUser.email} · Tự động điền email nhắc lịch &amp; đồng bộ Google Calendar</div>
                </>
              ) : (
                <>
                  <div className="font-bold text-sm">Đăng nhập Google để đồng bộ Calendar &amp; nhận Email nhắc lịch</div>
                  <div className="text-xs text-muted-foreground">Liên kết Gmail của bạn để tự động tạo sự kiện Google Calendar, tải file .ICS và gửi thông báo trước giờ họp.</div>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {notifPerm !== "granted" && (
              <button
                type="button"
                onClick={requestBrowserNotifications}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-cyan-500/35 text-xs font-semibold hover:bg-accent cursor-pointer"
              >
                <Bell className="h-3.5 w-3.5 text-cyan-400" /> Bật thông báo
              </button>
            )}
            <button
              type="button"
              data-testid="s2t-test-notify-btn"
              onClick={() => triggerScheduleReminder({ id: 0, title: items[0]?.title || "Cuộc họp kiểm thử S2T", platform: items[0]?.platform || "Google Meet", meeting_url: items[0]?.meeting_url, when: "Kiểm thử thông báo ngay" })}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-violet-500/35 text-xs font-semibold hover:bg-violet-500/10 cursor-pointer"
            >
              <Bell className="h-3.5 w-3.5 text-violet-400" /> Test thông báo
            </button>
            {googleUser ? (
              <button
                type="button"
                data-testid="s2t-google-logout-btn"
                onClick={handleGoogleDisconnect}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-500/40 text-rose-400 hover:bg-rose-500/10 text-xs font-bold cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" /> Đăng xuất Google
              </button>
            ) : (
              <button
                type="button"
                data-testid="s2t-google-login-btn"
                onClick={handleGoogleLoginClick}
                className="s2t-btn-primary inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                <Mail className="h-3.5 w-3.5" /> Đăng nhập bằng Google
              </button>
            )}
          </div>
        </section>

        {googleConnectOpen && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setGoogleConnectOpen(false)}>
            <div className="w-full max-w-md rounded-2xl bg-card border border-cyan-500/40 p-6 shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
              <h2 className="text-base font-bold flex items-center gap-2"><Mail className="h-4 w-4 text-cyan-400" /> Đăng nhập Google (Chọn tài khoản Gmail thật)</h2>

              {/* Option 1: Real Official Google Account Picker Popup (GIS OAuth 2.0) */}
              <div className="p-3.5 rounded-xl border border-cyan-500/30 bg-background/60 space-y-2.5">
                <div className="text-xs font-bold text-cyan-400">Cách 1: Mở cửa sổ chọn tài khoản Google thật (Calendar + Gmail tự động)</div>
                <input
                  type="text"
                  value={googleClientId}
                  onChange={(e) => setGoogleClientId(e.target.value)}
                  placeholder="Dán Google OAuth Client ID (xxx.apps.googleusercontent.com)"
                  className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-xs font-mono"
                />
                <button
                  type="button"
                  disabled={!googleClientId.trim()}
                  onClick={() => launchRealGoogleGisPopup(googleClientId)}
                  className="s2t-btn-primary w-full py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Mở cửa sổ Đăng nhập Google thật (accounts.google.com)
                </button>
                <p className="text-[11px] text-muted-foreground">
                  Tạo miễn phí tại <code>console.cloud.google.com/apis/credentials</code> (Authorized JS origin: <code>http://127.0.0.1:8000</code>).
                </p>
              </div>

              {/* Option 2: Instant Gmail binding without Client ID */}
              <form onSubmit={handleQuickGoogleConnect} className="space-y-2.5 pt-2 border-t border-border">
                <div className="text-xs font-bold text-muted-foreground">Cách 2: Liên kết nhanh bằng Gmail (không cần Client ID)</div>
                <input
                  type="email"
                  required
                  data-testid="s2t-google-email-input"
                  value={quickEmail}
                  onChange={(e) => setQuickEmail(e.target.value)}
                  placeholder="tenban@gmail.com"
                  className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm"
                />
                <input
                  type="text"
                  value={quickName}
                  onChange={(e) => setQuickName(e.target.value)}
                  placeholder="Tên hiển thị (VD: Nguyễn Văn A)"
                  className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm"
                />
                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" onClick={() => setGoogleConnectOpen(false)} className="px-4 py-2 rounded-xl text-xs border border-border cursor-pointer">Đóng</button>
                  <button type="submit" data-testid="s2t-google-connect-submit" className="px-4 py-2 rounded-xl text-xs font-bold s2t-pill cursor-pointer">Liên kết Gmail ngay</button>
                </div>
              </form>
            </div>
          </div>
        )}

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
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={savingCall}
                onClick={toggleTabCapture}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold cursor-pointer disabled:opacity-60 ${
                  capturing ? "bg-red-600 text-white" : "s2t-btn-primary"
                }`}
              >
                {capturing ? <Square className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                {savingCall
                  ? "Đang lưu vào database S2T..."
                  : capturing
                  ? `Dừng & Lưu vào Database (${String(Math.floor(capSec / 60)).padStart(2, "0")}:${String(capSec % 60).padStart(2, "0")})`
                  : "Bắt đầu thu âm Tab cuộc gọi"}
              </button>
              <FloatingTranscriptPiP
                mode="playback"
                title={capTitle || "Cuộc gọi Realtime S2T"}
                segments={liveSegs}
                activeIndex={liveSegs.length - 1}
              />
            </div>

            {(capturing || liveSegs.length > 0) && (
              <div
                data-testid="s2t-call-live-transcript"
                ref={liveFeedRef}
                className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-cyan-500/35 bg-slate-950/90 p-3 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between text-[11px] font-bold text-cyan-400">
                  <span>Transcript Realtime ({liveSegs.length} dòng)</span>
                  {capturing && <span className="animate-pulse text-rose-400">ĐANG THU &amp; CHÉP LỜI...</span>}
                </div>
                {liveSegs.length === 0 ? (
                  <p className="text-slate-400 italic">Đang lắng nghe âm thanh từ tab cuộc gọi (mỗi ~5 giây tự động hiện dòng thoại mới)...</p>
                ) : (
                  liveSegs.map((seg, i) => {
                    const isLast = i === liveSegs.length - 1;
                    const mm = String(Math.floor(seg.start / 60)).padStart(2, "0");
                    const ss = String(Math.floor(seg.start % 60)).padStart(2, "0");
                    return (
                      <div key={i} className={`p-2 rounded-lg border ${isLast ? "border-cyan-400/60 bg-cyan-500/15 text-white font-semibold" : "border-slate-800 bg-slate-900/70 text-slate-300"}`}>
                        <div className="text-[10px] font-mono text-cyan-400 mb-0.5">[{mm}:{ss}] {seg.speaker}</div>
                        <div>{seg.text}</div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Email nhận thông báo nhắc lịch</label>
                <input
                  type="email"
                  value={notifyEmail}
                  onChange={(e) => setNotifyEmail(e.target.value)}
                  placeholder="ban@gmail.com"
                  className="w-full px-3 py-2 rounded-xl border border-cyan-500/30 bg-background text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted-foreground mb-1">Nhắc qua Email trước</label>
                <S2TSelect
                  value={remindBeforeMin}
                  onChange={(v) => setRemindBeforeMin(v)}
                  ariaLabel="Nhắc qua Email trước"
                  className="w-full"
                  options={[
                    { value: "5", label: "Trước 5 phút" },
                    { value: "15", label: "Trước 15 phút" },
                    { value: "30", label: "Trước 30 phút" },
                    { value: "60", label: "Trước 1 giờ" },
                  ]}
                />
              </div>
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
                      <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span>{it.scheduled_at.replace("T", " ")} · {it.duration_min} phút</span>
                        {it.notify_email && (
                          <span className="inline-flex items-center gap-1 text-cyan-400">
                            <Mail className="h-3 w-3" /> {it.notify_email} (trước {it.remind_before_min || 15}p){it.email_sent ? " · Đã gửi" : ""}
                          </span>
                        )}
                        {it.notes ? <span>· {it.notes}</span> : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {it.google_event_link && (
                        <a href={it.google_event_link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold s2t-pill" title="Mở hoặc thêm vào Google Calendar">
                          <CalendarPlus className="h-3.5 w-3.5" /> Google Calendar
                        </a>
                      )}
                      {it.notify_email && (
                        <button
                          type="button"
                          disabled={sendingEmailId === it.id}
                          onClick={() => handleSendScheduleEmail(it.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20 text-violet-300 cursor-pointer disabled:opacity-50"
                          title="Gửi email nhắc lịch ngay"
                        >
                          <Send className="h-3.5 w-3.5" /> {sendingEmailId === it.id ? "Đang gửi..." : "Gửi Email"}
                        </button>
                      )}
                      <a href={`/api.php?action=schedule_ics&id=${it.id}`} className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold border border-cyan-500/30 hover:bg-accent" title="Tải file lịch .ICS có báo nhắc">
                        <Download className="h-3.5 w-3.5" /> .ICS
                      </a>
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
