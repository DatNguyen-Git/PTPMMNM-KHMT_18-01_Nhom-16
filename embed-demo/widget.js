(() => {
  const mount = document.getElementById('nhom16-voice-widget');
  if (!mount) return;
  const apiBase = (mount.dataset.apiBase || 'http://127.0.0.1:8000').replace(/\/$/, '');

  mount.innerHTML = `
    <style>
      .n16-form { display: flex; gap: 8px; margin-bottom: 12px; }
      .n16-input {
        flex: 1; padding: 10px 14px; border: 1px solid #1e2d4a; border-radius: 10px;
        background: #131c31; color: #f1f5f9; font: inherit;
      }
      .n16-input:focus { outline: 2px solid #22d3ee; border-color: transparent; }
      .n16-btn {
        padding: 10px 18px; border: 0; border-radius: 10px; color: #fff; font: inherit; font-weight: 600; cursor: pointer;
        background: linear-gradient(135deg, #06b6d4 0%, #3b82f6 52%, #8b5cf6 100%);
      }
      .n16-status { font-size: 0.88rem; color: #94a3b8; margin-bottom: 12px; }
      .n16-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 10px; }
      .n16-item { border: 1px solid #1e2d4a; border-radius: 12px; padding: 14px; background: #131c31; }
      .n16-item a { font-weight: 700; color: #38bdf8; text-decoration: none; }
      .n16-item a:hover { text-decoration: underline; }
      .n16-item mark { background: rgba(34,211,238,0.28); color: #e0f2fe; padding: 0 3px; border-radius: 4px; }
      .n16-audio { width: 100%; margin-top: 10px; }
    </style>
    <form class="n16-form" id="n16Form">
      <input class="n16-input" id="n16Query" type="search" placeholder="Nhập từ khóa cần tra cứu trong S2T (VD: An, FastAPI, PostgreSQL)..." aria-label="Từ khóa tra cứu kho ghi âm S2T">
      <button class="n16-btn" type="submit">Tra cứu S2T</button>
    </form>
    <div class="n16-status" id="n16Status" aria-live="polite">Nhập từ khóa và bấm Tra cứu để tìm trong kho ghi âm S2T.</div>
    <ul class="n16-list" id="n16Results"></ul>
  `;

  const form = mount.querySelector('#n16Form');
  const input = mount.querySelector('#n16Query');
  const status = mount.querySelector('#n16Status');
  const list = mount.querySelector('#n16Results');

  async function runSearch(q) {
    status.textContent = 'Đang tra cứu kho S2T...';
    list.innerHTML = '';
    try {
      const res = await fetch(`${apiBase}/api.php?action=search&mode=hybrid&q=${encodeURIComponent(q)}`);
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Lỗi tra cứu');
      const items = json.data || [];
      if (!items.length) {
        status.textContent = q ? `Không có bản ghi nào khớp với "${q}".` : 'Kho ghi âm S2T hiện đang trống.';
        return;
      }
      status.textContent = `Tìm thấy ${items.length} bản ghi trên S2T:`;
      for (const r of items) {
        const li = document.createElement('li');
        li.className = 'n16-item';
        li.innerHTML = `
          <div><a href="${r.detail_url}" target="_blank" rel="noopener"></a> <small style="color:#94a3b8">(${r.topic_name} · ${r.recorded_at})</small></div>
          <p style="margin:6px 0 0;color:#cbd5e1">${r.snippet_html}</p>
          <audio class="n16-audio" controls preload="none" src="${r.audio_url}"></audio>
        `;
        li.querySelector('a').textContent = `#${r.id} — ${r.title}`;
        list.appendChild(li);
      }
    } catch (err) {
      status.textContent = 'Không thể kết nối kho ghi âm S2T: ' + err.message;
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); runSearch(input.value.trim()); });
  runSearch('');
})();
