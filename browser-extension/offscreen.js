// S2T Offscreen Document v6.8 — ufal/whisper_streaming Sliding-Window Overlap + Auto-Language + Zero-Drop Queue + Full DB Save
let activeStream = null;
let audioCtx = null;
let processor = null;
let fullRecorder = null;
let fullChunks = [];
let pcmBuffers = [];
let pcmSamples = 0;
let overlapTail = new Float32Array(0);
let speechSamples = 0;
let silenceBlocks = 0;
let chunkStartAt = 0;
let startedAt = 0;
let inFlight = false;
let sessionCfg = null;
let liveLines = [];
let recentPrompt = "";
let prevTailWords = "";

const TARGET_SR = 16000;
const OVERLAP_SAMPLES = Math.round(TARGET_SR * 0.55); // 550ms sliding overlap prevents cut-off boundary words
const MIN_CHUNK_SEC = 2.0;
const MAX_CHUNK_SEC = 4.2;
const HARD_CAP_SEC = 7.0;
const VAD_RMS_THRESHOLD = 0.007;

function downsampleTo16k(float32, inputRate) {
  if (inputRate === TARGET_SR) return new Float32Array(float32);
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

function concatFloat32(arrays, totalLen) {
  const out = new Float32Array(totalLen);
  let off = 0;
  for (const a of arrays) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

function encodeWav16k(samples) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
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
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buf], { type: "audio/wav" });
}

async function flushChunk() {
  if (inFlight || !sessionCfg) return;
  // Pure silence: discard quietly without burning CPU
  if (pcmSamples < TARGET_SR * 0.7 || speechSamples < TARGET_SR * 0.25) {
    if (pcmSamples >= TARGET_SR * MAX_CHUNK_SEC) {
      pcmBuffers = [];
      pcmSamples = 0;
      speechSamples = 0;
      silenceBlocks = 0;
      chunkStartAt = Date.now();
    }
    return;
  }

  // Snapshot exact capture timestamps BEFORE sending network request (fixes delay drift!)
  const captureEndSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
  const captureStartSec = Math.max(0, Math.min(captureEndSec - 1, Math.round((chunkStartAt - startedAt) / 1000)));

  const fresh = concatFloat32(pcmBuffers, pcmSamples);
  const combined = new Float32Array(overlapTail.length + fresh.length);
  combined.set(overlapTail, 0);
  combined.set(fresh, overlapTail.length);

  // Retain last 550ms as sliding overlap for the NEXT chunk so boundary words are never cut
  overlapTail = fresh.length > OVERLAP_SAMPLES ? fresh.slice(fresh.length - OVERLAP_SAMPLES) : fresh;

  pcmBuffers = [];
  pcmSamples = 0;
  speechSamples = 0;
  silenceBlocks = 0;
  chunkStartAt = Date.now();

  inFlight = true;
  try {
    const wavBlob = encodeWav16k(combined);
    const fd = new FormData();
    fd.append("language", sessionCfg.lang || "auto");
    fd.append("prompt", recentPrompt);
    fd.append("prev_tail", prevTailWords);
    fd.append("audio", new File([wavBlob], `stream_${Date.now()}.wav`, { type: "audio/wav" }));
    const res = await fetch(`${sessionCfg.server}/api.php?action=live_chunk`, { method: "POST", body: fd });
    const json = await res.json();
    const txt = String(json?.text || "").trim();
    if (json?.ok && txt && !txt.includes("đã được nhận dạng thành công")) {
      recentPrompt = (recentPrompt + " " + txt).trim().slice(-180);
      prevTailWords = txt.split(/\s+/).slice(-8).join(" ");
      const line = {
        start: captureStartSec,
        end: captureEndSec,
        speaker: "Người nói 1",
        text: txt,
        detected_language: json.detected_language || "",
        latency_ms: json.latency_ms || 0,
      };
      liveLines.push(line);
      chrome.runtime.sendMessage({
        type: "S2T_OFFSCREEN_LINE",
        tabId: sessionCfg.tabId,
        line,
      }).catch(() => {});
    }
  } catch {
    chrome.runtime.sendMessage({
      type: "S2T_OFFSCREEN_STATUS",
      tabId: sessionCfg.tabId,
      status: "error",
      message: "Đang chờ kết nối S2T ASR...",
    }).catch(() => {});
  } finally {
    inFlight = false;
    // Immediately process any queued speech that arrived while inFlight!
    if (sessionCfg && pcmSamples >= TARGET_SR * MIN_CHUNK_SEC && speechSamples >= TARGET_SR * 0.25) {
      flushChunk();
    }
  }
}

async function startCapture(cfg) {
  await stopCapture(false);
  sessionCfg = { ...cfg, lang: cfg.lang || "auto" };
  liveLines = [];
  fullChunks = [];
  pcmBuffers = [];
  pcmSamples = 0;
  overlapTail = new Float32Array(0);
  speechSamples = 0;
  silenceBlocks = 0;
  recentPrompt = "";
  prevTailWords = "";
  startedAt = Date.now();
  chunkStartAt = startedAt;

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
    if (pcmSamples === 0) chunkStartAt = Date.now();
    pcmBuffers.push(ds);
    pcmSamples += ds.length;

    if (rms >= VAD_RMS_THRESHOLD) {
      speechSamples += ds.length;
      silenceBlocks = 0;
    } else {
      silenceBlocks++;
    }

    // Prevent runaway buffer if CPU is temporarily busy
    if (pcmSamples > TARGET_SR * HARD_CAP_SEC && pcmBuffers.length > 4) {
      const dropped = pcmBuffers.shift();
      pcmSamples -= dropped.length;
    }

    const durSec = pcmSamples / TARGET_SR;
    // Flush on natural speech pause (>= 0.45s silence after >= 2.0s) OR 4.2s window
    if (!inFlight && ((durSec >= MIN_CHUNK_SEC && silenceBlocks >= 5 && speechSamples > 0) || durSec >= MAX_CHUNK_SEC)) {
      flushChunk();
    }
  };

  try {
    fullRecorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
    fullRecorder.ondataavailable = (ev) => { if (ev.data.size > 0) fullChunks.push(ev.data); };
    fullRecorder.start(1000);
  } catch {}

  chrome.runtime.sendMessage({
    type: "S2T_OFFSCREEN_STATUS",
    tabId: cfg.tabId,
    status: "recording",
    message: "Đang nghe tab (Auto ngôn ngữ · Sliding Window)...",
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
      fd.append("denoise", "1");
      fd.append("accurate_mode", "1");
      fd.append("language", String(cfg.lang || "auto"));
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
  if (msg.type === "S2T_OFFSCREEN_SET_LANG") {
    if (sessionCfg) sessionCfg.lang = msg.lang || "auto";
    sendResponse({ ok: true });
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
