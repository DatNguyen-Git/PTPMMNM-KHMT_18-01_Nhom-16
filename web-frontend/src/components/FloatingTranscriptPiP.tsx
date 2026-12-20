import { useEffect, useRef, useState } from "react";
import { PictureInPicture2, X } from "lucide-react";

export interface TranscriptSegment { start: number; end: number; speaker?: string; text: string; translated_text?: string; }
interface Props { mode: "playback" | "live"; title?: string; activeSpeaker?: string; activeText?: string; activeTranslation?: string; activeIndex?: number; segments?: TranscriptSegment[]; onSaved?: () => void; }
const esc = (v) => String(v||"").replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]||c));
const time = (s) => `${Math.floor(s/60).toString().padStart(2,"0")}:${Math.floor(s%60).toString().padStart(2,"0")}`;

export function FloatingTranscriptPiP({ mode, title = "PhiÃªn thu trá»±c tiáº¿p S2T", activeSpeaker = "", activeText = "", activeTranslation = "", activeIndex = -1, segments = [], }: Props) {
  const [open, setOpen] = useState(false);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const pipRef = useRef(null);
  const close = () => { setOpen(false); setFallbackOpen(false); try { pipRef.current?.close(); } catch {} pipRef.current = null; };
  const cards = () => {
    const rows = segments.length ? segments : (activeText ? [{ start: 0, end: 0, speaker: activeSpeaker, text: activeText, translated_text: activeTranslation }] : []);
    return rows.map((seg, i) => `<article data-segment="${i}" style="margin:0 0 9px;padding:10px;border-radius:10px;background:rgba(15,23,42,.85);border:1px solid ${i === activeIndex ? '#06B6D4' : 'rgba(71,85,105,.65)'};${i === activeIndex ? 'box-shadow:0 0 0 1px rgba(6,182,212,.25)' : ''}"><div style="display:flex;align-items:center;gap:7px;margin-bottom:5px"><span style="font-size:11px;color:#67e8f9;font-weight:800">${esc(seg.speaker || 'NgÆ°á»���i nÃ³i')}</span><span style="font-size:11px;color:#94a3b8">${time(seg.start)} - ${time(seg.end)}</span>${i === activeIndex ? '<span style="margin-left:auto;font-size:10px;font-weight:800;color:#082f49;background:#67e8f9;border-radius:999px;padding:2px 6px">Ä���ang nÃ³i</span>' : ''}</div><div style="font-size:14px;line-height:1.5;color:#f8fafc">${esc(seg.text)}</div>${seg.translated_text ? `<div style="margin-top:7px;padding-top:7px;border-top:1px solid rgba(148,163,184,.2);font-size:12px;line-height:1.45;color:#c4b5fd">ðŸŒ��� ${esc(seg.translated_text)}</div>` : ''}</article>`).join("") || '<p style="color:#94a3b8;font-size:13px">Ä���ang chá»��� ná»™i dung lá»���i chÃ©p realtimeâ€¦</p>';
  };
  const render = () => { const w = pipRef.current; if (!w || w.closed) return; const f = w.document.getElementById('s2t-pip-feed'); if (!f) return; f.innerHTML = cards(); const a = f.querySelector(`[data-segment="${activeIndex}"]`); a?.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  useEffect(() => { render(); }, [activeIndex, activeText, activeSpeaker, activeTranslation, segments]);
  useEffect(() => () => close(), []);
  const openPiP = async () => {
    const dpip = window.documentPictureInPicture;
    if (dpip?.requestWindow) try {
      const w = await dpip.requestWindow({ width: 440, height: 380 }); pipRef.current = w; setOpen(true);
      w.document.title = `S2T Realtime â€” ${title}`;
      w.document.body.style.cssText = 'margin:0;background:#0b1120;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;height:100vh;overflow:hidden';
      w.document.body.innerHTML = `<header style="background:linear-gradient(90deg,#06B6D4,#3B82F6,#8B5CF6);padding:10px 12px;display:flex;align-items:center;justify-content:space-between"><strong style="font-size:13px">â—��� S2T Cá»­a sá»• ná»•i Realtime</strong><button id="s2t-close" style="border:0;border-radius:7px;padding:5px 9px;color:white;background:rgba(11,17,32,.45);font-weight:700;cursor:pointer">Ä���Ã³ng & LÆ°u</button></header><main id="s2t-pip-feed" style="height:calc(100vh - 86px);overflow-y:auto;padding:12px"></main><footer style="height:30px;padding:0 12px;display:flex;align-items:center;background:#020617;border-top:1px solid #1e293b;color:#94a3b8;font-size:10px">S2T Â· Ä���á»“ng bá»™ lá»���i chÃ©p realtime</footer>`;
      w.document.getElementById('s2t-close')?.addEventListener('click', close); w.addEventListener('pagehide', () => { pipRef.current = null; setOpen(false); }); render(); return;
    } catch { }
    setFallbackOpen(true); setOpen(true);
  };
  return <><button type="button" onClick={openPiP} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-gradient-to-r from-cyan-500 via-blue-500 to-violet-500 hover:opacity-95 shadow-sm transition cursor-pointer"><PictureInPicture2 className="w-3.5 h-3.5" /><span>{open ? "Ä���ang báº­t Cá»­a sá»• ná»•i" : "Cá»­a sá»• ná»•i Realtime (PiP)"}</span></button>{fallbackOpen && <section className="fixed bottom-5 left-5 z-50 w-[440px] max-w-[92vw] overflow-hidden rounded-2xl border border-cyan-500/40 bg-[#0b1120] text-slate-100 shadow-2xl"><header className="flex items-center justify-between bg-gradient-to-r from-cyan-500 via-blue-500 to-violet-500 px-3 py-2"><strong className="text-xs">â—��� S2T Cá»­a sá»• ná»•i Realtime</strong><button type="button" onClick={close} className="rounded bg-slate-950/40 px-2 py-1 text-[11px] font-bold text-white"><X className="mr-1 inline h-3 w-3"/>Ä���Ã³ng</button></header><div className="max-h-72 overflow-y-auto p-3" dangerouslySetInnerHTML={{ __html: cards() }} /></section>}</>;
}