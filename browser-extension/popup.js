(() => {
  let seconds = 0;
  let timer = null;
  let isRecording = false;
  const $ = (id) => document.getElementById(id);
  const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  function setRecUi(active, startedAt) {
    isRecording = active;
    if (timer) { clearInterval(timer); timer = null; }
    if (active) {
      seconds = startedAt ? Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) : 0;
      $('timer').textContent = fmt(seconds);
      timer = setInterval(() => { seconds += 1; $('timer').textContent = fmt(seconds); }, 1000);
      $('toggleBtn').textContent = 'Dừng & Lưu vào Database S2T';
      $('toggleBtn').classList.add('stop');
      $('status').textContent = 'Đang thu âm tab trực tiếp & chép lời realtime (đóng popup vẫn chạy)...';
    } else {
      $('toggleBtn').textContent = 'Bắt đầu thu âm tab cuộc gọi';
      $('toggleBtn').classList.remove('stop');
    }
  }

  function detectPlatform(url) {
    if (url.includes('meet.google.com')) return 'Google Meet';
    if (url.includes('discord.com')) return 'Discord Call';
    if (url.includes('zoom.us')) return 'Zoom Web';
    if (url.includes('teams.microsoft.com')) return 'Microsoft Teams';
    if (url.includes('youtube.com')) return 'YouTube';
    return 'Trình duyệt Web';
  }

  if (chrome?.tabs?.query) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      const url = tab?.url || '';
      const title = tab?.title || '';
      const platform = detectPlatform(url);
      $('platformBadge').textContent = `Đã phát hiện: ${platform}`;
      if (!$('callTitle').value) {
        $('callTitle').value = `${platform} — ${title.slice(0, 42) || new Date().toLocaleDateString('vi-VN')}`;
      }
      chrome.runtime.sendMessage({ type: 'S2T_GET_LIVE_STATE' }, (res) => {
        if (res?.liveSession && res.liveSession.tabId === tab?.id) {
          setRecUi(true, res.liveSession.startedAt);
        }
      });
    });
  }

  function startOrStopTabLive(closeAfterStart = false) {
    if (isRecording) {
      $('status').textContent = 'Đang dừng thu âm & lưu bản ghi vào database S2T...';
      chrome.runtime.sendMessage({ type: 'S2T_STOP_TAB_LIVE', saveToDb: true }, (res) => {
        setRecUi(false);
        const base = $('apiBase').value.replace(/\/$/, '');
        if (res?.savedId) {
          $('status').innerHTML = `Đã lưu vào database S2T (#${res.savedId})! <a href="${base}/audio/${res.savedId}" target="_blank">Mở trong S2T ↗</a>`;
        } else {
          $('status').textContent = 'Đã dừng thu âm tab.';
        }
      });
      return;
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (!tab?.id) {
        $('status').textContent = 'Không tìm thấy tab đang mở.';
        return;
      }
      const server = $('apiBase').value.replace(/\/$/, '');
      try { chrome.storage?.local?.set({ s2tServer: server }); } catch {}
      $('status').textContent = 'Đang kết nối âm thanh tab (không cần mic) & mở cửa sổ nổi S2T...';

      chrome.runtime.sendMessage(
        {
          type: 'S2T_START_TAB_LIVE',
          tabId: tab.id,
          server,
          lang: 'auto',
          title: $('callTitle').value.trim() || tab.title || 'Tab Live S2T',
          platform: detectPlatform(tab.url || ''),
        },
        (res) => {
          if (chrome.runtime.lastError || !res?.ok) {
            $('status').textContent = 'Lỗi thu âm tab: ' + (res?.error || chrome.runtime.lastError?.message || 'Hãy mở tab YouTube/Meet/Discord đang phát tiếng.');
            return;
          }
          setRecUi(true, Date.now());
          if (closeAfterStart) {
            setTimeout(() => window.close(), 320);
          }
        }
      );
    });
  }

  $('toggleBtn').addEventListener('click', () => startOrStopTabLive(false));
  $('openTranscriptBtn')?.addEventListener('click', () => startOrStopTabLive(true));
})();
