(() => {
  const state = {
    topics: [],
    recordings: [],
    activeId: null,
    activeRec: null,
    waveformPeaks: [],
    mediaRecorder: null,
    recordedChunks: [],
    toastTimer: null,
  };

  const $ = (id) => document.getElementById(id);

  function role() { return $('roleSelect').value || 'editor'; }

  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) return '00:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function statusLabel(st) {
    return { pending: 'Chờ', processing: 'Đang xử lý', done: 'Xong', error: 'Lỗi' }[st] || st;
  }

  function showStatus(msg, isError = false) {
    const el = $('globalStatus');
    el.textContent = msg;
    el.className = isError ? 'toast error' : 'toast';
    el.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
  }

  async function apiFetch(path, opts = {}) {
    const headers = Object.assign({ 'X-User-Role': role() }, opts.headers || {});
    const res = await fetch(path, Object.assign({}, opts, { headers }));
    const data = await res.json().catch(() => ({ ok: false, error: 'Phản hồi JSON không hợp lệ' }));
    if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  // ---- Theme Toggle (Dark Studio default / Clean Light) ----
  const savedTheme = localStorage.getItem('n16_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', savedTheme);
  $('themeToggle').textContent = savedTheme === 'dark' ? '☀' : '☾';
  $('themeToggle').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('n16_theme', next);
    $('themeToggle').textContent = next === 'dark' ? '☀' : '☾';
    const audio = $('wsAudio');
    drawWaveform(audio.duration ? audio.currentTime / audio.duration : 0);
  });

  // ---- Upload Modal ----
  function openModal() { $('uploadModal').hidden = false; $('recTitle').focus(); }
  function closeModal() { $('uploadModal').hidden = true; }
  $('openUploadModalBtn').addEventListener('click', openModal);
  $('welcomeUploadBtn').addEventListener('click', openModal);
  $('closeUploadModalBtn').addEventListener('click', closeModal);
  $('cancelUploadBtn').addEventListener('click', closeModal);
  $('uploadModal').addEventListener('click', (e) => { if (e.target === $('uploadModal')) closeModal(); });

  // ---- Tabs (Segments vs Full Editor) ----
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.dataset.tab;
      $('tabSegments').hidden = tab !== 'segments';
      $('tabEditor').hidden = tab !== 'editor';
    });
  });

  // ---- Pro Canvas Waveform ----
  async function loadWaveform(audioUrl) {
    state.waveformPeaks = [];
    drawWaveform(0);
    try {
      const resp = await fetch(audioUrl);
      const buf = await resp.arrayBuffer();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(buf);
      const data = decoded.getChannelData(0);
      const bars = 120;
      const step = Math.max(1, Math.floor(data.length / bars));
      const peaks = [];
      for (let i = 0; i < bars; i++) {
        let max = 0;
        for (let j = 0; j < step; j++) {
          const v = Math.abs(data[i * step + j] || 0);
          if (v > max) max = v;
        }
        peaks.push(max);
      }
      state.waveformPeaks = peaks;
      drawWaveform(0);
      ctx.close().catch(() => {});
    } catch {
      state.waveformPeaks = Array.from({ length: 90 }, (_, i) => 0.22 + 0.55 * Math.abs(Math.sin(i * 0.35)));
      drawWaveform(0);
    }
  }

  function drawWaveform(ratio) {
    const canvas = $('waveformCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const cs = getComputedStyle(document.documentElement);
    const bg = cs.getPropertyValue('--wave-bg').trim() || '#0c0c0f';
    const idle = cs.getPropertyValue('--wave-idle').trim() || '#3f3f46';
    const active = cs.getPropertyValue('--wave-active').trim() || '#8b5cf6';
    const w = canvas.width, h = canvas.height;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    const peaks = state.waveformPeaks;
    if (!peaks.length) return;
    const barW = w / peaks.length;
    for (let i = 0; i < peaks.length; i++) {
      const barH = Math.max(5, peaks[i] * (h - 14));
      const y = (h - barH) / 2;
      ctx.fillStyle = (i / peaks.length) <= ratio ? active : idle;
      ctx.beginPath();
      ctx.roundRect(i * barW + 1, y, Math.max(2.5, barW - 2.5), barH, 2);
      ctx.fill();
    }
  }

  $('waveformCanvas').addEventListener('click', (e) => {
    const audio = $('wsAudio');
    if (!audio.duration || !isFinite(audio.duration)) return;
    const rect = $('waveformCanvas').getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * audio.duration;
    drawWaveform(ratio);
  });

  // ---- Custom Audio Controls ----
  const audioEl = $('wsAudio');
  function syncPlayIcons() {
    $('playIcon').hidden = !audioEl.paused;
    $('pauseIcon').hidden = audioEl.paused;
  }
  $('playPauseBtn').addEventListener('click', () => {
    if (audioEl.paused) audioEl.play().catch(() => {}); else audioEl.pause();
  });
  $('back5Btn').addEventListener('click', () => { audioEl.currentTime = Math.max(0, audioEl.currentTime - 5); });
  $('fwd5Btn').addEventListener('click', () => { audioEl.currentTime = Math.min(audioEl.duration || 0, audioEl.currentTime + 5); });
  $('speedSelect').addEventListener('change', () => { audioEl.playbackRate = Number($('speedSelect').value); });
  audioEl.addEventListener('play', syncPlayIcons);
  audioEl.addEventListener('pause', syncPlayIcons);
  audioEl.addEventListener('loadedmetadata', () => { $('totTime').textContent = fmtTime(audioEl.duration); });
  audioEl.addEventListener('timeupdate', () => {
    const t = audioEl.currentTime;
    $('curTime').textContent = fmtTime(t);
    if (audioEl.duration && isFinite(audioEl.duration)) drawWaveform(t / audioEl.duration);
    document.querySelectorAll('.seg-card').forEach((card) => {
      const s = Number(card.dataset.start), e = Number(card.dataset.end);
      card.classList.toggle('active', t >= s && t <= e);
    });
  });

  // ---- Browser Mic Recorder ----
  $('micBtn').addEventListener('click', async () => {
    const btn = $('micBtn'), st = $('micStatus');
    if (state.mediaRecorder && state.mediaRecorder.state === 'recording') {
      state.mediaRecorder.stop();
      btn.textContent = '🎙 Thu âm';
      st.textContent = 'Đã dừng thu âm — đang gắn tệp...';
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      st.textContent = 'Trình duyệt không hỗ trợ thu âm Micro.';
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      state.recordedChunks = [];
      const mr = new MediaRecorder(stream);
      state.mediaRecorder = mr;
      mr.ondataavailable = (ev) => { if (ev.data.size > 0) state.recordedChunks.push(ev.data); };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(state.recordedChunks, { type: mr.mimeType || 'audio/webm' });
        const file = new File([blob], `mic_${Date.now()}.webm`, { type: blob.type });
        const dt = new DataTransfer();
        dt.items.add(file);
        $('recFile').files = dt.files;
        st.textContent = `Đã gắn bản thu trực tiếp (${(blob.size / 1024).toFixed(1)} KB).`;
      };
      mr.start();
      btn.textContent = '⏹ Dừng thu';
      st.textContent = 'Đang thu âm... bấm Dừng thu khi hoàn tất.';
    } catch (err) {
      st.textContent = 'Lỗi Micro: ' + err.message;
    }
  });

  // ---- Tag Filter Helpers ----
  function setTagFilter(tag) {
    $('filterTag').value = tag;
    if (tag) {
      $('activeTagRow').hidden = false;
      $('activeTagPill').textContent = `#${tag}`;
    } else {
      $('activeTagRow').hidden = true;
    }
    loadRecordings();
  }
  $('clearTagBtn').addEventListener('click', () => setTagFilter(''));

  async function loadTopics() {
    const res = await apiFetch('/api.php?action=topics');
    state.topics = res.data || [];
    const fill = (sel, all) => {
      const prev = sel.value;
      sel.innerHTML = all ? '<option value="">Mọi chủ đề</option>' : '';
      for (const t of state.topics) {
        const opt = document.createElement('option');
        opt.value = t.id; opt.textContent = t.name;
        sel.appendChild(opt);
      }
      if (prev) sel.value = prev;
    };
    fill($('recTopic'), false);
    fill($('filterTopic'), true);
    fill($('editTopic'), false);
  }

  async function loadRecordings() {
    const q = $('searchInput').value.trim();
    const params = new URLSearchParams({
      action: 'search',
      q,
      topic_id: $('filterTopic').value,
      status: $('filterStatus').value,
      sort: $('sortSelect').value,
      tag: $('filterTag').value.trim(),
      mode: $('searchMode').value,
    });
    const res = await apiFetch(`/api.php?${params.toString()}`);
    state.recordings = res.data || [];
    renderLibrary(q);
  }

  function renderLibrary(q) {
    const ul = $('recordingList');
    ul.innerHTML = '';
    $('searchMeta').textContent = state.recordings.length
      ? `${state.recordings.length} bản ghi${q ? ` cho "${q}"` : ''}`
      : (q ? `Không tìm thấy "${q}"` : 'Chưa có bản ghi nào');

    for (const r of state.recordings) {
      const li = document.createElement('li');
      li.className = 'lib-item' + (r.id === state.activeId ? ' active' : '');
      li.tabIndex = 0;
      const speakers = [...new Set((r.segments || []).map((s) => s.speaker).filter(Boolean))];
      const tagsHtml = (r.ai_tags || []).slice(0, 3).map((t) => `<span class="tag-chip" data-tag="${t}">#${t}</span>`).join('');
      li.innerHTML = `
        <div class="lib-head">
          <span class="lib-title"></span>
          <span class="lib-dur">${fmtTime(Number(r.duration_sec))}</span>
        </div>
        <div class="lib-sub">
          <span class="dot dot-${r.status}"></span>
          <span>${r.topic_name}</span>
          <span>· ${r.recorded_at}</span>
          ${speakers.length > 1 ? `<span>· 👥 ${speakers.length}</span>` : ''}
        </div>
        <p class="lib-snippet">${r.snippet_html}</p>
        ${tagsHtml ? `<div class="tag-chips" style="margin-top:6px">${tagsHtml}</div>` : ''}
      `;
      li.querySelector('.lib-title').textContent = r.title;
      li.querySelectorAll('.tag-chip').forEach((chip) => {
        chip.addEventListener('click', (ev) => { ev.stopPropagation(); setTagFilter(chip.dataset.tag); });
      });
      li.addEventListener('click', () => openRecording(r.id));
      li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRecording(r.id); } });
      ul.appendChild(li);
    }
  }

  async function openRecording(id) {
    const res = await apiFetch(`/api.php?action=recording&id=${id}`);
    const r = res.data;
    state.activeId = r.id;
    state.activeRec = r;

    $('wsEmpty').hidden = true;
    $('wsContent').hidden = false;
    $('wsTitle').textContent = r.title;
    const denoiseTag = r.denoise_applied ? ' · 🔇 MVSEP' : '';
    $('wsMeta').textContent = `#${r.id} · ${r.topic_name} · ${r.recorded_at} · ${r.source_info || 'Tự thu'} · ASR: ${r.asr_model || 'N/A'}${denoiseTag}`;

    const badge = $('wsStatusBadge');
    badge.textContent = statusLabel(r.status);
    badge.className = `status-pill badge-${r.status}`;

    const audioUrl = `/audio.php?id=${r.id}&t=${Date.now()}`;
    audioEl.src = audioUrl;
    $('curTime').textContent = '00:00';
    $('totTime').textContent = fmtTime(Number(r.duration_sec));
    syncPlayIcons();
    loadWaveform(audioUrl);

    // AI Summary & Smart Tags
    $('wsAiSummary').textContent = r.ai_summary || 'Chưa có tóm tắt AI — bấm "Phân tích AI lại".';
    $('wsAiProvider').textContent = r.ai_provider || '';
    const tagWrap = $('wsAiTags');
    tagWrap.innerHTML = '';
    for (const t of (r.ai_tags || [])) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'tag-chip'; btn.textContent = `#${t}`;
      btn.addEventListener('click', () => setTagFilter(t));
      tagWrap.appendChild(btn);
    }

    // Speaker Diarization Feed + Batch Rename Controls
    const segs = r.segments || [];
    const uniqueSpeakers = [...new Set(segs.map((s) => s.speaker || 'Người nói 1'))];
    const spkColorMap = {};
    uniqueSpeakers.forEach((sp, idx) => { spkColorMap[sp] = `spk-${idx % 3}`; });

    const segBox = $('wsSegments');
    segBox.innerHTML = '';
    if (!segs.length) {
      segBox.innerHTML = `<div class="seg-card"><div class="seg-text">${(r.effective_transcript || '(Chưa có lời chép)').replace(/</g, '&lt;')}</div></div>`;
    } else {
      for (const seg of segs) {
        const spk = seg.speaker || 'Người nói 1';
        const card = document.createElement('div');
        card.className = 'seg-card';
        card.dataset.start = String(seg.start || 0);
        card.dataset.end = String(seg.end || 0);
        card.innerHTML = `
          <div class="seg-head">
            <span class="speaker-badge ${spkColorMap[spk]}">● ${spk}</span>
            <span class="seg-time">${fmtTime(Number(seg.start || 0))} – ${fmtTime(Number(seg.end || 0))}</span>
          </div>
          <div class="seg-text"></div>
        `;
        card.querySelector('.seg-text').textContent = seg.text || '';
        card.addEventListener('click', () => {
          audioEl.currentTime = Number(seg.start || 0);
          audioEl.play().catch(() => {});
        });
        segBox.appendChild(card);
      }
    }

    const spkPanel = $('wsSpeakers');
    spkPanel.innerHTML = '';
    for (const spk of uniqueSpeakers) {
      const row = document.createElement('form');
      row.className = 'speaker-rename-row';
      row.innerHTML = `
        <span class="speaker-badge ${spkColorMap[spk]}" style="flex-shrink:0">●</span>
        <input type="text" value="${spk.replace(/"/g, '&quot;')}" aria-label="Đổi tên ${spk}">
        <button type="submit" class="btn btn-ghost btn-xs">Đổi</button>
      `;
      row.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const newName = row.querySelector('input').value.trim();
        if (!newName || newName === spk) return;
        try {
          await apiFetch(`/api.php?action=rename_speaker&id=${r.id}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ old_speaker: spk, new_speaker: newName }),
          });
          showStatus(`Đã đổi "${spk}" → "${newName}" trên toàn bộ phân đoạn & tệp .SRT!`);
          await openRecording(r.id);
        } catch (err) {
          showStatus(err.message, true);
        }
      });
      spkPanel.appendChild(row);
    }

    // Editor fields
    $('editTitle').value = r.title;
    $('editTopic').value = String(r.topic_id);
    $('editDate').value = r.recorded_at;
    $('editSource').value = r.source_info || '';
    $('editTags').value = (r.ai_tags || []).join(', ');
    $('editTranscript').value = r.effective_transcript || '';
    $('wsEditedAt').textContent = r.transcript_edited_at
      ? `Hiệu đính gần nhất: ${r.transcript_edited_at}`
      : 'Bản nháp ASR (chưa hiệu đính)';

    $('downloadTxtBtn').href = `/api.php?action=export&id=${r.id}&format=txt`;
    $('downloadSrtBtn').href = `/api.php?action=export&id=${r.id}&format=srt`;
    $('wsErrorBox').hidden = r.status !== 'error';
    if (r.status === 'error') $('wsErrorText').textContent = r.error_message || 'Dịch vụ ASR gặp lỗi.';

    updateRolePermissions();
    renderLibrary($('searchInput').value.trim());
  }

  function updateRolePermissions() {
    const ro = role() === 'viewer';
    ['saveTranscriptBtn', 'deleteBtn', 'retryBtn', 'uploadBtn', 'analyzeBtn', 'openUploadModalBtn'].forEach((id) => {
      if ($(id)) $(id).disabled = ro;
    });
  }

  $('uploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('uploadBtn').disabled = true;
    showStatus('Đang tải lên, chép lời, phân tách người nói & phân tích AI...');
    try {
      const fd = new FormData($('uploadForm'));
      const res = await apiFetch('/api.php?action=upload', { method: 'POST', body: fd });
      const rec = res.data;
      closeModal();
      $('uploadForm').reset();
      $('recDate').value = new Date().toISOString().slice(0, 10);
      showStatus(rec.status === 'error'
        ? `Đã lưu bản ghi #${rec.id} nhưng ASR lỗi — bấm Thử lại hoặc nhập thủ công.`
        : `Hoàn tất chép lời & phân tích AI cho bản ghi #${rec.id}!`, rec.status === 'error');
      await loadRecordings();
      await openRecording(rec.id);
    } catch (err) {
      showStatus(err.message, true);
    } finally {
      updateRolePermissions();
    }
  });

  $('analyzeBtn').addEventListener('click', async () => {
    if (!state.activeId) return;
    showStatus('Đang phân tích tóm tắt & Smart Tags AI...');
    try {
      const res = await apiFetch(`/api.php?action=analyze&id=${state.activeId}`, { method: 'POST' });
      const hint = res.suggested_topic ? ` · Gợi ý chủ đề: ${res.suggested_topic}` : '';
      showStatus(`Đã cập nhật tóm tắt & Smart Tags AI${hint}`);
      await loadRecordings();
      await openRecording(state.activeId);
    } catch (err) { showStatus(err.message, true); }
  });

  $('topicForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('newTopicName').value.trim();
    if (!name) return;
    try {
      await apiFetch('/api.php?action=topics', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      $('newTopicName').value = '';
      await loadTopics();
      showStatus(`Đã tạo chủ đề "${name}".`);
    } catch (err) { showStatus(err.message, true); }
  });

  $('searchForm').addEventListener('submit', (e) => { e.preventDefault(); loadRecordings(); });
  ['filterTopic', 'filterStatus', 'sortSelect', 'searchMode'].forEach((id) => $(id).addEventListener('change', loadRecordings));

  $('editForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.activeId) return;
    try {
      const res = await apiFetch(`/api.php?action=update_transcript&id=${state.activeId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: $('editTitle').value.trim(),
          topic_id: Number($('editTopic').value),
          recorded_at: $('editDate').value,
          source_info: $('editSource').value.trim(),
          ai_tags: $('editTags').value.trim(),
          edited_transcript: $('editTranscript').value,
        }),
      });
      showStatus(`Đã lưu lời chép lúc ${new Date().toLocaleTimeString()} — Chỉ mục tìm kiếm đã cập nhật!`);
      await loadRecordings();
      await openRecording(res.data.id);
    } catch (err) { showStatus(err.message, true); }
  });

  $('retryBtn').addEventListener('click', async () => {
    if (!state.activeId) return;
    showStatus(`Đang thử lại ASR cho bản ghi #${state.activeId} (không tạo trùng)...`);
    try {
      const res = await apiFetch(`/api.php?action=retry&id=${state.activeId}`, { method: 'POST' });
      showStatus(res.data.status === 'done' ? `Thử lại thành công trên đúng #${res.data.id}!` : res.data.error_message, res.data.status !== 'done');
      await loadRecordings();
      await openRecording(res.data.id);
    } catch (err) { showStatus(err.message, true); }
  });

  $('copyBtn').addEventListener('click', async () => {
    const text = $('editTranscript').value;
    try { await navigator.clipboard.writeText(text); } catch { $('editTranscript').select(); document.execCommand('copy'); }
    showStatus('Đã sao chép lời chép.');
  });

  $('deleteBtn').addEventListener('click', async () => {
    if (!state.activeId) return;
    if (!confirm(`Gỡ bản ghi #${state.activeId}? Cả tệp âm thanh và kết quả tìm kiếm sẽ bị xóa đồng bộ.`)) return;
    try {
      await apiFetch(`/api.php?action=delete&id=${state.activeId}`, { method: 'POST' });
      showStatus(`Đã gỡ bản ghi #${state.activeId}.`);
      state.activeId = null;
      $('wsContent').hidden = true;
      $('wsEmpty').hidden = false;
      await loadRecordings();
    } catch (err) { showStatus(err.message, true); }
  });

  $('roleSelect').addEventListener('change', updateRolePermissions);

  document.addEventListener('keydown', (e) => {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);
    if (e.key === 'Escape' && !$('uploadModal').hidden) { closeModal(); }
    else if (e.key === '/' && !typing) { e.preventDefault(); $('searchInput').focus(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && state.activeId) { e.preventDefault(); $('editForm').requestSubmit(); }
    else if (e.key === ' ' && !typing && state.activeId) {
      e.preventDefault();
      if (audioEl.paused) audioEl.play().catch(() => {}); else audioEl.pause();
    }
  });

  (async () => {
    $('recDate').value = new Date().toISOString().slice(0, 10);
    updateRolePermissions();
    try {
      await loadTopics();
      await loadRecordings();
      const urlRecId = Number(new URLSearchParams(window.location.search).get('recording_id') || 0);
      if (urlRecId > 0) await openRecording(urlRecId);
      else if (state.recordings.length > 0) await openRecording(state.recordings[0].id);
    } catch (err) {
      showStatus('Lỗi khởi tạo: ' + err.message, true);
    }
  })();
})();
