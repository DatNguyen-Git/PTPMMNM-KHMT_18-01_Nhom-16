(() => {
  let recorder = null, chunks = [], seconds = 0, interval = null;
  const $ = (id) => document.getElementById(id);
  const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  if (chrome?.tabs?.query) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const url = (tabs[0] && tabs[0].url) || '';
      const title = (tabs[0] && tabs[0].title) || '';
      let platform = 'Trình duyệt Web';
      if (url.includes('meet.google.com')) platform = 'Google Meet';
      else if (url.includes('discord.com')) platform = 'Discord Call';
      else if (url.includes('zoom.us')) platform = 'Zoom Web';
      else if (url.includes('teams.microsoft.com')) platform = 'Microsoft Teams';
      $('platformBadge').textContent = `Đã phát hiện: ${platform}`;
      if (!$('callTitle').value) $('callTitle').value = `${platform} — ${title.slice(0, 40) || new Date().toLocaleDateString('vi-VN')}`;
    });
  }

  $('toggleBtn').addEventListener('click', () => {
    if (recorder && recorder.state === 'recording') {
      recorder.stop();
      clearInterval(interval);
      $('toggleBtn').textContent = '🎙 Bắt đầu thu âm tab cuộc gọi';
      $('toggleBtn').classList.remove('stop');
      $('status').textContent = 'Đang gửi bản ghi về S2T để chép lời & tách người nói...';
      return;
    }
    chrome.tabCapture.capture({ audio: true, video: false }, (stream) => {
      if (!stream) {
        $('status').textContent = 'Không thể thu âm tab này (hãy mở tab Google Meet / Discord đang phát tiếng).';
        return;
      }
      chunks = []; seconds = 0; $('timer').textContent = '00:00';
      recorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      recorder.ondataavailable = (ev) => { if (ev.data.size > 0) chunks.push(ev.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: 'audio/webm' });
        const base = $('apiBase').value.replace(/\/$/, '');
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
            $('status').innerHTML = `✅ Đã lưu & chép lời xong! <a href="${base}/audio/${json.data.id}" target="_blank">Mở trong S2T ↗</a>`;
          } else {
            $('status').textContent = 'Lỗi lưu bản ghi: ' + (json.error || res.status);
          }
        } catch (err) {
          $('status').textContent = 'Không kết nối được máy chủ S2T: ' + err.message;
        }
      };
      recorder.start();
      interval = setInterval(() => { seconds += 1; $('timer').textContent = fmt(seconds); }, 1000);
      $('toggleBtn').textContent = '⏹ Dừng & Lưu vào S2T';
      $('toggleBtn').classList.add('stop');
      $('status').textContent = 'Đang thu âm cuộc gọi trực tiếp...';
    });
  });
  $('openTranscriptBtn')?.addEventListener('click', async () => {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const tabId = tabs[0]?.id;
      if (!tabId) return;
      const sendOpen = () => {
        chrome.tabs.sendMessage(tabId, { type: 'S2T_OPEN_TRANSCRIPT' }, () => {
          if (chrome.runtime.lastError) {
            $('status').textContent = '⚠️ Hãy mở một trang web (YouTube, Discord, Meet...) rồi bấm lại.';
          } else {
            $('status').textContent = '✅ Đã mở cửa sổ Transcript Realtime!';
            setTimeout(() => window.close(), 350);
          }
        });
      };
      chrome.tabs.sendMessage(tabId, { type: 'S2T_OPEN_TRANSCRIPT' }, async () => {
        if (chrome.runtime.lastError && chrome.scripting) {
          try {
            await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
            setTimeout(sendOpen, 200);
          } catch (e) {
            $('status').textContent = '⚠️ Không thể mở trên trang hệ thống Chrome. Hãy mở YouTube/Discord/Meet.';
          }
        } else {
          $('status').textContent = '✅ Đã mở cửa sổ Transcript Realtime!';
          setTimeout(() => window.close(), 350);
        }
      });
    });
  });
})();
