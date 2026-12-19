(() => {
  const state = {
    topics: [],
    recordings: [],
    activeId: null,
    activeRec: null,
    waveformPeaks: [],
    mediaRecorder: null,
    recordedChunks: [],
  };

  const $ = (id) => document.getElementById(id);

  function role() {
    return $('roleSelect').value || 'editor';
  }

  function showStatus(msg, isError = false) {
    const el = $('globalStatus');
    el.textContent = msg;
    el.className = isError ? 'status-banner error' : 'status-banner';
    el.hidden = false;
  }

  function statusLabel(st) {
    return { pending: 'Chờ', processing: 'Đang xử lý', done: 'Xong', error: 'Lỗi' }[st] || st;
  }

  async function apiFetch(path, opts = {}) {
    const headers = Object.assign({ 'X-User-Role': role() }, opts.headers || {});
    const res = await fetch(path, Object.assign({}, opts, { headers }));
    const data = await res.json().catch(() => ({ ok: false, error: 'Phản hồi JSON không hợp lệ' }));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  // ---- Interactive Canvas Waveform (Scriberr-inspired, zero npm deps) ----
  async function loadWaveform(audioUrl) {
    const canvas = $('waveformCanvas');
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
      const bars = 96;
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
      // Fallback placeholder waveform
      state.waveformPeaks = Array.from({ length: 64 }, (_, i) => 0.25 + 0.55 * Math.abs(Math.sin(i * 0.4)));
      drawWaveform(0);
    }
  }

  function drawWaveform(progressRatio) {
    const canvas = $('waveformCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);
    const peaks = state.waveformPeaks;
    if (!peaks.length) return;
    const barW = w / peaks.length;
    for (let i = 0; i < peaks.length; i++) {
      const ratio = i / peaks.length;
      const barH = Math.max(4, peaks[i] * (h - 14));
      const y = (h - barH) / 2;
      ctx.fillStyle = ratio <= progressRatio ? '#38bdf8' : '#475569';
      ctx.fillRect(i * barW + 1, y, Math.max(2, barW - 2), barH);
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

  // ---- Browser Mic Recorder (OpenTranscribe-inspired) ----
  $('micBtn').addEventListener('click', async () => {
    const btn = $('micBtn');
    const st = $('micStatus');
    if (state.mediaRecorder && state.mediaRecorder.state === 'recording') {
      state.mediaRecorder.stop();
      btn.textContent = '🎙 Thu âm';
      st.textContent = 'Đã dừng thu âm — đang gắn tệp vào biểu mẫu...';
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
        st.textContent = `Đã gắn bản thu trực tiếp (${(blob.size / 1024).toFixed(1)} KB). Bấm Tải lên để chép lời.`;
      };
      mr.start();
      btn.textContent = '⏹ Dừng thu';
      st.textContent = 'Đang thu âm từ Micro... bấm "Dừng thu" khi xong.';
    } catch (err) {
      st.textContent = 'Không thể truy cập Micro: ' + err.message;
    }
  });

  async function loadTopics() {
    const res = await apiFetch('/api.php?action=topics');
    state.topics = res.data || [];
    const fill = (sel, includeAll) => {
      const prev = sel.value;
      sel.innerHTML = includeAll ? '<option value="">Tất cả chủ đề</option>' : '';
      for (const t of state.topics) {
        const opt = document.createElement('option');
        opt.value = t.id;
        opt.textContent = t.name;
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
    renderList(q);
  }

  function renderList(q) {
    const ul = $('recordingList');
    const meta = $('searchMeta');
    ul.innerHTML = '';
    if (!state.recordings.length) {
      meta.textContent = q ? `Không tìm thấy bản ghi nào khớp với "${q}".` : 'Chưa có bản ghi nào phù hợp bộ lọc.';
      return;
    }
    meta.textContent = q
      ? `Tìm thấy ${state.recordings.length} bản ghi cho "${q}" (${$('searchMode').value}).`
      : `Hiển thị ${state.recordings.length} bản ghi.`;

    for (const r of state.recordings) {
      const li = document.createElement('li');
      li.className = 'recording-item' + (r.id === state.activeId ? ' active' : '');
      li.tabIndex = 0;
      const tagsHtml = (r.ai_tags || []).map((t) => `<span class="tag-chip" data-tag="${t}">#${t}</span>`).join('');
      li.innerHTML = `
        <div class="recording-item-head">
          <span class="recording-title"></span>
          <span class="badge badge-${r.status}">${statusLabel(r.status)}</span>
        </div>
        <div class="muted">${r.topic_name} · ${r.recorded_at} · ${Number(r.duration_sec).toFixed(1)}s</div>
        <p class="recording-snippet">${r.snippet_html}</p>
        ${tagsHtml ? `<div class="tag-chips">${tagsHtml}</div>` : ''}
      `;
      li.querySelector('.recording-title').textContent = `#${r.id} — ${r.title}`;
      li.querySelectorAll('.tag-chip').forEach((chip) => {
        chip.addEventListener('click', (ev) => {
          ev.stopPropagation();
          $('filterTag').value = chip.dataset.tag;
          loadRecordings();
        });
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
    $('wsTitle').textContent = `#${r.id} — ${r.title}`;
    const denoiseTag = r.denoise_applied ? ' · MVSEP Denoise: Bật' : '';
    $('wsMeta').textContent = `Chủ đề: ${r.topic_name} · Ngày thu: ${r.recorded_at} · Nguồn: ${r.source_info || 'Không rõ'} · ASR: ${r.asr_model || 'N/A'}${denoiseTag}`;

    const badge = $('wsStatusBadge');
    badge.textContent = statusLabel(r.status);
    badge.className = `badge badge-${r.status}`;
    badge.hidden = false;

    const audioUrl = `/audio.php?id=${r.id}&t=${Date.now()}`;
    $('wsAudio').src = audioUrl;
    loadWaveform(audioUrl);

    // AI Insights panel
    $('wsAiSummary').textContent = r.ai_summary || 'Chưa có tóm tắt AI — bấm "Phân tích AI lại" để sinh tóm tắt & thẻ.';
    $('wsAiProvider').textContent = r.ai_provider ? `Engine: ${r.ai_provider}` : '';
    const tagWrap = $('wsAiTags');
    tagWrap.innerHTML = '';
    for (const t of (r.ai_tags || [])) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tag-chip';
      btn.textContent = `#${t}`;
      btn.addEventListener('click', () => {
        $('filterTag').value = t;
        loadRecordings();
      });
      tagWrap.appendChild(btn);
    }

    $('editTitle').value = r.title;
    $('editTopic').value = String(r.topic_id);
    $('editDate').value = r.recorded_at;
    $('editSource').value = r.source_info || '';
    $('editTags').value = (r.ai_tags || []).join(', ');
    $('editTranscript').value = r.effective_transcript || '';
    $('wsEditedAt').textContent = r.transcript_edited_at
      ? `Hiệu đính gần nhất: ${r.transcript_edited_at}`
      : 'Chưa hiệu đính thủ công (đang hiển thị bản nháp ASR).';

    $('downloadTxtBtn').href = `/api.php?action=export&id=${r.id}&format=txt`;
    $('downloadSrtBtn').href = `/api.php?action=export&id=${r.id}&format=srt`;

    if (r.status === 'error') {
      $('wsErrorBox').hidden = false;
      $('wsErrorText').textContent = r.error_message || 'Dịch vụ ASR gặp lỗi. Bạn có thể thử lại hoặc tự nhập lời chép.';
    } else {
      $('wsErrorBox').hidden = true;
    }

    const segBox = $('wsSegments');
    segBox.innerHTML = '';
    for (const seg of (r.segments || [])) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.start = String(seg.start || 0);
      btn.dataset.end = String(seg.end || 0);
      btn.textContent = `[${Number(seg.start || 0).toFixed(1)}s - ${Number(seg.end || 0).toFixed(1)}s] ${seg.text}`;
      btn.addEventListener('click', () => {
        $('wsAudio').currentTime = Number(seg.start || 0);
        $('wsAudio').play().catch(() => {});
      });
      segBox.appendChild(btn);
    }

    updateRolePermissions();
    renderList($('searchInput').value.trim());
  }

  function updateRolePermissions() {
    const readOnly = role() === 'viewer';
    $('saveTranscriptBtn').disabled = readOnly;
    $('deleteBtn').disabled = readOnly;
    $('retryBtn').disabled = readOnly;
    $('uploadBtn').disabled = readOnly;
    $('analyzeBtn').disabled = readOnly;
  }

  $('wsAudio').addEventListener('timeupdate', () => {
    const audio = $('wsAudio');
    const t = audio.currentTime;
    if (audio.duration && isFinite(audio.duration)) {
      drawWaveform(t / audio.duration);
    }
    for (const btn of $('wsSegments').querySelectorAll('.seg-btn')) {
      const s = Number(btn.dataset.start);
      const e = Number(btn.dataset.end);
      btn.classList.toggle('active', t >= s && t <= e);
    }
  });

  $('uploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('uploadBtn').disabled = true;
    showStatus('Đang tải tệp lên, chép lời ASR và phân tích tóm tắt/gắn thẻ AI...');
    try {
      const fd = new FormData($('uploadForm'));
      const res = await apiFetch('/api.php?action=upload', { method: 'POST', body: fd });
      const rec = res.data;
      if (rec.status === 'error') {
        showStatus(`Đã lưu bản ghi #${rec.id} nhưng nhận dạng ASR thất bại — bấm "Thử lại" hoặc nhập thủ công.`, true);
      } else {
        showStatus(`Hoàn tất chép lời & phân tích AI cho bản ghi #${rec.id}!`);
      }
      $('uploadForm').reset();
      $('recDate').value = new Date().toISOString().slice(0, 10);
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
    showStatus(`Đang chạy phân tích AI (tóm tắt & gắn thẻ) cho bản ghi #${state.activeId}...`);
    try {
      const res = await apiFetch(`/api.php?action=analyze&id=${state.activeId}`, { method: 'POST' });
      const hint = res.suggested_topic ? ` (Chủ đề AI gợi ý: ${res.suggested_topic})` : '';
      showStatus(`Đã cập nhật tóm tắt & Smart Tags AI${hint}!`);
      await loadRecordings();
      await openRecording(state.activeId);
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  $('topicForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('newTopicName').value.trim();
    if (!name) return;
    try {
      await apiFetch('/api.php?action=topics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      $('newTopicName').value = '';
      await loadTopics();
      showStatus(`Đã tạo chủ đề "${name}".`);
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  $('searchForm').addEventListener('submit', (e) => { e.preventDefault(); loadRecordings(); });
  ['filterTopic', 'filterStatus', 'sortSelect', 'searchMode'].forEach((id) => $(id).addEventListener('change', loadRecordings));
  $('filterTag').addEventListener('change', loadRecordings);

  $('editForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.activeId) return;
    try {
      const payload = {
        title: $('editTitle').value.trim(),
        topic_id: Number($('editTopic').value),
        recorded_at: $('editDate').value,
        source_info: $('editSource').value.trim(),
        ai_tags: $('editTags').value.trim(),
        edited_transcript: $('editTranscript').value,
      };
      const res = await apiFetch(`/api.php?action=update_transcript&id=${state.activeId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      showStatus(`Đã lưu lời chép lúc ${new Date().toLocaleTimeString()} — Chỉ mục tìm kiếm đã được cập nhật!`);
      await loadRecordings();
      await openRecording(res.data.id);
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  $('retryBtn').addEventListener('click', async () => {
    if (!state.activeId) return;
    showStatus(`Đang thử lại nhận dạng cho bản ghi #${state.activeId} (không tạo bản ghi trùng)...`);
    try {
      const res = await apiFetch(`/api.php?action=retry&id=${state.activeId}`, { method: 'POST' });
      showStatus(res.data.status === 'done' ? `Thử lại thành công trên đúng bản ghi #${res.data.id}!` : `Thử lại vẫn lỗi: ${res.data.error_message}`, res.data.status !== 'done');
      await loadRecordings();
      await openRecording(res.data.id);
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  $('copyBtn').addEventListener('click', async () => {
    const text = $('editTranscript').value;
    try { await navigator.clipboard.writeText(text); } catch { $('editTranscript').select(); document.execCommand('copy'); }
    showStatus('Đã sao chép nội dung lời chép.');
  });

  $('deleteBtn').addEventListener('click', async () => {
    if (!state.activeId) return;
    if (!confirm(`Xác nhận gỡ bản ghi #${state.activeId}? Cả tệp âm thanh và kết quả tìm kiếm sẽ bị xóa ngay lập tức.`)) return;
    try {
      await apiFetch(`/api.php?action=delete&id=${state.activeId}`, { method: 'POST' });
      showStatus(`Đã gỡ bản ghi #${state.activeId} khỏi CSDL, ổ đĩa và chỉ mục tìm kiếm.`);
      state.activeId = null;
      state.activeRec = null;
      $('wsContent').hidden = true;
      $('wsEmpty').hidden = false;
      $('wsStatusBadge').hidden = true;
      await loadRecordings();
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  $('roleSelect').addEventListener('change', updateRolePermissions);

  document.addEventListener('keydown', (e) => {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);
    if (e.key === '/' && !typing) { e.preventDefault(); $('searchInput').focus(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && state.activeId) { e.preventDefault(); $('editForm').requestSubmit(); }
    else if (e.key === ' ' && !typing && state.activeId) {
      e.preventDefault();
      const audio = $('wsAudio');
      if (audio.paused) audio.play().catch(() => {}); else audio.pause();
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
    } catch (err) {
      showStatus('Không thể tải dữ liệu khởi tạo: ' + err.message, true);
    }
  })();
})();
