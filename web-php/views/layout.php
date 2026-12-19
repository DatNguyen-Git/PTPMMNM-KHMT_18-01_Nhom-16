<?php
declare(strict_types=1);
?><!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Kho ghi âm AI — Chép lời, Tóm tắt &amp; Tra cứu (Nhóm 16)</title>
  <link rel="stylesheet" href="/assets/app.css">
</head>
<body>
  <header class="topbar">
    <div class="container topbar-inner">
      <div>
        <h1>Kho ghi âm AI — Chép lời, Tóm tắt &amp; Tra cứu</h1>
        <p class="subtitle">Đề tài 10 (v1.1) — Nhóm 16 · PHP + PostgreSQL/SQLite + Python ASR &amp; AI (Gemini / Groq / MVSEP / Offline)</p>
      </div>
      <div class="role-box">
        <label for="roleSelect">Vai trò:</label>
        <select id="roleSelect" aria-label="Chọn vai trò thao tác">
          <option value="editor" selected>Biên tập viên (editor)</option>
          <option value="admin">Quản trị viên (admin)</option>
          <option value="viewer">Người xem (viewer)</option>
        </select>
      </div>
    </div>
  </header>

  <main class="container">
    <div id="globalStatus" class="status-banner" role="status" aria-live="polite" hidden></div>

    <div class="grid-top">
      <!-- Upload, Browser Mic & Topic Management -->
      <section class="card" aria-labelledby="uploadHeading">
        <h2 id="uploadHeading">1. Tải ghi âm / Thu trực tiếp &amp; Chép lời AI</h2>
        <form id="uploadForm" enctype="multipart/form-data">
          <div class="form-row">
            <label for="recTitle">Tên bản ghi *</label>
            <input id="recTitle" name="title" type="text" required placeholder="VD: Giới thiệu sinh viên An">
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
              <button type="button" id="micBtn" class="btn btn-secondary" title="Ghi âm trực tiếp từ Micro trình duyệt">🎙 Thu âm</button>
            </div>
            <small id="micStatus" class="muted"></small>
          </div>
          <div class="form-row checkbox-row">
            <input id="recDenoise" name="denoise" type="checkbox" value="1">
            <label for="recDenoise">Khử nhiễu &amp; tách giọng nói trước khi chép lời (MVSEP Free API nếu đã cấu hình key)</label>
          </div>
          <div class="form-row checkbox-row">
            <input id="recConsent" name="consent_confirmed" type="checkbox" value="1" required>
            <label for="recConsent">Tôi xác nhận người nói đã đồng ý cho phép lưu trữ và xử lý bản ghi âm này.</label>
          </div>
          <details class="test-options">
            <summary>Tùy chọn mô phỏng lỗi ASR (dùng khi demo bảo vệ)</summary>
            <div class="form-row">
              <label for="simulateError">Mô phỏng phản hồi Python ASR</label>
              <select id="simulateError" name="simulate_error">
                <option value="">Bình thường</option>
                <option value="timeout">Hết thời gian chờ (HTTP 504 Timeout)</option>
                <option value="fail">Lỗi xử lý (HTTP 500 Fail)</option>
              </select>
            </div>
          </details>
          <button type="submit" id="uploadBtn" class="btn btn-primary">Tải lên, Chép lời &amp; Phân tích AI</button>
        </form>

        <hr>
        <h3>Thêm chủ đề mới</h3>
        <form id="topicForm" class="inline-form">
          <label class="sr-only" for="newTopicName">Tên chủ đề mới</label>
          <input id="newTopicName" type="text" placeholder="Tên chủ đề mới..." required>
          <button type="submit" class="btn btn-secondary">Tạo chủ đề</button>
        </form>
      </section>

      <!-- Hybrid Search, Smart Filters & Sort -->
      <section class="card" aria-labelledby="searchHeading">
        <h2 id="searchHeading">2. Tra cứu thông minh, Lọc thẻ AI &amp; Sắp xếp</h2>
        <form id="searchForm" class="search-bar">
          <label class="sr-only" for="searchInput">Từ khóa hoặc câu hỏi tra cứu</label>
          <input id="searchInput" type="search" placeholder="Tìm từ khóa hoặc hỏi ngữ nghĩa (nhấn / để nhập nhanh)...">
          <label class="sr-only" for="searchMode">Chế độ tìm kiếm</label>
          <select id="searchMode" title="Chế độ tìm kiếm">
            <option value="hybrid" selected>AI Hybrid (Từ khóa + Ngữ nghĩa)</option>
            <option value="keyword">Từ khóa chính xác</option>
          </select>
          <button type="submit" class="btn btn-primary">Tìm</button>
        </form>
        <div class="filter-bar">
          <select id="filterTopic" aria-label="Lọc theo chủ đề">
            <option value="">Tất cả chủ đề</option>
          </select>
          <select id="filterStatus" aria-label="Lọc theo trạng thái">
            <option value="">Mọi trạng thái</option>
            <option value="done">Xong</option>
            <option value="error">Lỗi</option>
            <option value="processing">Đang xử lý</option>
          </select>
          <select id="sortSelect" aria-label="Sắp xếp kết quả">
            <option value="newest" selected>Sắp xếp: Mới nhất</option>
            <option value="oldest">Cũ nhất</option>
            <option value="duration_desc">Thời lượng giảm dần</option>
            <option value="duration_asc">Thời lượng tăng dần</option>
            <option value="title_asc">Tên A → Z</option>
          </select>
          <input id="filterTag" type="text" placeholder="Lọc thẻ AI..." aria-label="Lọc theo thẻ AI">
        </div>
        <p id="searchMeta" class="muted" aria-live="polite"></p>
        <ul id="recordingList" class="recording-list" aria-label="Danh sách kết quả bản ghi"></ul>
      </section>
    </div>

    <!-- Same-screen Waveform Audio Player + AI Insights + Transcript Editor -->
    <section id="workspaceCard" class="card workspace" aria-labelledby="workspaceHeading">
      <div class="workspace-header">
        <h2 id="workspaceHeading">3. Nghe Waveform, Phân tích AI &amp; Hiệu đính lời chép</h2>
        <span id="wsStatusBadge" class="badge" hidden></span>
      </div>

      <div id="wsEmpty" class="empty-state">
        Chọn một bản ghi từ danh sách bên trên (hoặc mở từ trang tra cứu độc lập) để nghe waveform, xem tóm tắt AI và hiệu đính lời chép.
      </div>

      <div id="wsContent" hidden>
        <div class="workspace-grid">
          <div class="ws-audio-col">
            <h3 id="wsTitle"></h3>
            <p id="wsMeta" class="muted"></p>
            <canvas id="waveformCanvas" class="waveform-canvas" width="520" height="72" title="Bấm trực tiếp lên sóng âm để tua"></canvas>
            <audio id="wsAudio" controls preload="metadata" class="audio-player"></audio>
            <p class="hint">Phím tắt: <kbd>Space</kbd> phát/tạm dừng, <kbd>Ctrl+S</kbd> lưu lời chép, <kbd>/</kbd> tìm kiếm. Bấm lên sóng âm để tua.</p>

            <!-- AI Insights Box (Speakr / Scriberr inspired) -->
            <div class="ai-box" aria-live="polite">
              <div class="ai-box-head">
                <strong>✨ Tóm tắt &amp; Smart Tags AI</strong>
                <span id="wsAiProvider" class="muted"></span>
              </div>
              <p id="wsAiSummary" class="ai-summary">Chưa có tóm tắt AI.</p>
              <div id="wsAiTags" class="tag-chips"></div>
              <button type="button" id="analyzeBtn" class="btn btn-secondary btn-sm">Phân tích AI lại (Tóm tắt &amp; Gắn thẻ)</button>
            </div>

            <div id="wsErrorBox" class="error-box" hidden>
              <p id="wsErrorText"></p>
              <button type="button" id="retryBtn" class="btn btn-warning">Thử lại nhận dạng (không tạo bản ghi trùng)</button>
            </div>

            <div class="segments-wrap">
              <h4>Đoạn theo mốc thời gian (bấm để tua)</h4>
              <div id="wsSegments" class="segments-list"></div>
            </div>
          </div>

          <div class="ws-editor-col">
            <form id="editForm">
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
              <div class="form-row">
                <label for="editTranscript">Nội dung lời chép (hiệu đính trực tiếp &amp; cập nhật chỉ mục ngay)</label>
                <textarea id="editTranscript" rows="7" placeholder="Nhập hoặc sửa lời chép tại đây..."></textarea>
              </div>
              <p id="wsEditedAt" class="muted"></p>
              <div class="btn-row">
                <button type="submit" id="saveTranscriptBtn" class="btn btn-primary">Lưu lời chép</button>
                <button type="button" id="copyBtn" class="btn btn-secondary">Sao chép</button>
                <a id="downloadTxtBtn" class="btn btn-secondary" href="#" download>Tải .TXT</a>
                <a id="downloadSrtBtn" class="btn btn-secondary" href="#" download>Tải .SRT</a>
                <button type="button" id="deleteBtn" class="btn btn-danger">Gỡ bản ghi</button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </section>
  </main>

  <footer class="footer container">
    <p>Nhóm 16 · PTPMMNM KHMT 18-01 · v1.1 (AI + Waveform + Free APIs) · MIT License · <a href="http://127.0.0.1:8002" target="_blank" rel="noopener">Mở trang tra cứu độc lập (embed-demo)</a></p>
  </footer>

  <script src="/assets/app.js"></script>
</body>
</html>
