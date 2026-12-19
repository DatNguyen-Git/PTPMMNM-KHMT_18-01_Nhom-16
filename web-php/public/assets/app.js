(() => {
  const state = {
    topics: [],
    recordings: [],
    activeId: null,
    activeRec: null,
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
    const tid = $('filterTopic').value;
    const params = new URLSearchParams({ action: 'search', q, topic_id: tid });
    const res = await apiFetch(`/api.php?${params.toString()}`);
    state.recordings = res.data || [];
    renderList(q);
  }

  function renderList(q) {
    const ul = $('recordingList');
    const meta = $('searchMeta');
    ul.innerHTML = '';
    if (!state.recordings.length) {
      meta.textContent = q ? `Không tìm thấy bản ghi nào khớp với "${q}".` : 'Chưa có bản ghi nào trong kho.';
      return;
    }
    meta.textContent = q
      ? `Tìm thấy ${state.recordings.length} bản ghi khớp với "${q}".`
      : `Hiển thị ${state.recordings.length} bản ghi.`;

    for (const r of state.recordings) {
      const li = document.createElement('li');
      li.className = 'recording-item' + (r.id === state.activeId ? ' active' : '');
      li.tabIndex = 0;
      li.innerHTML = `
        <div class="recording-item-head">
          <span class="recording-title"></span>
          <span class="badge badge-${r.status}">${statusLabel(r.status)}</span>
        </div>
        <div class="muted">${r.topic_name} · ${r.recorded_at} · ${Number(r.duration_sec).toFixed(1)}s</div>
        <p class="recording-snippet">${r.snippet_html}</p>
      `;
      li.querySelector('.recording-title').textContent = `#${r.id} — ${r.title}`;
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
    $('wsMeta').textContent = `Chủ đề: ${r.topic_name} · Ngày thu: ${r.recorded_at} · Nguồn: ${r.source_info || 'Không rõ'} · Mô hình: ${r.asr_model || 'N/A'}`;

    const badge = $('wsStatusBadge');
    badge.textContent = statusLabel(r.status);
    badge.className = `badge badge-${r.status}`;
    badge.hidden = false;

    const audio = $('wsAudio');
    audio.src = `/audio.php?id=${r.id}&t=${Date.now()}`;

    $('editTitle').value = r.title;
    $('editTopic').value = String(r.topic_id);
    $('editDate').value = r.recorded_at;
    $('editSource').value = r.source_info || '';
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
        audio.currentTime = Number(seg.start || 0);
        audio.play().catch(() => {});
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
  }

  // Audio playback segment highlight sync
  $('wsAudio').addEventListener('timeupdate', () => {
    const t = $('wsAudio').currentTime;
    for (const btn of $('wsSegments').querySelectorAll('.seg-btn')) {
      const s = Number(btn.dataset.start);
      const e = Number(btn.dataset.end);
      btn.classList.toggle('active', t >= s && t <= e);
    }
  });

  $('uploadForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('uploadBtn');
    btn.disabled = true;
    showStatus('Đang tải tệp lên và gửi sang dịch vụ Python ASR để chép lời...');
    try {
      const fd = new FormData($('uploadForm'));
      const res = await apiFetch('/api.php?action=upload', { method: 'POST', body: fd });
      const rec = res.data;
      if (rec.status === 'error') {
        showStatus(`Đã lưu bản ghi #${rec.id} nhưng nhận dạng ASR thất bại — bấm "Thử lại" hoặc nhập thủ công.`, true);
      } else {
        showStatus(`Đã tải lên và chép lời thành công cho bản ghi #${rec.id}!`);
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

  $('searchForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await loadRecordings();
  });
  $('filterTopic').addEventListener('change', () => loadRecordings());

  $('editForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.activeId) return;
    try {
      const payload = {
        title: $('editTitle').value.trim(),
        topic_id: Number($('editTopic').value),
        recorded_at: $('editDate').value,
        source_info: $('editSource').value.trim(),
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
      if (res.data.status === 'done') {
        showStatus(`Thử lại thành công trên đúng bản ghi #${res.data.id}!`);
      } else {
        showStatus(`Thử lại vẫn lỗi: ${res.data.error_message}`, true);
      }
      await loadRecordings();
      await openRecording(res.data.id);
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  $('copyBtn').addEventListener('click', async () => {
    const text = $('editTranscript').value;
    try {
      await navigator.clipboard.writeText(text);
      showStatus('Đã sao chép nội dung lời chép vào bộ nhớ tạm.');
    } catch {
      $('editTranscript').select();
      document.execCommand('copy');
      showStatus('Đã sao chép lời chép.');
    }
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

  // Keyboard shortcuts: / focus search, Ctrl+S save transcript, Space toggle audio
  document.addEventListener('keydown', (e) => {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);
    if (e.key === '/' && !typing) {
      e.preventDefault();
      $('searchInput').focus();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && state.activeId) {
      e.preventDefault();
      $('editForm').requestSubmit();
    } else if (e.key === ' ' && !typing && state.activeId) {
      e.preventDefault();
      const audio = $('wsAudio');
      if (audio.paused) audio.play().catch(() => {}); else audio.pause();
    }
  });

  // Init
  (async () => {
    $('recDate').value = new Date().toISOString().slice(0, 10);
    updateRolePermissions();
    try {
      await loadTopics();
      await loadRecordings();
      const urlRecId = Number(new URLSearchParams(window.location.search).get('recording_id') || 0);
      if (urlRecId > 0) {
        await openRecording(urlRecId);
      }
    } catch (err) {
      showStatus('Không thể tải dữ liệu khởi tạo: ' + err.message, true);
    }
  })();
})();
