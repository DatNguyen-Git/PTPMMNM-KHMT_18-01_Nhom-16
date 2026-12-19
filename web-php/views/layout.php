<?php
declare(strict_types=1);
?><!doctype html>
<html lang="vi" data-theme="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>VoiceArchive Studio — Kho ghi âm AI &amp; Diarization (Nhóm 16)</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap">
  <link rel="stylesheet" href="/assets/app.css">
</head>
<body>
  <div class="app-shell">
    <!-- LEFT SIDEBAR (Library, Smart Search, Filters, Controls) -->
    <aside class="sidebar" aria-label="Thư viện bản ghi âm">
      <div class="brand-bar">
        <div class="brand">
          <div class="brand-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>
              <path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>
            </svg>
          </div>
          <div>
            <div class="brand-name">VoiceArchive <span class="ver-pill">v1.2</span></div>
            <div class="brand-sub">Nhóm 16 · AI Studio</div>
          </div>
        </div>
        <button type="button" id="themeToggle" class="icon-btn" title="Chuyển giao diện Sáng / Tối" aria-label="Đổi giao diện Sáng / Tối">☀</button>
      </div>

      <div class="sidebar-cta">
        <button type="button" id="openUploadModalBtn" class="btn btn-violet btn-full">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 5v14M5 12h14"/></svg>
          Tải ghi âm / Thu trực tiếp
        </button>
      </div>

      <!-- Smart Search & Filters -->
      <div class="sidebar-search">
        <form id="searchForm" class="search-input-wrap">
          <svg class="search-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
          <input id="searchInput" type="search" placeholder="Tìm lời chép, thẻ AI... (nhấn /)" aria-label="Tìm kiếm lời chép">
          <button type="submit" class="sr-only">Tìm</button>
        </form>
        <div class="filter-grid">
          <select id="searchMode" title="Chế độ tìm kiếm" aria-label="Chế độ tìm kiếm">
            <option value="hybrid" selected>✨ AI Hybrid</option>
            <option value="keyword">🔍 Từ khóa</option>
          </select>
          <select id="sortSelect" title="Sắp xếp" aria-label="Sắp xếp kết quả">
            <option value="newest" selected>Mới nhất</option>
            <option value="oldest">Cũ nhất</option>
            <option value="duration_desc">Dài nhất</option>
            <option value="duration_asc">Ngắn nhất</option>
            <option value="title_asc">Tên A→Z</option>
          </select>
          <select id="filterTopic" aria-label="Lọc theo chủ đề">
            <option value="">Mọi chủ đề</option>
          </select>
          <select id="filterStatus" aria-label="Lọc theo trạng thái">
            <option value="">Mọi trạng thái</option>
            <option value="done">Xong</option>
            <option value="error">Lỗi</option>
          </select>
        </div>
        <div class="tag-filter-row" id="activeTagRow" hidden>
          <span class="muted">Đang lọc thẻ:</span>
          <span id="activeTagPill" class="tag-chip active"></span>
          <button type="button" id="clearTagBtn" class="clear-x" title="Bỏ lọc thẻ">×</button>
        </div>
        <input id="filterTag" type="hidden" value="">
        <div id="searchMeta" class="search-meta" aria-live="polite"></div>
      </div>

      <!-- Scrollable Library -->
      <ul id="recordingList" class="library-list" aria-label="Danh sách bản ghi"></ul>

      <!-- Sidebar Footer -->
      <div class="sidebar-footer">
        <form id="topicForm" class="mini-topic-form">
          <input id="newTopicName" type="text" placeholder="+ Thêm chủ đề mới..." aria-label="Tên chủ đề mới" required>
          <button type="submit" class="btn btn-ghost btn-xs">Tạo</button>
        </form>
        <div class="footer-controls">
          <select id="roleSelect" class="role-select" aria-label="Vai trò thao tác">
            <option value="editor" selected>👤 Editor</option>
            <option value="admin">🛡️ Admin</option>
            <option value="viewer">👁️ Viewer</option>
          </select>
          <a href="http://127.0.0.1:8002" target="_blank" rel="noopener" class="embed-link">Embed Demo ↗</a>
        </div>
      </div>
    </aside>

    <!-- MAIN STUDIO STAGE -->
    <main class="studio-main">
      <div id="globalStatus" class="toast" role="status" aria-live="polite" hidden></div>

      <!-- Empty Welcome Stage -->
      <section id="wsEmpty" class="welcome-stage">
        <div class="welcome-card">
          <div class="welcome-glow"></div>
          <div class="welcome-badge">🎙️ Đề tài 10 · PTPMMNM KHMT 18-01 · Nhóm 16</div>
          <h1>Kho ghi âm AI — Chép lời, Tách người nói &amp; Tra cứu tức thì</h1>
          <p>Chọn một bản ghi ở cột bên trái hoặc tải lên tệp âm thanh mới để nghe sóng âm tương tác, phân tách nhiều người nói, xem tóm tắt AI và hiệu đính trực tiếp.</p>
          <div class="welcome-actions">
            <button type="button" id="welcomeUploadBtn" class="btn btn-violet">+ Tải bản ghi âm đầu tiên</button>
            <a href="http://127.0.0.1:8002" target="_blank" rel="noopener" class="btn btn-ghost">Mở trang tra cứu nhúng (embed-demo) ↗</a>
          </div>
          <div class="feature-pills">
            <span>⚡ faster-whisper / Groq / Gemini</span>
            <span>👥 Multi-Speaker Diarization</span>
            <span>✨ Tóm tắt &amp; Smart Tags AI</span>
            <span>🎧 Waveform Click-to-Seek</span>
            <span>🔇 MVSEP Denoise</span>
          </div>
        </div>
      </section>

      <!-- Active Recording Studio -->
      <section id="wsContent" class="studio-workspace" hidden>
        <!-- Sticky Studio Header -->
        <header class="studio-header">
          <div class="studio-title-wrap">
            <div class="title-line">
              <h1 id="wsTitle"></h1>
              <span id="wsStatusBadge" class="status-pill"></span>
            </div>
            <div id="wsMeta" class="meta-pills"></div>
          </div>
          <div class="studio-actions">
            <button type="button" id="copyBtn" class="btn btn-ghost btn-sm" title="Sao chép lời chép">📋 Sao chép</button>
            <a id="downloadTxtBtn" class="btn btn-ghost btn-sm" href="#" download>⬇ .TXT</a>
            <a id="downloadSrtBtn" class="btn btn-ghost btn-sm" href="#" download>⬇ .SRT</a>
            <button type="button" id="deleteBtn" class="btn btn-danger-ghost btn-sm">🗑 Gỡ</button>
          </div>
        </header>

        <!-- Custom Pro Audio Waveform Bar (Scriberr-inspired) -->
        <section class="player-dock" aria-label="Trình phát sóng âm">
          <audio id="wsAudio" preload="metadata" hidden></audio>
          <div class="player-controls">
            <button type="button" id="playPauseBtn" class="play-btn" aria-label="Phát hoặc tạm dừng">
              <svg id="playIcon" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"/></svg>
              <svg id="pauseIcon" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" hidden><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>
            </button>
            <button type="button" id="back5Btn" class="icon-btn" title="Tua lùi 5 giây">-5s</button>
            <button type="button" id="fwd5Btn" class="icon-btn" title="Tua tới 5 giây">+5s</button>
            <div class="timecode"><span id="curTime">00:00</span> <span class="muted">/</span> <span id="totTime">00:00</span></div>
            <select id="speedSelect" class="speed-select" aria-label="Tốc độ phát">
              <option value="0.75">0.75x</option>
              <option value="1" selected>1.0x</option>
              <option value="1.25">1.25x</option>
              <option value="1.5">1.5x</option>
              <option value="2">2.0x</option>
            </select>
          </div>
          <div class="waveform-wrap">
            <canvas id="waveformCanvas" class="waveform-canvas" width="900" height="68" title="Bấm lên sóng âm để tua đến đúng giây"></canvas>
          </div>
        </section>

        <div id="wsErrorBox" class="error-strip" hidden>
          <span id="wsErrorText"></span>
          <button type="button" id="retryBtn" class="btn btn-amber btn-sm">↻ Thử lại nhận dạng (không tạo trùng)</button>
        </div>

        <!-- 2-Column Studio Body: Transcript & Editor (Left) + AI & Speakers Copilot (Right) -->
        <div class="studio-body">
          <div class="transcript-pane">
            <div class="pane-tabs">
              <button type="button" class="tab-btn active" data-tab="segments">💬 Phân đoạn &amp; Người nói</button>
              <button type="button" class="tab-btn" data-tab="editor">📝 Hiệu đính toàn văn (Ctrl+S)</button>
            </div>

            <!-- Tab 1: Multi-Speaker Timestamped Segments (click-to-seek + live highlight) -->
            <div id="tabSegments" class="tab-panel">
              <div id="wsSegments" class="speaker-feed"></div>
            </div>

            <!-- Tab 2: Full Transcript & Metadata Editor (always synced) -->
            <div id="tabEditor" class="tab-panel" hidden>
              <form id="editForm" class="editor-form">
                <div class="form-row">
                  <label for="editTranscript">Nội dung lời chép (sửa trực tiếp — tự cập nhật chỉ mục tìm kiếm ngay)</label>
                  <textarea id="editTranscript" rows="9" placeholder="Nhập hoặc sửa lời chép tại đây..."></textarea>
                </div>
                <div class="form-grid-2">
                  <div class="form-row">
                    <label for="editTitle">Tên bản ghi</label>
                    <input id="editTitle" type="text" required>
                  </div>
                  <div class="form-row">
                    <label for="editTopic">Chủ đề</label>
                    <select id="editTopic"></select>
                  </div>
                </div>
                <div class="form-grid-2">
                  <div class="form-row">
                    <label for="editDate">Ngày thu</label>
                    <input id="editDate" type="date">
                  </div>
                  <div class="form-row">
                    <label for="editSource">Nguồn</label>
                    <input id="editSource" type="text">
                  </div>
                </div>
                <div class="form-row">
                  <label for="editTags">Thẻ phân loại (Smart Tags, ngăn cách bởi dấu phẩy)</label>
                  <input id="editTags" type="text" placeholder="VD: An, PostgreSQL, FastAPI">
                </div>
                <div class="editor-footer">
                  <span id="wsEditedAt" class="muted"></span>
                  <button type="submit" id="saveTranscriptBtn" class="btn btn-violet">💾 Lưu lời chép &amp; Cập nhật chỉ mục</button>
                </div>
              </form>
            </div>
          </div>

          <!-- Right AI Copilot & Speakers Panel -->
          <aside class="copilot-pane" aria-label="Bảng thông tin AI và Người nói">
            <div class="panel-card ai-card">
              <div class="panel-card-head">
                <h3>✨ Tóm tắt AI</h3>
                <span id="wsAiProvider" class="mono-pill"></span>
              </div>
              <p id="wsAiSummary" class="ai-summary-text">Chưa có tóm tắt AI.</p>
              <button type="button" id="analyzeBtn" class="btn btn-ghost btn-xs btn-full">↻ Phân tích AI lại (Gemini / Offline)</button>
            </div>

            <div class="panel-card">
              <div class="panel-card-head">
                <h3>🏷️ Smart Tags</h3>
              </div>
              <div id="wsAiTags" class="tag-chips"></div>
            </div>

            <div class="panel-card">
              <div class="panel-card-head">
                <h3>👥 Người nói (Diarization)</h3>
              </div>
              <p class="muted small-note">Đổi tên hàng loạt để cập nhật lời chép &amp; tệp .SRT:</p>
              <div id="wsSpeakers" class="speaker-list"></div>
            </div>

            <div class="panel-card shortcut-card">
              <div class="panel-card-head"><h3>⌨️ Phím tắt Studio</h3></div>
              <div class="shortcut-row"><kbd>Space</kbd> <span>Phát / Tạm dừng</span></div>
              <div class="shortcut-row"><kbd>/</kbd> <span>Tìm kiếm nhanh</span></div>
              <div class="shortcut-row"><kbd>Ctrl+S</kbd> <span>Lưu hiệu đính</span></div>
            </div>
          </aside>
        </div>
      </section>
    </main>
  </div>

  <!-- UPLOAD & LIVE MIC MODAL -->
  <div id="uploadModal" class="modal-backdrop" hidden>
    <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="uploadModalTitle">
      <div class="modal-head">
        <h2 id="uploadModalTitle">Tải ghi âm / Thu âm trực tiếp</h2>
        <button type="button" id="closeUploadModalBtn" class="icon-btn" aria-label="Đóng">✕</button>
      </div>
      <form id="uploadForm" enctype="multipart/form-data">
        <div class="form-row">
          <label for="recTitle">Tên bản ghi *</label>
          <input id="recTitle" name="title" type="text" required placeholder="VD: Phỏng vấn sinh viên An">
        </div>
        <div class="form-grid-2">
          <div class="form-row">
            <label for="recTopic">Chủ đề *</label>
            <select id="recTopic" name="topic_id" required></select>
          </div>
          <div class="form-row">
            <label for="recDate">Ngày thu *</label>
            <input id="recDate" name="recorded_at" type="date" required>
          </div>
        </div>
        <div class="form-row">
          <label for="recSource">Nguồn bản ghi</label>
          <input id="recSource" name="source_info" type="text" placeholder="VD: Tự thu nhóm 16 / Common Voice Vi">
        </div>
        <div class="form-row">
          <label for="recFile">Tệp âm thanh (WAV, MP3, OGG, FLAC, M4A, WEBM · ≤ 120s) *</label>
          <div class="mic-row">
            <input id="recFile" name="audio" type="file" accept="audio/*" required>
            <button type="button" id="micBtn" class="btn btn-ghost btn-sm">🎙 Thu âm</button>
          </div>
          <small id="micStatus" class="muted"></small>
        </div>
        <div class="form-row checkbox-row">
          <input id="recDenoise" name="denoise" type="checkbox" value="1">
          <label for="recDenoise">Khử nhiễu &amp; tách giọng nói (MVSEP Free API nếu đã cấu hình)</label>
        </div>
        <div class="form-row checkbox-row">
          <input id="recConsent" name="consent_confirmed" type="checkbox" value="1" required>
          <label for="recConsent">Tôi xác nhận người nói đã đồng ý cho phép lưu trữ và xử lý bản ghi này.</label>
        </div>
        <details class="test-options">
          <summary>Tùy chọn mô phỏng lỗi ASR (dùng khi demo bảo vệ)</summary>
          <div class="form-row" style="margin-top:8px">
            <label for="simulateError">Mô phỏng phản hồi Python ASR</label>
            <select id="simulateError" name="simulate_error">
              <option value="">Bình thường</option>
              <option value="timeout">Hết thời gian chờ (HTTP 504 Timeout)</option>
              <option value="fail">Lỗi xử lý (HTTP 500 Fail)</option>
            </select>
          </div>
        </details>
        <div class="modal-foot">
          <button type="button" id="cancelUploadBtn" class="btn btn-ghost">Hủy</button>
          <button type="submit" id="uploadBtn" class="btn btn-violet">Tải lên, Chép lời &amp; Phân tích AI</button>
        </div>
      </form>
    </div>
  </div>

  <script src="/assets/app.js"></script>
</body>
</html>
