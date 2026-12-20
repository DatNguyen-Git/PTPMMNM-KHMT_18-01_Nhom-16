import { useEffect, useRef, useState } from "react";
import { PictureInPicture2, Mic, Square, Save, Trash2, X, Radio } from "lucide-react";

export interface LiveLine {
  start: number;
  end: number;
  speaker: string;
  text: string;
  translated?: string;
}

interface FloatingTranscriptPiPProps {
  mode: "playback" | "live";
  title?: string;
  activeSpeaker?: string;
  activeText?: string;
  activeTranslation?: string;
  segments?: { speaker: string, text: string, translated?: string, start: number, end: number }[];
  activeIdx?: number;
  onSaved?: () => void;
}

export function FloatingTranscriptPiP({
  mode,
  title = "S2T Realtime",
  activeSpeaker = "",
  activeText = "",
  activeTranslation = "",
  segments = [],
  activeIdx = -1,
  onSaved,
}: FloatingTranscriptPiPProps) {
  const [pipOpen, setPipOpen] = useState(false);
  const pipWinRef = useRef<Window | null>(null);

  const handleClosePiP = () => {
    setPipOpen(false);
    if (pipWinRef.current && !pipWinRef.current.closed) {
        pipWinRef.current.close();
    }
  };

  useEffect(() => {
    renderIntoPiP();
  }, [segments, activeIdx, pipOpen]);

  const renderIntoPiP = () => {
    const win = pipWinRef.current;
    if (!win || win.closed) return;
    const bodyEl = win.document.getElementById("s2t-pip-content");
    if (!bodyEl) return;
    
    if (mode === "playback") {
        let content = "";
        segments.forEach((seg, i) => {
            const activeStyle = i === activeIdx ? "border: 1px solid #06B6D4;" : "border: 1px solid transparent;";
            const activeBadge = i === activeIdx ? "\u0110ang n\u00f3i" : "";
            const translatedHtml = seg.translated ? '<div style="font-size:11px;color:#8B5CF6;">' + seg.translated + '</div>' : "";
            content += '<div style="margin-bottom:8px;padding:8px;background:rgba(15,23,42,0.85);border-radius:6px;' + activeStyle + '">' +
                '<div style="font-size:10px;font-weight:700;color:#38bdf8;display:flex;justify-content:space-between;">' +
                    '<span>' + seg.speaker + '</span>' +
                    '<span>' + activeBadge + '</span>' +
                '</div>' +
                '<div style="font-size:12px;color:#f8fafc;margin:2px 0;">' + seg.text + '</div>' +
                translatedHtml +
            '</div>';
        });
        bodyEl.innerHTML = content;
        if (activeIdx !== -1) {
            const activeEl = bodyEl.children[activeIdx] as HTMLElement;
            activeEl?.scrollIntoView({ behavior: "smooth", block: "center" });
        }
    }
  };

  const openPiPWindow = async () => {
    const dpip = (window as any).documentPictureInPicture;
    if (dpip && typeof dpip.requestWindow === "function") {
        const win: Window = await dpip.requestWindow({ width: 440, height: 380 });
        pipWinRef.current = win;
        win.document.body.style.cssText = "margin:0;background:#0b1120;font-family:system-ui;display:flex;flex-direction:column;height:100vh;";
        win.document.body.innerHTML = 
            '<div style="background:linear-gradient(90deg,#06B6D4,#3B82F6,#8B5CF6);padding:10px;display:flex;justify-content:space-between;align-items:center;">' +
                '<span style="color:white;font-weight:700;font-size:13px;">S2T C\u1eeda s\u1ed5 n\u1ed5i Realtime</span>' +
                '<button id="close-pip" style="background:none;border:1px solid white;color:white;padding:2px 6px;border-radius:4px;font-size:10px;">\u0110\u00f3ng & L\u01b0u</button>' +
            '</div>' +
            '<div id="s2t-pip-content" style="flex:1;overflow-y:auto;padding:10px;"></div>';
        win.document.getElementById("close-pip")?.addEventListener("click", handleClosePiP);
        setPipOpen(true);
    }
  };

  return (
    <button onClick={openPiPWindow} className="bg-blue-600 text-white p-2 rounded">
        <PictureInPicture2 />
    </button>
  );
}
