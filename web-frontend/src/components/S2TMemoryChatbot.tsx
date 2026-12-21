import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bot, Send, X, ShieldCheck, ExternalLink, Sparkles } from "lucide-react";

interface ChatMatch {
  id: number;
  title: string;
  topic: string;
  score: number;
  start: number;
  speaker: string;
  snippet: string;
}

interface ChatMsg {
  role: "user" | "assistant";
  text: string;
  in_scope?: boolean;
  matches?: ChatMatch[];
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function S2TMemoryChatbot() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: "assistant",
      in_scope: true,
      text: "Xin chào! Tôi là Trợ lý Trí nhớ S2T. Nếu bạn quên tên file nhưng nhớ mang máng 1 câu thoại hoặc chủ đề trong bản ghi/video, hãy nhập vào đây — tôi chỉ tìm & trả lời các nội dung thuộc ứng dụng S2T!",
      matches: [],
    },
  ]);

  const sendQuery = async (qText?: string) => {
    const q = (qText ?? input).trim();
    if (!q || loading) return;
    setMessages((prev) => [...prev, { role: "user", text: q }]);
    if (!qText) setInput("");
    setLoading(true);
    try {
      const res = await fetch("/api.php?action=chat_search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q }),
      });
      const json = await res.json();
      if (json.ok && json.data) {
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            in_scope: json.data.in_scope !== false,
            text: json.data.answer || "Đã tìm kiếm xong trong kho S2T.",
            matches: Array.isArray(json.data.matches) ? json.data.matches : [],
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", in_scope: true, text: json.error || "Không thể kết nối Trợ lý S2T lúc này." },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", in_scope: true, text: "Lỗi mạng khi kết nối Trợ lý S2T." },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed bottom-5 right-5 z-50">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex items-center gap-2 px-4 py-3 rounded-full bg-gradient-to-r from-cyan-500 via-blue-600 to-violet-600 text-white font-bold text-sm shadow-xl hover:scale-105 transition cursor-pointer"
          title="Chatbot S2T: Tìm file khi quên tên nhưng nhớ nội dung thoại"
        >
          <Bot className="w-5 h-5" />
          <span>Trợ lý S2T</span>
        </button>
      ) : (
        <div className="w-[380px] max-w-[94vw] h-[520px] max-h-[82vh] bg-white dark:bg-slate-900 border border-cyan-500/40 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          <div className="bg-gradient-to-r from-cyan-500 via-blue-600 to-violet-600 px-4 py-3 flex items-center justify-between text-white">
            <div className="flex items-center gap-2">
              <Bot className="w-5 h-5" />
              <div>
                <div className="font-bold text-sm leading-tight">Trợ lý Trí nhớ S2T</div>
                <div className="text-[11px] opacity-90 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" /> 9Router (j) · Chỉ trả lời trong kho S2T
                </div>
              </div>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="p-1 rounded hover:bg-white/20">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 flex flex-wrap gap-1.5">
            {["khu metro", "tiếng gió ồn", "triều đại trung hoa"].map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => sendQuery(chip)}
                className="text-[11px] px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/20"
              >
                <Sparkles className="w-2.5 h-2.5 inline mr-1" />
                {chip}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
            {messages.map((m, i) => (
              <div key={i} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                <div
                  className={`max-w-[90%] rounded-xl px-3 py-2 whitespace-pre-line leading-relaxed ${
                    m.role === "user"
                      ? "bg-gradient-to-r from-cyan-500 to-blue-600 text-white"
                      : m.in_scope === false
                      ? "bg-amber-50 dark:bg-amber-950/50 border border-amber-400/50 text-amber-900 dark:text-amber-200"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  }`}
                >
                  {m.text}
                </div>
                {m.matches && m.matches.length > 0 && (
                  <div className="mt-1.5 w-full space-y-1.5">
                    {m.matches.map((hit) => (
                      <button
                        key={`${hit.id}-${hit.start}`}
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          navigate(`/audio/${hit.id}`);
                        }}
                        className="w-full text-left p-2.5 rounded-xl border border-cyan-500/30 bg-white dark:bg-slate-950 hover:border-cyan-400 transition shadow-sm"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-white truncate">{hit.title}</span>
                          <span className="shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-300">
                            {fmtSec(hit.start)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2 mt-1">
                          “{hit.snippet}”
                        </div>
                        <div className="text-[10px] text-blue-600 dark:text-cyan-400 font-semibold mt-1 flex items-center gap-1">
                          Mở bản ghi & nhảy tới đoạn thoại <ExternalLink className="w-3 h-3" />
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {loading && <div className="text-xs text-slate-400 italic">Đang lục tìm trí nhớ trong kho S2T...</div>}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendQuery();
            }}
            className="p-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Nhập câu thoại bạn nhớ (không cần nhớ tên file)..."
              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent text-xs focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="p-2 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 text-white disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
