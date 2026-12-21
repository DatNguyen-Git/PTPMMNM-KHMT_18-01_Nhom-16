// S2T Offscreen Document — WhisperLiveKit-style MV3 TabCapture -> 16kHz Mono PCM16 WAV + Client VAD -> Low-Latency Streaming ASR + Full DB Save
let activeStream = null;
let audioCtx = null;
let processor = null;
let fullRecorder = null;
let fullChunks = [];
let pcmBuffers = [];
let pcmSamples = 0;
let speechSamples = 0;
let silenceBlocks = 0;
let startedAt = 0;
let inFlight = false;
let sessionCfg = null;
let liveLines = [];

const TARGET_SR = 16000;
const MIN_CHUNK_SEC = 1.6;
const MAX_CHUNK_SEC = 2.8;
const VAD_RMS_THRESHOLD = 0.008;

function downsampleTo16k(float32, inputRate) {
  if (inputRate === TARGET_SR) return float32;
  const ratio = inputRate / TARGET_SR;
  const outLen = Math.max(1, Math.round(float32.length / ratio));
  const out = new Float32Array(outLen);
  let pos = 0;
  for (let i = 0; i < outLen; i++) {
    const nextPos = Math.min(float32.length, Math.round((i + 1) * ratio));
    let sum = 0;
    let cnt = 0;
    for (let j = pos; j < nextPos; j++) {
      sum += float32[j];
      cnt++;
    }
    out[i] = cnt > 0 ? sum / cnt : 0;
    pos = nextPos;
  }
  return out;
}

function encodeWav16k(chunks, totalLen) {
  const buf = new ArrayBuffer(44 + totalLen * 2);
  const view = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + totalLen * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, TARGET_SR, true);
  view.setUint32(28, TARGET_SR * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, totalLen * 2, true);
  let offset = 44;
  for (const arr of chunks) {
    for (let i = 0; i < arr.length; i++) {
      const s = Math.max(-1, Math.min(1, arr[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([buf], { type: "audio/wav" });
}

async function flushChunk() {
  if (inFlight || !sessionCfg || pcmSamples < TARGET_SR * 0.6 || speechSamples < TARGET_SR * 0.25) {
    pcmBuffers = [];
    pcmSamples = 0;
    speechSamples = 0;
    silenceBlocks = 0;
    return;
  }
  const taken = pcmBuffers;
  const takenLen = pcmSamples;
  pcmBuffers = [];
  pcmSamples = 0;
  speechSamples = 0;
  silenceBlocks = 0;

  inFlight = true;
  const chunkEnd = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
  const chunkStart = Math.max(0, chunkEnd - Math.round(takenLen / TARGET_SR));
  try {
    const wavBlob = encodeWav16k(taken, takenLen);
    const fd = new FormData();
    fd.append("language", sessionCfg.lang || "vi");
    fd.append("audio", new File([wavBlob], `stream_${Date.now()}.wav`, { type: "audio/wav" }));
    const res = await fetch(`${sessionCfg.server}/api.php?action=live_chunk`, { method: "POST", body: fd });
    const json = await res.json();
    const txt = String(json?.text || "").trim();
    if (json?.ok && txt && !txt.includes("đã được nhận dạng thành công")) {
      const line = {
        start: chunkStart,
        end: chunkEnd,
        speaker: "Người nói 1",
        text: txt,
        latency_ms: json.latency_ms || 0,
      };
      liveLines.push(line);
      chrome.runtime.sendMessage({
        type: "S2T_OFFSCREEN_LINE",
        tabId: sessionCfg.tabId,
        line,
      }).catch(() => {});
    }
  } catch (err) {
    chrome.runtime.sendMessage({
      type: "S2T_OFFSCREEN_STATUS",
      tabId: sessionCfg.tabId,
      status: "error",
      message: "Đang chờ kết nối S2T ASR...",
    }).catch(() => {});
  } finally {
    inFlight = false;
  }
}

async function startCapture(cfg) {
  await stopCapture(false);
  sessionCfg = cfg;
  liveLines = [];
  fullChunks = [];
  pcmBuffers = [];
  pcmSamples = 0;
  speechSamples = 0;
  silenceBlocks = 0;
  startedAt = Date.now();

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: cfg.streamId,
      },
    },
    video: false,
  });
  activeStream = stream;

  // Keep tab audio audible to the user + tap 16kHz mono PCM for ultra-low-latency streaming ASR
  audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(stream);
  source.connect(audioCtx.destination);

  processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;
  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(audioCtx.destination);

  const inRate = audioCtx.sampleRate || 48000;
  processor.onaudioprocess = (ev) => {
    if (!activeStream) return;
    const input = ev.inputBuffer.getChannelData(0);
    let sumSq = 0;
    for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
    const rms = Math.sqrt(sumSq / input.length);
    const ds = downsampleTo16k(input, inRate);
    pcmBuffers.push(ds);
    pcmSamples += ds.length;

    if (rms >= VAD_RMS_THRESHOLD) {
      speechSamples += ds.length;
      silenceBlocks = 0;
    } else {
      silenceBlocks++;
    }

    const durSec = pcmSamples / TARGET_SR;
    // Flush on natural speech pause (>= 0.45s silence after >= 1.6s) OR max 2.8s window
    if ((durSec >= MIN_CHUNK_SEC && silenceBlocks >= 5 && speechSamples > 0) || durSec >= MAX_CHUNK_SEC) {
      flushChunk();
    }
  };

  // Record full tab audio for database archival when stopped
  try {
    fullRecorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
    fullRecorder.ondataavailable = (ev) => { if (ev.data.size > 0) fullChunks.push(ev.data); };
    fullRecorder.start(1000);
  } catch {}

  chrome.runtime.sendMessage({
    type: "S2T_OFFSCREEN_STATUS",
    tabId: cfg.tabId,
    status: "recording",
    message: "Đang thu âm tab trực tiếp (16kHz độ trễ thấp, không cần mic)...",
  }).catch(() => {});
}

async function stopCapture(saveToDb) {
  const cfg = sessionCfg;
  const savedLines = [...liveLines];
  const elapsedSec = startedAt ? Math.max(1, Math.round((Date.now() - startedAt) / 1000)) : 1;

  if (processor) { try { processor.disconnect(); } catch {} processor = null; }
  if (audioCtx) { try { await audioCtx.close(); } catch {} audioCtx = null; }

  let fullBlob = null;
  if (fullRecorder && fullRecorder.state !== "inactive") {
    fullBlob = await new Promise((resolve) => {
      fullRecorder.onstop = () => resolve(new Blob(fullChunks, { type: "audio/webm" }));
      try { fullRecorder.stop(); } catch { resolve(null); }
    });
  }
  fullRecorder = null;
  if (activeStream) {
    activeStream.getTracks().forEach((t) => t.stop());
    activeStream = null;
  }
  sessionCfg = null;

  if (!saveToDb || !cfg) return { ok: true, saved: false };

  let savedId = null;
  try {
    if (fullBlob && fullBlob.size > 2000) {
      const fd = new FormData();
      fd.append("title", cfg.title || `Tab Live ${new Date().toLocaleTimeString("vi-VN")}`);
      fd.append("topic_id", "2");
      fd.append("recorded_at", new Date().toISOString().slice(0, 10));
      fd.append("source_info", `Extension Tab Live (${cfg.platform || "Web"})`);
      fd.append("consent_confirmed", "1");
      fd.append("audio", new File([fullBlob], `s2t_tab_${Date.now()}.webm`, { type: "audio/webm" }));
      const res = await fetch(`${cfg.server}/api.php?action=upload`, {
        method: "POST",
        headers: { "X-User-Role": "editor" },
        body: fd,
      });
      const json = await res.json();
      if (json?.ok && json?.data?.id) savedId = json.data.id;
    }
    if (!savedId && savedLines.length > 0) {
      const res2 = await fetch(`${cfg.server}/api.php?action=save_live_transcript`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-User-Role": "editor" },
        body: JSON.stringify({
          title: cfg.title || `Tab Live ${new Date().toLocaleTimeString("vi-VN")}`,
          transcript: savedLines.map((l) => l.text).join(" "),
          segments: savedLines,
          source_info: `Extension Tab Live (${cfg.platform || "Web"})`,
          duration_sec: elapsedSec,
        }),
      });
      const j2 = await res2.json();
      if (j2?.ok && j2?.data?.id) savedId = j2.data.id;
    }
  } catch {}

  chrome.runtime.sendMessage({
    type: "S2T_OFFSCREEN_STATUS",
    tabId: cfg.tabId,
    status: "stopped",
    savedId,
    server: cfg.server,
    message: savedId ? `Đã lưu vào database S2T (#${savedId})!` : "Đã dừng thu âm tab.",
  }).catch(() => {});

  return { ok: true, savedId };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== "offscreen") return false;
  if (msg.type === "S2T_OFFSCREEN_START") {
    startCapture(msg.config)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  }
  if (msg.type === "S2T_OFFSCREEN_STOP") {
    stopCapture(Boolean(msg.saveToDb))
      .then((r) => sendResponse(r))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  }
  return false;
});
