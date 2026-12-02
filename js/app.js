(function () {
  'use strict';

  const STORAGE_URL_KEY = 'hethongnhap_apps_script_url';
  const STORAGE_DEMO_RECORDS_KEY = 'hethongnhap_demo_records_v1';
  const IDB_NAME = 'HeThongNhapMBL_FastIndex';
  const IDB_STORE = 'cache';
  const IDB_STUDENT_KEY = 'student_index_v1';
  const INDEX_TTL_MS = 6 * 60 * 60 * 1000; // Tự động làm mới bộ nhớ đệm sau 6 giờ

  // Dữ liệu mẫu chỉ dùng khi chưa cấu hình APPS_SCRIPT_URL (chế độ xem trước)
  const DEMO_STUDENTS = {
    SV001: {
      mssv: 'SV001',
      hoTen: 'Nguyễn Minh Anh',
      sdt: '0912345678',
      sdtSource: 'student_sheet',
      gioiTinh: 'Nữ',
      ngaySinh: '15/08/2001',
      lopHoc: 'CNTT-TX01',
      khoaHoc: '2022 - 2026',
      nganh: 'Công nghệ thông tin',
      trangThai: 'Đang học',
      khoa: 'Khoa Công nghệ Thông tin',
    },
    SV002: {
      mssv: 'SV002',
      hoTen: 'Trần Quốc Bảo',
      sdt: '',
      sdtSource: '',
      gioiTinh: 'Nam',
      ngaySinh: '22/03/1999',
      lopHoc: 'QTKD-TX02',
      khoaHoc: '2021 - 2025',
      nganh: 'Quản trị kinh doanh',
      trangThai: 'Đang học',
      khoa: 'Khoa Kinh tế & Quản trị',
    },
  };

  const cfg = window.APP_CONFIG || { FORM_TYPES: [] };

  const state = {
    activeTypeKey: cfg.FORM_TYPES[0] ? cfg.FORM_TYPES[0].key : '',
    currentStudent: null,
    isAlreadySubmitted: false,
    lookupTimer: null,
    lookupSeq: 0,
    lookupAbortController: null,
    lookupCache: new Map(), // Cache phía trình duyệt (key: type::MSSV) cho phản hồi tức thì
    studentIndex: new Map(), // Chỉ mục RAM toàn bộ 26.000+ SV -> tra cứu 0ms
    targetIndex: new Map(), // Chỉ mục RAM các Sheet đích -> kiểm tra trùng & SĐT 0ms
    indexReady: false,
    isIndexSyncing: false,
    isSubmitting: false,
  };

  // DOM refs
  const els = {
    siteTitle: document.getElementById('siteTitle'),
    siteSubtitle: document.getElementById('siteSubtitle'),
    siteLogoImg: document.getElementById('siteLogoImg'),
    siteFavicon: document.getElementById('siteFavicon'),
    studentDbLink: document.getElementById('studentDbLink'),
    syncIndexBtn: document.getElementById('syncIndexBtn'),
    syncIndexText: document.getElementById('syncIndexText'),
    connectionBadge: document.getElementById('connectionBadge'),
    connectionText: document.getElementById('connectionText'),
    demoBanner: document.getElementById('demoBanner'),
    bannerSetupBtn: document.getElementById('bannerSetupBtn'),
    openSettingsBtn: document.getElementById('openSettingsBtn'),

    formTypeGrid: document.getElementById('formTypeGrid'),
    activeTypeLabel: document.getElementById('activeTypeLabel'),
    activeSheetLink: document.getElementById('activeSheetLink'),
    historyTypeLabel: document.getElementById('historyTypeLabel'),
    historyTotalBadge: document.getElementById('historyTotalBadge'),

    entryForm: document.getElementById('entryForm'),
    mssvInput: document.getElementById('mssvInput'),
    lookupBtn: document.getElementById('lookupBtn'),
    lookupSpinner: document.getElementById('lookupSpinner'),
    lookupBtnText: document.getElementById('lookupBtnText'),
    mssvFeedback: document.getElementById('mssvFeedback'),

    studentPreviewCard: document.getElementById('studentPreviewCard'),
    previewTrangThai: document.getElementById('previewTrangThai'),
    previewNgaySinh: document.getElementById('previewNgaySinh'),
    previewGioiTinh: document.getElementById('previewGioiTinh'),
    previewLopHoc: document.getElementById('previewLopHoc'),
    previewKhoaHoc: document.getElementById('previewKhoaHoc'),
    previewKhoa: document.getElementById('previewKhoa'),

    duplicateWarning: document.getElementById('duplicateWarning'),
    duplicateWarningText: document.getElementById('duplicateWarningText'),
    allowDuplicateCheckbox: document.getElementById('allowDuplicateCheckbox'),

    hoTenInput: document.getElementById('hoTenInput'),
    nganhInput: document.getElementById('nganhInput'),
    sdtInput: document.getElementById('sdtInput'),
    sdtFeedback: document.getElementById('sdtFeedback'),
    ngayNhapDisplay: document.getElementById('ngayNhapDisplay'),

    resetFormBtn: document.getElementById('resetFormBtn'),
    submitBtn: document.getElementById('submitBtn'),
    submitSpinner: document.getElementById('submitSpinner'),
    submitBtnText: document.getElementById('submitBtnText'),

    refreshHistoryBtn: document.getElementById('refreshHistoryBtn'),
    recentTableBody: document.getElementById('recentTableBody'),

    settingsModal: document.getElementById('settingsModal'),
    scriptUrlInput: document.getElementById('scriptUrlInput'),
    healthResultBox: document.getElementById('healthResultBox'),
    clearUrlBtn: document.getElementById('clearUrlBtn'),
    testUrlBtn: document.getElementById('testUrlBtn'),
    saveUrlBtn: document.getElementById('saveUrlBtn'),

    toastContainer: document.getElementById('toastContainer'),
  };

  /* =========================================================================
   * KHỞI TẠO
   * ======================================================================= */
  function init() {
    if (cfg.SITE_TITLE) {
      els.siteTitle.textContent = cfg.SITE_TITLE;
      document.title = cfg.SITE_TITLE;
    }
    if (cfg.SITE_SUBTITLE) {
      els.siteSubtitle.textContent = cfg.SITE_SUBTITLE;
    }
    if (cfg.LOGO_URL && els.siteLogoImg) {
      els.siteLogoImg.src = cfg.LOGO_URL;
      els.siteLogoImg.onerror = () => {
        els.siteLogoImg.onerror = null;
        els.siteLogoImg.src = 'assets/logo.svg';
      };
      if (els.siteFavicon) {
        els.siteFavicon.href = cfg.LOGO_URL;
      }
    }
    if (cfg.STUDENT_SHEET_URL) {
      els.studentDbLink.href = cfg.STUDENT_SHEET_URL;
    }

    renderFormTypeCards();
    updateActiveTypeUI();
    updateClock();
    setInterval(updateClock, 15000);

    bindEvents();
    checkConnectionAndLoad();
    initFastIndex();
  }

  function getScriptUrl() {
    const configUrl = String(cfg.APPS_SCRIPT_URL || '').trim();
    if (configUrl) return configUrl;
    return String(localStorage.getItem(STORAGE_URL_KEY) || '').trim();
  }

  function isDemoMode() {
    return !getScriptUrl();
  }

  function getActiveType() {
    return cfg.FORM_TYPES.find((t) => t.key === state.activeTypeKey) || cfg.FORM_TYPES[0];
  }

  /* =========================================================================
   * GIAO DIỆN CHỌN LOẠI DỮ LIỆU
   * ======================================================================= */
  function renderFormTypeCards() {
    els.formTypeGrid.innerHTML = '';
    cfg.FORM_TYPES.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'type-card' + (item.key === state.activeTypeKey ? ' is-active' : '');
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(item.key === state.activeTypeKey));
      btn.dataset.typeKey = item.key;

      btn.innerHTML = `
        <div class="type-card__top">
          <span class="type-card__badge">${escapeHtml(item.badge || 'Biểu mẫu')}</span>
          <span class="type-card__check" aria-hidden="true">${item.key === state.activeTypeKey ? '✓' : ''}</span>
        </div>
        <h3 class="type-card__title">${escapeHtml(item.title)}</h3>
        <p class="type-card__desc">${escapeHtml(item.description || item.sheetTitle || '')}</p>
      `;

      btn.addEventListener('click', () => selectFormType(item.key));
      els.formTypeGrid.appendChild(btn);
    });
  }

  function selectFormType(key) {
    if (key === state.activeTypeKey) return;
    state.activeTypeKey = key;
    renderFormTypeCards();
    updateActiveTypeUI();

    // Nếu đang có MSSV đã tra cứu, kiểm tra lại tình trạng trùng cho loại biểu mẫu mới
    const currentMssv = els.mssvInput.value.trim();
    if (currentMssv && state.currentStudent) {
      lookupStudent(currentMssv);
    } else {
      hideDuplicateWarning();
    }

    loadRecentRecords();
  }

  function updateActiveTypeUI() {
    const active = getActiveType();
    if (!active) return;
    els.activeTypeLabel.textContent = active.title;
    els.historyTypeLabel.textContent = active.title;
    if (active.sheetUrl) {
      els.activeSheetLink.href = active.sheetUrl;
      els.activeSheetLink.classList.remove('hidden');
    } else {
      els.activeSheetLink.classList.add('hidden');
    }
  }

  /* =========================================================================
   * SỰ KIỆN
   * ======================================================================= */
  function bindEvents() {
    // Tra cứu tức thì 0ms nếu khớp trong RAM Index; ngược lại debounce nhẹ
    els.mssvInput.addEventListener('input', () => {
      const val = els.mssvInput.value.trim();

      if (state.lookupTimer) clearTimeout(state.lookupTimer);
      if (!val) {
        clearStudentFields();
        setMssvFeedback(
          'Hệ thống tự động tra cứu Họ tên và Ngành từ danh sách sinh viên ngay khi bạn nhập MSSV.',
          ''
        );
        return;
      }

      // ⚡ 1 PHÁT RA LUÔN (0ms): Nếu bộ nhớ nhanh đã sẵn sàng và khớp MSSV -> hiện ngay lập tức không chờ!
      const normKey = normalizeMssvKey(val);
      if (state.indexReady && state.studentIndex.has(normKey)) {
        const instantData = buildInstantResultFromRam(normKey, state.activeTypeKey);
        if (instantData) {
          applyLookupResult(instantData, val, false);
          return;
        }
      }

      clearStudentFields();
      if (val.length >= 4) {
        state.lookupTimer = setTimeout(() => {
          lookupStudent(val, false);
        }, state.indexReady ? 220 : 350);
      }
    });

    // Nhấn Enter trong ô MSSV -> tra cứu ngay (nếu RAM chưa có thì kiểm tra trực tiếp Google Sheet)
    els.mssvInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (state.lookupTimer) clearTimeout(state.lookupTimer);
        const val = els.mssvInput.value.trim();
        if (val) lookupStudent(val, true);
      }
    });

    els.lookupBtn.addEventListener('click', () => {
      if (state.lookupTimer) clearTimeout(state.lookupTimer);
      const val = els.mssvInput.value.trim();
      if (!val) {
        setMssvFeedback('Vui lòng nhập Mã số sinh viên trước khi tra cứu.', 'error');
        els.mssvInput.focus();
        return;
      }
      lookupStudent(val, true);
    });

    if (els.syncIndexBtn) {
      els.syncIndexBtn.addEventListener('click', () => {
        if (!state.isIndexSyncing) {
          syncFastIndexFromSheets(true);
        }
      });
    }

    els.sdtInput.addEventListener('input', () => {
      validatePhone(false);
      updateSubmitState();
    });

    els.sdtInput.addEventListener('blur', () => {
      validatePhone(true);
      updateSubmitState();
    });

    els.allowDuplicateCheckbox.addEventListener('change', updateSubmitState);
    els.resetFormBtn.addEventListener('click', resetForm);
    els.entryForm.addEventListener('submit', handleSubmit);
    els.refreshHistoryBtn.addEventListener('click', () => loadRecentRecords(true));

    // Settings Modal
    els.openSettingsBtn.addEventListener('click', openSettingsModal);
    els.bannerSetupBtn.addEventListener('click', openSettingsModal);
    els.settingsModal.addEventListener('click', (e) => {
      if (e.target && e.target.dataset && e.target.dataset.closeModal === 'true') {
        closeSettingsModal();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !els.settingsModal.classList.contains('hidden')) {
        closeSettingsModal();
      }
    });

    els.testUrlBtn.addEventListener('click', () => testScriptUrl(els.scriptUrlInput.value.trim()));
    els.saveUrlBtn.addEventListener('click', saveScriptUrl);
    els.clearUrlBtn.addEventListener('click', clearSavedScriptUrl);
  }

  /* =========================================================================
   * GIẢI THUẬT TRA CỨU SIÊU NHANH (< 1 GIÂY)
   * Tầng 0: Cache trình duyệt (0ms)
   * Tầng 1: Truy vấn trực tiếp song song Google Visualization Query (gviz/tq JSONP)
   *         trên Sheet Sinh viên + Sheet Đích (~0.5 - 0.9s, không qua cold-start Apps Script)
   * Tầng 2: Tự động dự phòng (fallback) sang Apps Script nếu Sheet để chế độ riêng tư
   * ======================================================================= */
  function extractSheetId(url) {
    const m = String(url || '').match(/\/d\/([a-zA-Z0-9-_]+)/);
    return m ? m[1] : '';
  }

  function queryGvizJsonp(sheetId, tqQuery, timeoutMs) {
    return new Promise((resolve, reject) => {
      if (!sheetId) {
        reject(new Error('Thiếu Sheet ID'));
        return;
      }

      const cbName =
        '__gvizCb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      const script = document.createElement('script');
      let settled = false;

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        try {
          delete window[cbName];
        } catch {
          window[cbName] = undefined;
        }
        if (script.parentNode) script.parentNode.removeChild(script);
      };

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('GVIZ_TIMEOUT'));
      }, timeoutMs || 3500);

      window[cbName] = (response) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (!response || response.status === 'error') {
          reject(new Error('GVIZ_QUERY_ERROR'));
          return;
        }
        resolve(response.table || { cols: [], rows: [] });
      };

      script.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('GVIZ_LOAD_ERROR'));
      };

      const tqx = `out:json;responseHandler:${cbName}`;
      script.src =
        `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq` +
        `?tqx=${encodeURIComponent(tqx)}&tq=${encodeURIComponent(tqQuery)}`;
      script.async = true;
      document.head.appendChild(script);
    });
  }

  function normalizeHeaderText(str) {
    return String(str || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/\s+/g, ' ');
  }

  function findHeaderIdx(headers, candidates, fallbackIdx) {
    for (let i = 0; i < candidates.length; i++) {
      const exact = headers.indexOf(candidates[i]);
      if (exact !== -1) return exact;
    }
    for (let j = 0; j < candidates.length; j++) {
      for (let k = 0; k < headers.length; k++) {
        if (headers[k].includes(candidates[j])) return k;
      }
    }
    return fallbackIdx;
  }

  function gvizCellText(rowCells, idx) {
    if (idx < 0 || !rowCells || idx >= rowCells.length) return '';
    const cell = rowCells[idx];
    if (!cell) return '';
    if (cell.f != null && String(cell.f).trim() !== '') return String(cell.f).trim();
    if (cell.v != null) return String(cell.v).trim();
    return '';
  }

  function buildMssvWhereClause(mssv) {
    const clean = String(mssv || '').trim();
    // Nếu là chuỗi số thuần không bắt đầu bằng 0 (<= 15 chữ số) -> so khớp số trực tiếp (nhanh nhất trên cột number)
    if (/^[1-9]\d{2,14}$/.test(clean)) {
      return `B = ${clean}`;
    }
    const escaped = clean.replace(/'/g, "\\'");
    return `B = '${escaped}'`;
  }

  async function lookupViaGvizFast(mssv, activeTypeKey) {
    const startedAt = performance.now();
    const studentSheetId = extractSheetId(cfg.STUDENT_SHEET_URL);
    if (!studentSheetId) throw new Error('NO_STUDENT_SHEET_ID');

    const whereClause = buildMssvWhereClause(mssv);
    const studentQuery = `select * where ${whereClause} limit 1`;

    // Chạy song song: tra cứu Sheet sinh viên + kiểm tra trùng & SĐT trên các Sheet biểu mẫu
    const formTypes = Array.isArray(cfg.FORM_TYPES) ? cfg.FORM_TYPES : [];
    const targetQueries = formTypes.map((ft) => {
      const sid = extractSheetId(ft.sheetUrl);
      if (!sid) return Promise.resolve({ key: ft.key, row: null });
      const escaped = String(mssv || '').trim().replace(/'/g, "\\'");
      const targetWhere = /^[1-9]\d{2,14}$/.test(String(mssv || '').trim())
        ? `B = ${String(mssv || '').trim()} or B = '${escaped}'`
        : `B = '${escaped}'`;
      return queryGvizJsonp(sid, `select A,B,C,D,E,F where ${targetWhere}`, 2800)
        .then((table) => {
          const rows = table.rows || [];
          if (!rows.length) return { key: ft.key, row: null };
          const lastCells = rows[rows.length - 1].c || [];
          return {
            key: ft.key,
            row: {
              exists: true,
              stt: gvizCellText(lastCells, 0),
              mssv: gvizCellText(lastCells, 1),
              hoTen: gvizCellText(lastCells, 2),
              sdt: normalizePhone(gvizCellText(lastCells, 3)),
              nganh: gvizCellText(lastCells, 4),
              ngayNhap: gvizCellText(lastCells, 5),
            },
          };
        })
        .catch(() => ({ key: ft.key, row: null }));
    });

    const [studentTable, ...targetResults] = await Promise.all([
      queryGvizJsonp(studentSheetId, studentQuery, 3500),
      ...targetQueries,
    ]);

    const rows = studentTable.rows || [];
    if (!rows.length) {
      // Nếu là số mà chưa thấy, thử thêm so khớp dạng chuỗi (phòng trường hợp ô dạng text)
      const clean = String(mssv || '').trim();
      if (/^[1-9]\d{2,14}$/.test(clean)) {
        const retryTable = await queryGvizJsonp(
          studentSheetId,
          `select * where B = '${clean}' limit 1`,
          2500
        );
        if (retryTable.rows && retryTable.rows.length) {
          studentTable.rows = retryTable.rows;
          if (!studentTable.cols || !studentTable.cols.length) {
            studentTable.cols = retryTable.cols;
          }
        }
      }
    }

    if (!studentTable.rows || !studentTable.rows.length) {
      return {
        ok: true,
        found: false,
        fastEngine: 'gviz',
        elapsedMs: Math.round(performance.now() - startedAt),
        message: `Không tìm thấy sinh viên có mã "${mssv}" trong hệ thống.`,
      };
    }

    const headers = (studentTable.cols || []).map((c) => normalizeHeaderText(c.label || ''));
    const idx = {
      mssv: findHeaderIdx(headers, ['ma sinh vien', 'mssv', 'ma sv'], 1),
      hoDem: findHeaderIdx(headers, ['ho dem', 'ho lot', 'ho'], 2),
      ten: findHeaderIdx(headers, ['ten'], 3),
      gioiTinh: findHeaderIdx(headers, ['gioi tinh'], 4),
      ngaySinh: findHeaderIdx(headers, ['ngay sinh'], 5),
      maLop: findHeaderIdx(headers, ['ma lop'], 6),
      lopHoc: findHeaderIdx(headers, ['lop hoc', 'lop'], 7),
      khoaHoc: findHeaderIdx(headers, ['khoa hoc'], 9),
      nganh: findHeaderIdx(headers, ['nganh'], 12),
      trangThai: findHeaderIdx(headers, ['trang thai'], 14),
      khoa: findHeaderIdx(headers, ['khoa'], 16),
      sdt: findHeaderIdx(
        headers,
        ['sdt', 'so dien thoai', 'dien thoai', 'so dt', 'di dong', 'mobile', 'phone', 'lien he'],
        -1
      ),
    };

    const cells = studentTable.rows[0].c || [];
    const hoDem = gvizCellText(cells, idx.hoDem);
    const ten = gvizCellText(cells, idx.ten);
    const hoTen = [hoDem, ten].filter(Boolean).join(' ');
    let sdt = idx.sdt >= 0 ? normalizePhone(gvizCellText(cells, idx.sdt)) : '';
    let sdtSource = sdt ? 'student_sheet' : '';

    // Khôi phục số 0 đầu nếu Sheet lưu dạng số (VD: 912345678 -> 0912345678)
    if (/^[35789]\d{8}$/.test(sdt)) sdt = '0' + sdt;

    const activeTarget = targetResults.find((t) => t.key === activeTypeKey);
    const existingRow = activeTarget && activeTarget.row ? activeTarget.row : null;

    if (!sdt) {
      const anyWithPhone = targetResults.find((t) => t.row && t.row.sdt);
      if (anyWithPhone) {
        sdt = anyWithPhone.row.sdt;
        if (/^[35789]\d{8}$/.test(sdt)) sdt = '0' + sdt;
        sdtSource = 'previous_submission';
      }
    }

    return {
      ok: true,
      found: true,
      fastEngine: 'gviz',
      elapsedMs: Math.round(performance.now() - startedAt),
      student: {
        mssv: gvizCellText(cells, idx.mssv) || String(mssv).trim(),
        hoDem,
        ten,
        hoTen,
        sdt,
        sdtSource,
        gioiTinh: gvizCellText(cells, idx.gioiTinh),
        ngaySinh: gvizCellText(cells, idx.ngaySinh),
        maLop: gvizCellText(cells, idx.maLop),
        lopHoc: gvizCellText(cells, idx.lopHoc),
        khoaHoc: gvizCellText(cells, idx.khoaHoc),
        nganh: gvizCellText(cells, idx.nganh),
        trangThai: gvizCellText(cells, idx.trangThai),
        khoa: gvizCellText(cells, idx.khoa),
      },
      alreadySubmitted: Boolean(existingRow),
      existingRow,
    };
  }

  /* =========================================================================
   * BỘ NHỚ CHỈ MỤC SIÊU TỐC (RAM MAP + INDEXEDDB -> TRA CỨU 0ms "1 PHÁT RA LUÔN")
   * - Lần mở đầu: tải ngầm file CSV nén (~530KB) từ Google Sheet -> nạp vào RAM + IndexedDB.
   * - Các lần mở sau: đọc thẳng từ IndexedDB vào RAM trong ~80ms, tra cứu mọi SV chỉ 0ms.
   * - Song song nạp chỉ mục các Sheet đích để kiểm tra trùng & tự điền SĐT trong 0ms.
   * ======================================================================= */
  function normalizeMssvKey(val) {
    return String(val || '').trim().toUpperCase().replace(/\s+/g, '');
  }

  function setSyncIndexStatus(mode, text) {
    if (!els.syncIndexBtn || !els.syncIndexText) return;
    els.syncIndexBtn.className = 'status-pill status-pill--btn status-pill--' + mode;
    els.syncIndexText.textContent = text;
  }

  function openFastIdb() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('NO_IDB'));
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IDB_OPEN_ERR'));
    });
  }

  async function idbGet(key) {
    try {
      const db = await openFastIdb();
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function idbSet(key, value) {
    try {
      const db = await openFastIdb();
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Bỏ qua nếu trình duyệt chặn IndexedDB (chế độ ẩn danh cũ)
    }
  }

  // Bộ phân tích CSV chuẩn RFC-4180 tốc độ cao (O(N), không dùng regex nặng)
  function parseCsvFast(text) {
    const rows = [];
    if (!text) return rows;
    let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; // Bỏ UTF-8 BOM nếu có
    const len = text.length;
    let row = [];
    let field = '';
    let inQuotes = false;

    while (i < len) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < len && text[i + 1] === '"') {
            field += '"';
            i += 2;
            continue;
          }
          inQuotes = false;
          i++;
          continue;
        }
        field += ch;
        i++;
      } else {
        if (ch === '"' && field.length === 0) {
          inQuotes = true;
          i++;
        } else if (ch === ',') {
          row.push(field);
          field = '';
          i++;
        } else if (ch === '\r') {
          row.push(field);
          field = '';
          rows.push(row);
          row = [];
          i += i + 1 < len && text[i + 1] === '\n' ? 2 : 1;
        } else if (ch === '\n') {
          row.push(field);
          field = '';
          rows.push(row);
          row = [];
          i++;
        } else {
          field += ch;
          i++;
        }
      }
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows;
  }

  function hydrateStudentIndexFromCompactList(records) {
    const map = new Map();
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (!r || !r.m) continue;
      map.set(normalizeMssvKey(r.m), r);
    }
    state.studentIndex = map;
    state.indexReady = map.size > 0;
  }

  function expandCompactStudent(c) {
    return {
      mssv: c.m || '',
      hoTen: c.n || '',
      sdt: c.p || '',
      sdtSource: c.p ? 'student_sheet' : '',
      gioiTinh: c.g || '',
      ngaySinh: c.b || '',
      maLop: c.ml || '',
      lopHoc: c.l || '',
      khoaHoc: c.kh || '',
      nganh: c.ng || '',
      trangThai: c.st || '',
      khoa: c.k || '',
    };
  }

  function upsertTargetIndexRecord(typeKey, record) {
    if (!typeKey || !record || !record.mssv) return;
    let map = state.targetIndex.get(typeKey);
    if (!map) {
      map = new Map();
      state.targetIndex.set(typeKey, map);
    }
    map.set(normalizeMssvKey(record.mssv), record);
  }

  async function preloadTargetSheetsIndex() {
    const formTypes = Array.isArray(cfg.FORM_TYPES) ? cfg.FORM_TYPES : [];
    await Promise.all(
      formTypes.map(async (ft) => {
        const sid = extractSheetId(ft.sheetUrl);
        if (!sid) return;
        try {
          const table = await queryGvizJsonp(sid, 'select A,B,C,D,E,F where B is not null', 3500);
          const map = new Map();
          const rows = table.rows || [];
          for (let i = 0; i < rows.length; i++) {
            const c = rows[i].c || [];
            const mssv = gvizCellText(c, 1);
            if (!mssv) continue;
            let sdt = normalizePhone(gvizCellText(c, 3));
            if (/^[35789]\d{8}$/.test(sdt)) sdt = '0' + sdt;
            map.set(normalizeMssvKey(mssv), {
              exists: true,
              stt: gvizCellText(c, 0),
              mssv,
              hoTen: gvizCellText(c, 2),
              sdt,
              nganh: gvizCellText(c, 4),
              ngayNhap: gvizCellText(c, 5),
            });
          }
          state.targetIndex.set(ft.key, map);
        } catch {
          // Bỏ qua nếu sheet chưa chia sẻ công khai
        }
      })
    );
  }

  function buildInstantResultFromRam(normMssv, activeTypeKey) {
    const compact = state.studentIndex.get(normMssv);
    if (!compact) return null;

    const student = expandCompactStudent(compact);
    const activeMap = state.targetIndex.get(activeTypeKey);
    const existingRow = activeMap ? activeMap.get(normMssv) || null : null;

    // Nếu Sheet sinh viên chưa có SĐT, tìm trong bộ nhớ RAM của các Sheet biểu mẫu (0ms)
    if (!student.sdt) {
      if (existingRow && existingRow.sdt) {
        student.sdt = existingRow.sdt;
        student.sdtSource = 'previous_submission';
      } else {
        for (const [, map] of state.targetIndex.entries()) {
          const found = map.get(normMssv);
          if (found && found.sdt) {
            student.sdt = found.sdt;
            student.sdtSource = 'previous_submission';
            break;
          }
        }
      }
    }

    return {
      ok: true,
      found: true,
      fastEngine: 'ram',
      elapsedMs: 0,
      student,
      alreadySubmitted: Boolean(existingRow),
      existingRow,
    };
  }

  async function initFastIndex() {
    if (isDemoMode()) {
      setSyncIndexStatus('demo', 'Chế độ xem trước');
      return;
    }

    // Chạy song song nạp chỉ mục các Sheet đích (nhỏ, ~0.4s)
    preloadTargetSheetsIndex();

    // Bước 1: Thử nạp ngay từ IndexedDB (mất ~60-120ms -> sẵn sàng 0ms lập tức)
    const cached = await idbGet(IDB_STUDENT_KEY);
    if (cached && Array.isArray(cached.records) && cached.records.length > 0) {
      hydrateStudentIndexFromCompactList(cached.records);
      setSyncIndexStatus(
        'fast',
        `⚡ ${state.studentIndex.size.toLocaleString('vi-VN')} SV (0ms)`
      );

      // Nếu dữ liệu cũ hơn 6 giờ, tự động làm mới ngầm không làm gián đoạn người dùng
      if (!cached.updatedAt || Date.now() - cached.updatedAt > INDEX_TTL_MS) {
        syncFastIndexFromSheets(false);
      }
      return;
    }

    // Bước 2: Lần đầu tiên mở trên máy này -> tải ngầm CSV nén (~530KB)
    syncFastIndexFromSheets(false);
  }

  async function syncFastIndexFromSheets(manualTrigger) {
    const studentSheetId = extractSheetId(cfg.STUDENT_SHEET_URL);
    if (!studentSheetId || state.isIndexSyncing) return;

    state.isIndexSyncing = true;
    setSyncIndexStatus('pending', 'Đang đồng bộ danh sách SV...');

    try {
      const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
        studentSheetId
      )}/export?format=csv`;
      const res = await fetch(csvUrl, { method: 'GET', cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const csvText = await res.text();
      const rows = parseCsvFast(csvText);
      if (rows.length < 2) throw new Error('CSV_EMPTY');

      const headers = rows[0].map(normalizeHeaderText);
      const idx = {
        mssv: findHeaderIdx(headers, ['ma sinh vien', 'mssv', 'ma sv'], 1),
        hoDem: findHeaderIdx(headers, ['ho dem', 'ho lot', 'ho'], 2),
        ten: findHeaderIdx(headers, ['ten'], 3),
        gioiTinh: findHeaderIdx(headers, ['gioi tinh'], 4),
        ngaySinh: findHeaderIdx(headers, ['ngay sinh'], 5),
        maLop: findHeaderIdx(headers, ['ma lop'], 6),
        lopHoc: findHeaderIdx(headers, ['lop hoc', 'lop'], 7),
        khoaHoc: findHeaderIdx(headers, ['khoa hoc'], 9),
        nganh: findHeaderIdx(headers, ['nganh'], 12),
        trangThai: findHeaderIdx(headers, ['trang thai'], 14),
        khoa: findHeaderIdx(headers, ['khoa'], 16),
        sdt: findHeaderIdx(
          headers,
          ['sdt', 'so dien thoai', 'dien thoai', 'so dt', 'di dong', 'mobile', 'phone', 'lien he'],
          -1
        ),
      };

      const compactList = [];
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const m = String(r[idx.mssv] || '').trim();
        if (!m) continue;

        const hoDem = String(r[idx.hoDem] || '').trim();
        const ten = String(r[idx.ten] || '').trim();
        let sdt = idx.sdt >= 0 ? normalizePhone(r[idx.sdt] || '') : '';
        if (/^[35789]\d{8}$/.test(sdt)) sdt = '0' + sdt;

        compactList.push({
          m,
          n: hoDem && ten ? `${hoDem} ${ten}` : hoDem || ten,
          p: sdt,
          g: String(r[idx.gioiTinh] || '').trim(),
          b: String(r[idx.ngaySinh] || '').trim(),
          ml: String(r[idx.maLop] || '').trim(),
          l: String(r[idx.lopHoc] || '').trim(),
          kh: String(r[idx.khoaHoc] || '').trim(),
          ng: String(r[idx.nganh] || '').trim(),
          st: String(r[idx.trangThai] || '').trim(),
          k: String(r[idx.khoa] || '').trim(),
        });
      }

      hydrateStudentIndexFromCompactList(compactList);
      await Promise.all([
        idbSet(IDB_STUDENT_KEY, { updatedAt: Date.now(), records: compactList }),
        preloadTargetSheetsIndex(),
      ]);

      setSyncIndexStatus(
        'fast',
        `⚡ ${state.studentIndex.size.toLocaleString('vi-VN')} SV (0ms)`
      );

      if (manualTrigger) {
        showToast(
          `Đã đồng bộ ${state.studentIndex.size.toLocaleString('vi-VN')} sinh viên vào bộ nhớ nhanh (0ms).`,
          'success'
        );
      }

      // Nếu người dùng đang có sẵn MSSV trong ô nhập mà chưa kịp khớp -> khớp luôn!
      const typed = els.mssvInput.value.trim();
      if (typed && !state.currentStudent) {
        const normKey = normalizeMssvKey(typed);
        if (state.studentIndex.has(normKey)) {
          const instantData = buildInstantResultFromRam(normKey, state.activeTypeKey);
          if (instantData) applyLookupResult(instantData, typed, false);
        }
      }
    } catch {
      if (state.indexReady) {
        setSyncIndexStatus(
          'fast',
          `⚡ ${state.studentIndex.size.toLocaleString('vi-VN')} SV (0ms)`
        );
      } else {
        setSyncIndexStatus('ok', 'Tra cứu trực tuyến (<1s)');
      }
    } finally {
      state.isIndexSyncing = false;
    }
  }

  async function lookupStudent(mssv, forceLiveFallback) {
    const seq = ++state.lookupSeq;
    const normKey = normalizeMssvKey(mssv);
    const cacheKey = `${state.activeTypeKey}::${normKey}`;

    // Hủy request cũ đang chạy nếu người dùng nhập tiếp
    if (state.lookupAbortController) {
      state.lookupAbortController.abort();
      state.lookupAbortController = null;
    }

    // ⚡ Tầng 0A: Tra cứu trực tiếp từ RAM Index toàn bộ 26.000+ SV (0ms - 1 phát ra luôn!)
    if (state.indexReady && state.studentIndex.has(normKey)) {
      const instantData = buildInstantResultFromRam(normKey, state.activeTypeKey);
      if (instantData) {
        applyLookupResult(instantData, mssv, false);
        return;
      }
    }

    // Nếu RAM Index đã tải đủ toàn bộ SV và người dùng chỉ đang gõ (chưa nhấn Enter/Tra cứu)
    // -> không gọi mạng thừa; nếu nhấn Enter/Tra cứu thì vẫn kiểm tra live phòng trường hợp SV mới thêm
    if (state.indexReady && !forceLiveFallback) {
      clearStudentFields();
      els.mssvInput.classList.add('is-error');
      setMssvFeedback(
        `Chưa tìm thấy mã "${mssv}" trong bộ nhớ nhanh. Nhấn Enter hoặc "Tra cứu" để kiểm tra trực tiếp trên Sheet.`,
        'error'
      );
      return;
    }

    // Tầng 0B: Kiểm tra cache trình duyệt trước (tức thì 0ms)
    if (state.lookupCache.has(cacheKey)) {
      applyLookupResult(state.lookupCache.get(cacheKey), mssv, true);
      return;
    }

    setLookupLoading(true);
    setMssvFeedback('Đang tra cứu siêu tốc thông tin sinh viên...', '');

    try {
      let data;
      if (isDemoMode()) {
        await delay(150);
        const key = mssv.toUpperCase();
        const st = DEMO_STUDENTS[key];
        if (!st) {
          data = {
            ok: true,
            found: false,
            message: `Chế độ xem trước: Không tìm thấy "${mssv}". Hãy thử nhập SV001 hoặc SV002.`,
          };
        } else {
          const demoList = getDemoRecords(state.activeTypeKey);
          const dup = demoList.find((r) => r.mssv.toUpperCase() === key);
          data = {
            ok: true,
            found: true,
            student: st,
            alreadySubmitted: Boolean(dup),
            existingRow: dup || null,
          };
        }
      } else {
        // Tầng 1: Truy vấn trực tiếp song song Google Visualization Query (< 1s)
        try {
          data = await lookupViaGvizFast(mssv, state.activeTypeKey);
        } catch (gvizErr) {
          // Tầng 2: Dự phòng tự động sang Google Apps Script nếu Sheet không công khai
          if (seq !== state.lookupSeq) return;
          const controller = new AbortController();
          state.lookupAbortController = controller;

          const url = new URL(getScriptUrl());
          url.searchParams.set('action', 'lookup');
          url.searchParams.set('mssv', mssv);
          url.searchParams.set('type', state.activeTypeKey);

          const res = await fetch(url.toString(), {
            method: 'GET',
            signal: controller.signal,
          });
          if (!res.ok) throw new Error('Máy chủ trả về mã lỗi ' + res.status);
          data = await res.json();
        }
      }

      // Bỏ qua kết quả cũ nếu người dùng đã gõ mã mới hơn
      if (seq !== state.lookupSeq) return;

      if (data.ok && data.found) {
        state.lookupCache.set(cacheKey, data);
      }

      applyLookupResult(data, mssv, false);
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      if (seq !== state.lookupSeq) return;
      clearStudentFields();
      setMssvFeedback('Lỗi kết nối khi tra cứu: ' + err.message, 'error');
    } finally {
      if (seq === state.lookupSeq) {
        state.lookupAbortController = null;
        setLookupLoading(false);
      }
    }
  }

  function applyLookupResult(data, mssv, fromClientCache) {
    if (!data.ok) {
      clearStudentFields();
      setMssvFeedback(data.error || 'Không thể tra cứu dữ liệu.', 'error');
      return;
    }

    if (!data.found) {
      clearStudentFields();
      els.mssvInput.classList.add('is-error');
      setMssvFeedback(data.message || 'Không tìm thấy sinh viên trong danh sách.', 'error');
      return;
    }

    // Điền thông tin sinh viên
    const st = data.student;
    state.currentStudent = st;
    els.mssvInput.classList.remove('is-error');
    els.mssvInput.classList.add('is-valid');

    els.hoTenInput.value = st.hoTen || '';
    els.nganhInput.value = st.nganh || '';

    const speedNote =
      data.fastEngine === 'ram'
        ? ' (⚡ 0ms)'
        : fromClientCache
          ? ' (từ bộ nhớ đệm)'
          : typeof data.elapsedMs === 'number'
            ? ` (${data.elapsedMs}ms)`
            : '';
    setMssvFeedback(`Đã khớp sinh viên: ${st.hoTen} (${st.mssv})${speedNote}.`, 'success');

    // Tự động điền SĐT nếu sinh viên đã có SĐT trong hệ thống
    const autoSdt = normalizePhone(st.sdt || '');
    if (autoSdt) {
      els.sdtInput.value = autoSdt;
      const valid = validatePhone(false);
      if (valid) {
        const sourceText =
          st.sdtSource === 'previous_submission'
            ? 'Đã tự động lấy SĐT từ lần nộp trước (có thể chỉnh sửa nếu thay đổi).'
            : 'Đã tự động lấy SĐT từ danh sách sinh viên (có thể chỉnh sửa nếu thay đổi).';
        setSdtFeedback(sourceText, 'success');
      }
    } else {
      els.sdtInput.value = '';
      els.sdtInput.classList.remove('is-valid', 'is-error');
      setSdtFeedback('Sinh viên chưa có SĐT trong hệ thống — vui lòng nhập SĐT liên hệ.', '');
    }

    // Hiện thẻ xác nhận thông tin chi tiết
    els.previewNgaySinh.textContent = st.ngaySinh || '—';
    els.previewGioiTinh.textContent = st.gioiTinh || '—';
    els.previewLopHoc.textContent = st.lopHoc || st.maLop || '—';
    els.previewKhoaHoc.textContent = st.khoaHoc || '—';
    els.previewKhoa.textContent = st.khoa || '—';
    els.previewTrangThai.textContent = st.trangThai || 'Đang theo học';
    els.studentPreviewCard.classList.remove('hidden');

    // Kiểm tra trùng MSSV
    if (data.alreadySubmitted && data.existingRow) {
      state.isAlreadySubmitted = true;
      els.duplicateWarningText.textContent = `MSSV ${st.mssv} đã có trong danh sách "${getActiveType().title}" (STT ${data.existingRow.stt}, ngày nhập ${data.existingRow.ngayNhap}).`;
      els.allowDuplicateCheckbox.checked = false;
      els.duplicateWarning.classList.remove('hidden');
    } else {
      hideDuplicateWarning();
    }

    updateSubmitState();
    // Chỉ focus vào ô SĐT nếu chưa có SĐT
    if (!els.sdtInput.value.trim()) {
      els.sdtInput.focus();
    }
  }

  function clearStudentFields() {
    state.currentStudent = null;
    els.mssvInput.classList.remove('is-valid', 'is-error');
    els.hoTenInput.value = '';
    els.nganhInput.value = '';
    els.studentPreviewCard.classList.add('hidden');
    hideDuplicateWarning();
    updateSubmitState();
  }

  function hideDuplicateWarning() {
    state.isAlreadySubmitted = false;
    els.allowDuplicateCheckbox.checked = false;
    els.duplicateWarning.classList.add('hidden');
  }

  /* =========================================================================
   * VALIDATE & GỬI DỮ LIỆU LÊN GOOGLE SHEETS
   * ======================================================================= */
  function normalizePhone(raw) {
    return String(raw || '').replace(/[\s.\-()]/g, '');
  }

  function validatePhone(showError) {
    const clean = normalizePhone(els.sdtInput.value);
    if (!clean) {
      els.sdtInput.classList.remove('is-valid', 'is-error');
      if (showError) {
        els.sdtInput.classList.add('is-error');
        setSdtFeedback('Vui lòng nhập số điện thoại liên hệ.', 'error');
      } else {
        setSdtFeedback('Nhập số điện thoại liên hệ của sinh viên (10–11 chữ số).', '');
      }
      return false;
    }

    const isValid = /^(0|\+84)\d{9,10}$/.test(clean);
    if (!isValid) {
      els.sdtInput.classList.remove('is-valid');
      if (showError || clean.length >= 10) {
        els.sdtInput.classList.add('is-error');
        setSdtFeedback('Số điện thoại chưa đúng định dạng (ví dụ: 0912345678).', 'error');
      }
      return false;
    }

    els.sdtInput.classList.remove('is-error');
    els.sdtInput.classList.add('is-valid');
    setSdtFeedback('Số điện thoại hợp lệ.', 'success');
    return true;
  }

  function updateSubmitState() {
    const hasStudent = Boolean(state.currentStudent && els.hoTenInput.value.trim());
    const phoneOk = /^(0|\+84)\d{9,10}$/.test(normalizePhone(els.sdtInput.value));
    const dupOk = !state.isAlreadySubmitted || els.allowDuplicateCheckbox.checked;
    els.submitBtn.disabled = state.isSubmitting || !(hasStudent && phoneOk && dupOk);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (state.isSubmitting) return;

    if (!state.currentStudent) {
      setMssvFeedback('Vui lòng tra cứu và chọn đúng MSSV trước khi lưu.', 'error');
      els.mssvInput.focus();
      return;
    }

    if (!validatePhone(true)) {
      els.sdtInput.focus();
      return;
    }

    if (state.isAlreadySubmitted && !els.allowDuplicateCheckbox.checked) {
      showToast('MSSV này đã tồn tại. Vui lòng tích xác nhận nếu vẫn muốn lưu thêm.', 'error');
      return;
    }

    const selectedTinhTrangEl = els.entryForm.querySelector('input[name="tinhTrang"]:checked');
    const tinhTrang = selectedTinhTrangEl ? selectedTinhTrangEl.value : 'Đầy đủ';

    const payload = {
      type: state.activeTypeKey,
      mssv: state.currentStudent.mssv,
      hoTen: els.hoTenInput.value.trim(),
      sdt: normalizePhone(els.sdtInput.value),
      nganh: els.nganhInput.value.trim(),
      tinhTrang,
      allowDuplicate: Boolean(els.allowDuplicateCheckbox.checked),
    };

    setSubmitLoading(true);
    try {
      let data;
      if (isDemoMode()) {
        await delay(350);
        const list = getDemoRecords(payload.type);
        const nextStt = list.length + 1;
        const record = {
          stt: nextStt,
          mssv: payload.mssv,
          hoTen: payload.hoTen,
          sdt: payload.sdt,
          nganh: payload.nganh,
          ngayNhap: formatNowVN(),
          tinhTrang: payload.tinhTrang,
        };
        list.unshift(record);
        saveDemoRecords(payload.type, list);
        data = {
          ok: true,
          message: `[Chế độ xem trước] Đã lưu "${payload.hoTen}" (${payload.tinhTrang}) vào ${getActiveType().title} (STT ${nextStt}).`,
          record,
        };
      } else {
        // Dùng text/plain để tránh lỗi CORS preflight với Google Apps Script Web App
        const res = await fetch(getScriptUrl(), {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error('Máy chủ trả về mã lỗi ' + res.status);
        data = await res.json();
      }

      if (!data.ok) {
        if (data.duplicate && data.existingRow) {
          state.isAlreadySubmitted = true;
          els.duplicateWarningText.textContent = data.error;
          els.duplicateWarning.classList.remove('hidden');
          updateSubmitState();
        }
        showToast(data.error || 'Không thể lưu dữ liệu.', 'error');
        return;
      }

      showToast(data.message || 'Đã lưu thông tin thành công!', 'success');
      // Cập nhật ngay vào bộ nhớ RAM để kiểm tra trùng & SĐT tức thì 0ms
      if (data.record) {
        upsertTargetIndexRecord(payload.type, {
          exists: true,
          stt: String(data.record.stt || ''),
          mssv: payload.mssv,
          hoTen: payload.hoTen,
          sdt: payload.sdt,
          nganh: payload.nganh,
          ngayNhap: data.record.ngayNhap || formatNowVN(),
        });
      }
      state.lookupCache.clear();
      resetForm();
      loadRecentRecords();
    } catch (err) {
      showToast('Lỗi khi gửi dữ liệu: ' + err.message, 'error');
    } finally {
      setSubmitLoading(false);
    }
  }

  function resetForm() {
    if (state.lookupTimer) clearTimeout(state.lookupTimer);
    els.entryForm.reset();
    clearStudentFields();
    els.sdtInput.classList.remove('is-valid', 'is-error');
    setMssvFeedback(
      'Hệ thống tự động tra cứu Họ tên và Ngành từ danh sách sinh viên ngay khi bạn nhập MSSV.',
      ''
    );
    setSdtFeedback('Nhập số điện thoại liên hệ của sinh viên (10–11 chữ số).', '');
    updateClock();
    els.mssvInput.focus();
  }

  /* =========================================================================
   * DANH SÁCH NHẬP GẦN ĐÂY
   * ======================================================================= */
  function renderTinhTrangBadge(val) {
    const text = String(val || '').trim();
    if (!text) return '<span class="status-tag status-tag--empty">—</span>';
    const norm = text.toLowerCase();
    if (norm.includes('thiếu') || norm.includes('thieu')) {
      return `<span class="status-tag status-tag--missing">${escapeHtml(text)}</span>`;
    }
    return `<span class="status-tag status-tag--full">${escapeHtml(text)}</span>`;
  }

  async function loadRecentRecords(notifyOnRefresh) {
    els.recentTableBody.innerHTML =
      '<tr><td colspan="7" class="empty-cell">Đang tải danh sách...</td></tr>';

    try {
      let data;
      if (isDemoMode()) {
        const list = getDemoRecords(state.activeTypeKey);
        data = { ok: true, total: list.length, records: list.slice(0, 10) };
      } else {
        // Ưu tiên tải nhanh qua gviz/tq (~0.5 - 0.7s), tự fallback sang Apps Script nếu Sheet riêng tư
        const activeType = getActiveType();
        const sheetId = activeType ? extractSheetId(activeType.sheetUrl) : '';
        try {
          if (!sheetId) throw new Error('NO_SHEET_ID');
          const table = await queryGvizJsonp(
            sheetId,
            'select A,B,C,D,E,F,G where B is not null',
            2800
          );
          const allRows = (table.rows || [])
            .map((r) => {
              const c = r.c || [];
              return {
                stt: gvizCellText(c, 0),
                mssv: gvizCellText(c, 1),
                hoTen: gvizCellText(c, 2),
                sdt: gvizCellText(c, 3),
                nganh: gvizCellText(c, 4),
                ngayNhap: gvizCellText(c, 5),
                tinhTrang: gvizCellText(c, 6),
              };
            })
            .filter((item) => item.mssv || item.hoTen);

          data = {
            ok: true,
            total: allRows.length,
            records: allRows.slice(Math.max(0, allRows.length - 10)).reverse(),
          };
        } catch {
          const url = new URL(getScriptUrl());
          url.searchParams.set('action', 'recent');
          url.searchParams.set('type', state.activeTypeKey);
          url.searchParams.set('limit', '10');

          const res = await fetch(url.toString(), { method: 'GET' });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          data = await res.json();
        }
      }

      if (!data.ok) {
        els.recentTableBody.innerHTML = `<tr><td colspan="7" class="empty-cell">${escapeHtml(
          data.error || 'Không tải được dữ liệu.'
        )}</td></tr>`;
        return;
      }

      els.historyTotalBadge.textContent = `${data.total || 0} bản ghi`;
      els.historyTotalBadge.classList.remove('hidden');

      if (!data.records || data.records.length === 0) {
        els.recentTableBody.innerHTML =
          '<tr><td colspan="7" class="empty-cell">Chưa có bản ghi nào trong danh sách này.</td></tr>';
        return;
      }

      els.recentTableBody.innerHTML = data.records
        .map(
          (row) => `
          <tr>
            <td><strong>${escapeHtml(row.stt)}</strong></td>
            <td><code>${escapeHtml(row.mssv)}</code></td>
            <td>${escapeHtml(row.hoTen)}</td>
            <td>${escapeHtml(row.sdt)}</td>
            <td>${escapeHtml(row.nganh)}</td>
            <td>${escapeHtml(row.ngayNhap)}</td>
            <td>${renderTinhTrangBadge(row.tinhTrang)}</td>
          </tr>
        `
        )
        .join('');

      if (notifyOnRefresh) {
        showToast('Đã cập nhật danh sách mới nhất.', 'success');
      }
    } catch (err) {
      els.recentTableBody.innerHTML = `<tr><td colspan="7" class="empty-cell">Không thể tải danh sách (${escapeHtml(
        err.message
      )}).</td></tr>`;
    }
  }

  /* =========================================================================
   * KIỂM TRA KẾT NỐI & MODAL CÀI ĐẶT
   * ======================================================================= */
  async function checkConnectionAndLoad() {
    const url = getScriptUrl();
    if (!url) {
      setConnectionStatus('demo', 'Chế độ xem trước');
      els.demoBanner.classList.remove('hidden');
      loadRecentRecords();
      return;
    }

    els.demoBanner.classList.add('hidden');
    setConnectionStatus('pending', 'Đang kết nối...');

    try {
      const checkUrl = new URL(url);
      checkUrl.searchParams.set('action', 'health');
      const res = await fetch(checkUrl.toString(), { method: 'GET' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();

      if (data.ok) {
        setConnectionStatus('ok', 'Đã kết nối Sheets');
      } else {
        setConnectionStatus('error', 'Lỗi quyền Sheet');
      }
    } catch (err) {
      setConnectionStatus('error', 'Mất kết nối');
    }

    loadRecentRecords();
  }

  function setConnectionStatus(mode, text) {
    els.connectionBadge.className = 'status-pill status-pill--' + mode;
    els.connectionText.textContent = text;
  }

  function openSettingsModal() {
    els.scriptUrlInput.value = getScriptUrl();
    els.healthResultBox.classList.add('hidden');
    els.settingsModal.classList.remove('hidden');
    els.scriptUrlInput.focus();
  }

  function closeSettingsModal() {
    els.settingsModal.classList.add('hidden');
  }

  async function testScriptUrl(url) {
    if (!url) {
      showHealthBox('Vui lòng dán URL Google Apps Script Web App trước khi kiểm tra.', false);
      return;
    }

    showHealthBox('Đang kiểm tra kết nối tới Google Sheets...', null);
    try {
      const u = new URL(url);
      u.searchParams.set('action', 'health');
      const res = await fetch(u.toString(), { method: 'GET' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();

      const lines = [];
      if (data.studentSheet && data.studentSheet.ok) {
        lines.push(`✓ Sheet Sinh viên: "${data.studentSheet.title}" (${data.studentSheet.rows} dòng)`);
      } else {
        lines.push(`✗ Sheet Sinh viên: ${(data.studentSheet && data.studentSheet.error) || 'Lỗi truy cập'}`);
      }

      if (data.formSheets) {
        Object.keys(data.formSheets).forEach((k) => {
          const item = data.formSheets[k];
          if (item.ok) {
            lines.push(`✓ ${item.name}: "${item.title}" (${item.rows} dòng)`);
          } else {
            lines.push(`✗ ${item.name}: ${item.error || 'Lỗi truy cập'}`);
          }
        });
      }

      showHealthBox(lines.join('\n'), Boolean(data.ok));
    } catch (err) {
      showHealthBox('Không thể kết nối tới URL này: ' + err.message, false);
    }
  }

  function saveScriptUrl() {
    const val = els.scriptUrlInput.value.trim();
    if (val && !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/.test(val)) {
      showHealthBox(
        'URL cần có dạng https://script.google.com/macros/s/.../exec (URL Web App sau khi Deploy).',
        false
      );
      return;
    }

    if (val) {
      localStorage.setItem(STORAGE_URL_KEY, val);
      showToast('Đã lưu URL kết nối tạm thời trên trình duyệt này.', 'success');
    } else {
      localStorage.removeItem(STORAGE_URL_KEY);
      showToast('Đã chuyển về chế độ xem trước.', 'success');
    }

    closeSettingsModal();
    checkConnectionAndLoad();
  }

  function clearSavedScriptUrl() {
    localStorage.removeItem(STORAGE_URL_KEY);
    els.scriptUrlInput.value = cfg.APPS_SCRIPT_URL || '';
    showToast('Đã xóa URL tạm khỏi trình duyệt.', 'success');
    closeSettingsModal();
    checkConnectionAndLoad();
  }

  function showHealthBox(text, isOk) {
    els.healthResultBox.textContent = text;
    els.healthResultBox.className = 'health-box';
    if (isOk === true) els.healthResultBox.classList.add('health-box--ok');
    if (isOk === false) els.healthResultBox.classList.add('health-box--error');
    els.healthResultBox.classList.remove('hidden');
  }

  /* =========================================================================
   * TIỆN ÍCH
   * ======================================================================= */
  function setLookupLoading(loading) {
    els.lookupBtn.disabled = loading;
    els.lookupSpinner.classList.toggle('hidden', !loading);
    els.lookupBtnText.textContent = loading ? 'Đang tìm...' : 'Tra cứu';
  }

  function setSubmitLoading(loading) {
    state.isSubmitting = loading;
    els.submitSpinner.classList.toggle('hidden', !loading);
    els.submitBtnText.textContent = loading
      ? 'Đang lưu vào Google Sheet...'
      : 'Lưu thông tin vào Google Sheet';
    updateSubmitState();
  }

  function setMssvFeedback(text, kind) {
    els.mssvFeedback.textContent = text;
    els.mssvFeedback.className = 'field-hint' + (kind ? ' field-hint--' + kind : '');
  }

  function setSdtFeedback(text, kind) {
    els.sdtFeedback.textContent = text;
    els.sdtFeedback.className = 'field-hint' + (kind ? ' field-hint--' + kind : '');
  }

  function updateClock() {
    els.ngayNhapDisplay.value = formatNowVN();
  }

  function formatNowVN() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()} ${pad(
      now.getHours()
    )}:${pad(now.getMinutes())}`;
  }

  function showToast(message, type) {
    const toast = document.createElement('div');
    toast.className = 'toast' + (type ? ' toast--' + type : '');
    toast.textContent = message;
    els.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 4000);
  }

  function getDemoRecords(typeKey) {
    try {
      const all = JSON.parse(localStorage.getItem(STORAGE_DEMO_RECORDS_KEY) || '{}');
      return Array.isArray(all[typeKey]) ? all[typeKey] : [];
    } catch {
      return [];
    }
  }

  function saveDemoRecords(typeKey, list) {
    try {
      const all = JSON.parse(localStorage.getItem(STORAGE_DEMO_RECORDS_KEY) || '{}');
      all[typeKey] = list.slice(0, 30);
      localStorage.setItem(STORAGE_DEMO_RECORDS_KEY, JSON.stringify(all));
    } catch {
      // ignore storage errors
    }
  }

  function escapeHtml(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  init();
})();
