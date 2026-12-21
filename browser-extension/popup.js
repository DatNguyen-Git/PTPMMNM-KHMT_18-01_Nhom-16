(() => {
  let recorder = null, chunkRecorder = null, activeStream = null, audioCtx = null;
  let chunks = [], liveTranscriptLines = [], seconds = 0, interval = null, chunkInterval = null;
  const $ = (id) => document.getElementById(id);
  const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  function openTranscriptWindowOnTab(tabId, autoStart = true, cb) {
    if (!tabId) { cb && cb(false, 'Không tìm thấy tab đang mở.'); return; }
    chrome.tabs.sendMessage(tabId, { type: 'S2T_OPEN_TRANSCRIPT', autoStart }, async (res) => {
      if (chrome.runtime.lastError || !res?.ok) {
        if (chrome.scripting) {
          try {
            await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
            setTimeout(() => {
              chrome.tabs.sendMessage(tabId, { type: 'S2T_OPEN_TRANSCRIPT', autoStart }, (res2) => {
                if (chrome.runtime.lastError || !res2?.ok) {
                  cb && cb(false, 'Không thể mở trên trang hệ thống trình duyệt. Hãy mở tab YouTube, Discord hoặc Google Meet.');
                } else {
                  cb && cb(true);
                }
              });
            }, 220);
          } catch {
            cb && cb(false, 'Không thể mở trên trang hệ thống trình duyệt. Hãy mở tab YouTube, Discord hoặc Google Meet.');
          }
        } else {
          cb && cb(false, 'Hãy mở một trang web (YouTube, Discord, Meet...) rồi bấm lại.');
        }
      } else {
        cb && cb(true);
      }
    });
  }

  function startChunkTranscriber(stream, tabId, baseUrl) {
    const captureOneSlice = () => {
      if (!activeStream || !activeStream.active) return;
      try {
        const sliceChunks = [];
        const mr = new MediaRecorder(stream, { mimeType: 'audio/webm' });
        chunkRecorder = mr;
        mr.ondataavailable = (ev) => { if (ev.data.size > 0) sliceChunks.push(ev.data); };
        mr.onstop = async () => {
          if (!sliceChunks.length) return;
          const blob = new Blob(sliceChunks, { type: 'audio/webm' });
          if (blob.size < 1200) return;
          const fd = new FormData();
          fd.append('audio', new File([blob], `live_${Date.now()}.webm`, { type: 'audio/webm' }));
          try {
            const res = await fetch(`${baseUrl}/api.php?action=live_chunk`, { method: 'POST', body: fd });
            const j = await res.json();
            const txt = String(j?.text || '').trim();
            if (j?.ok && txt && !txt.includes('đã được nhận dạng thành công')) {
              const sec = Math.max(0, seconds - 4);
              liveTranscriptLines.push({ start: sec, end: seconds, speaker: 'Cuộc gọi Tab', text: txt });
              chrome.tabs.sendMessage(tabId, { type: 'S2T_APPEND_LINE', start: sec, speaker: 'Cuộc gọi Tab', text: txt }, () => {});
            }
          } catch {}
        };
        mr.start();
        setTimeout(() => { try { if (mr.state === 'recording') mr.stop(); } catch {} }, 4500);
      } catch {}
    };
    captureOneSlice();
    chunkInterval = setInterval(captureOneSlice, 5200);
  }

  if (chrome?.tabs?.query) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const url = (tabs[0] && tabs[0].url) || '';
      const title = (tabs[0] && tabs[0].title) || '';
      let platform = 'Trình duyệt Web';
      if (url.includes('meet.google.com')) platform = 'Google Meet';
      else if (url.includes('discord.com')) platform = 'Discord Call';
      else if (url.includes('zoom.us')) platform = 'Zoom Web';
      else if (url.includes('teams.microsoft.com')) platform = 'Microsoft Teams';
      else if (url.includes('youtube.com')) platform = 'YouTube';
      $('platformBadge').textContent = `Đã phát hiện: ${platform}`;
      if (!$('callTitle').value) $('callTitle').value = `${platform} — ${title.slice(0, 40) || new Date().toLocaleDateString('vi-VN')}`;
    });
  }

  $('toggleBtn').addEventListener('click', () => {
    if (recorder && recorder.state === 'recording') {
      clearInterval(interval);
      clearInterval(chunkInterval);
      try { if (chunkRecorder && chunkRecorder.state === 'recording') chunkRecorder.stop(); } catch {}
      recorder.stop();
      $('toggleBtn').textContent = 'Bắt đầu thu âm tab cuộc gọi';
      $('toggleBtn').classList.remove('stop');
      $('status').textContent = 'Đang lưu bản ghi cuộc gọi vào database S2T & chép lời...';
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tabId = tabs[0]?.id;
      const base = $('apiBase').value.replace(/\/$/, '');

      // Immediately open floating realtime transcript window on the active tab!
      openTranscriptWindowOnTab(tabId, false);

      chrome.tabCapture.capture({ audio: true, video: false }, (stream) => {
        if (!stream) {
          $('status').textContent = 'Không thể thu âm tab này (hãy mở tab Google Meet / Discord / YouTube đang phát tiếng).';
          return;
        }
        activeStream = stream;
        // Keep tab audio audible to the user while capturing!
        try {
          audioCtx = new AudioContext();
          const src = audioCtx.createMediaStreamSource(stream);
          src.connect(audioCtx.destination);
        } catch {}

        chunks = [];
        liveTranscriptLines = [];
        seconds = 0;
        $('timer').textContent = '00:00';
        recorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
        recorder.ondataavailable = (ev) => { if (ev.data.size > 0) chunks.push(ev.data); };
        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          activeStream = null;
          try { await audioCtx?.close(); } catch {}
          audioCtx = null;

          const blob = new Blob(chunks, { type: 'audio/webm' });
          const fd = new FormData();
          fd.append('title', $('callTitle').value.trim() || `Cuộc gọi S2T ${new Date().toLocaleTimeString('vi-VN')}`);
          fd.append('topic_id', '2');
          fd.append('recorded_at', new Date().toISOString().slice(0, 10));
          fd.append('source_info', $('platformBadge').textContent);
          fd.append('consent_confirmed', '1');
          fd.append('audio', new File([blob], `s2t_call_${Date.now()}.webm`, { type: 'audio/webm' }));
          try {
            const res = await fetch(`${base}/api.php?action=upload`, { method: 'POST', headers: { 'X-User-Role': 'editor' }, body: fd });
            const json = await res.json();
            if (json.ok && json.data) {
              $('status').innerHTML = `Đã lưu vào database S2T (#${json.data.id})! <a href="${base}/audio/${json.data.id}" target="_blank">Mở trong S2T ↗</a>`;
            } else if (liveTranscriptLines.length > 0) {
              const fb = await fetch(`${base}/api.php?action=save_live_transcript`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-User-Role': 'editor' },
                body: JSON.stringify({
                  title: $('callTitle').value.trim() || 'Cuộc gọi S2T',
                  transcript: liveTranscriptLines.map((l) => l.text).join(' '),
                  segments: liveTranscriptLines,
                  source_info: $('platformBadge').textContent,
                }),
              });
              const fbj = await fb.json();
              if (fbj.ok && fbj.data) {
                $('status').innerHTML = `Đã lưu lời chép vào database S2T (#${fbj.data.id})! <a href="${base}/audio/${fbj.data.id}" target="_blank">Mở trong S2T ↗</a>`;
              } else {
                $('status').textContent = 'Lỗi lưu bản ghi: ' + (json.error || res.status);
              }
            } else {
              $('status').textContent = 'Lỗi lưu bản ghi: ' + (json.error || res.status);
            }
          } catch (err) {
            $('status').textContent = 'Không kết nối được máy chủ S2T: ' + err.message;
          }
        };

        recorder.start(1000);
        startChunkTranscriber(stream, tabId, base);
        interval = setInterval(() => { seconds += 1; $('timer').textContent = fmt(seconds); }, 1000);
        $('toggleBtn').textContent = 'Dừng & Lưu vào Database S2T';
        $('toggleBtn').classList.add('stop');
        $('status').textContent = 'Đang thu âm & chép lời realtime (đã mở cửa sổ nổi)...';
      });
    });
  });

  $('openTranscriptBtn')?.addEventListener('click', () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      openTranscriptWindowOnTab(tabs[0]?.id, true, (ok, errMsg) => {
        if (ok) {
          $('status').textContent = 'Đã mở cửa sổ Transcript Realtime trên trang hiện tại!';
          setTimeout(() => window.close(), 350);
        } else {
          $('status').textContent = errMsg || 'Không thể mở cửa sổ Transcript Realtime.';
        }
      });
    });
  });
})();
