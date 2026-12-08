(function () {
  'use strict';

  const cfg = window.APP_CONFIG || { FORM_TYPES: [] };

  const state = {
    activeTypeKey: cfg.FORM_TYPES[0] ? cfg.FORM_TYPES[0].key : '',
    currentStudent: null,
    isAlreadySubmitted: false,
    existingRow: null,
    lookupTimer: null,
    lookupSeq: 0,
    studentIndex: new Map(), // Chỉ mục RAM toàn bộ SV từ DB/DS DuLieuSinhVien.xls -> 0ms
    targetIndex: new Map(), // Chỉ mục RAM các file Excel đích -> kiểm tra trùng & SĐT 0ms
    recordsByType: new Map(), // Danh sách bản ghi thực từ file .xlsx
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
    studentDbLabel: document.getElementById('studentDbLabel'),
    syncIndexBtn: document.getElementById('syncIndexBtn'),
    syncIndexText: document.getElementById('syncIndexText'),

    formTypeGrid: document.getElementById('formTypeGrid'),
    activeTypeLabel: document.getElementById('activeTypeLabel'),
    activeFileLabel: document.getElementById('activeFileLabel'),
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
    dupModeUpdate: document.getElementById('dupModeUpdate'),
    dupModeAppend: document.getElementById('dupModeAppend'),

    hoTenInput: document.getElementById('hoTenInput'),
    lopInput: document.getElementById('lopInput'),
    nganhInput: document.getElementById('nganhInput'),
    sdtInput: document.getElementById('sdtInput'),
    sdtFeedback: document.getElementById('sdtFeedback'),
    ngayNhapDisplay: document.getElementById('ngayNhapDisplay'),

    resetFormBtn: document.getElementById('resetFormBtn'),
    submitBtn: document.getElementById('submitBtn'),
    submitBtnText: document.getElementById('submitBtnText'),

    downloadXlsxBtn: document.getElementById('downloadXlsxBtn'),
    refreshHistoryBtn: document.getElementById('refreshHistoryBtn'),
    recentTableBody: document.getElementById('recentTableBody'),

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
    if (cfg.STUDENT_DB_LABEL && els.studentDbLabel) {
      els.studentDbLabel.textContent = 'Kho SV: ' + cfg.STUDENT_DB_LABEL;
    }

    renderFormTypeCards();
    updateActiveTypeUI();
    updateClock();
    setInterval(updateClock, 15000);

    bindEvents();
    bootstrapLocalExcelData(false);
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
        <p class="type-card__desc">${escapeHtml(item.description || item.fileLabel || '')}</p>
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

    const currentMssv = els.mssvInput.value.trim();
    if (currentMssv && state.currentStudent) {
      lookupStudent(currentMssv, false);
    } else {
      hideDuplicateWarning();
    }

    renderTableForActiveType();
  }

  function updateActiveTypeUI() {
    const active = getActiveType();
    if (!active) return;
    els.activeTypeLabel.textContent = active.title;
    els.historyTypeLabel.textContent = active.title;
    if (els.activeFileLabel) {
      els.activeFileLabel.textContent = active.fileLabel || '';
    }
  }

  /* =========================================================================
   * SỰ KIỆN
   * ======================================================================= */
  function bindEvents() {
    els.mssvInput.addEventListener('input', () => {
      const val = els.mssvInput.value.trim();

      if (state.lookupTimer) clearTimeout(state.lookupTimer);
      if (!val) {
        clearStudentFields();
        setMssvFeedback(
          'Hệ thống tự động tra cứu Họ tên, Lớp, Ngành và SĐT (nếu có) ngay khi bạn nhập MSSV.',
          ''
        );
        return;
      }

      // ⚡ 1 PHÁT RA LUÔN (0ms) từ RAM Index
      const normKey = normalizeMssvKey(val);
      if (state.indexReady && state.studentIndex.has(normKey)) {
        const instantData = buildInstantResultFromRam(normKey, state.activeTypeKey);
        if (instantData) {
          applyLookupResult(instantData);
          return;
        }
      }

      clearStudentFields();
      if (val.length >= 4) {
        state.lookupTimer = setTimeout(() => {
          lookupStudent(val, false);
        }, 200);
      }
    });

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
          bootstrapLocalExcelData(true);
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

    els.dupModeUpdate.addEventListener('change', updateSubmitState);
    els.dupModeAppend.addEventListener('change', updateSubmitState);
    els.resetFormBtn.addEventListener('click', resetForm);
    els.entryForm.addEventListener('submit', handleSubmit);

    if (els.downloadXlsxBtn) {
      els.downloadXlsxBtn.addEventListener('click', () => {
        window.location.href = `/api/download?type=${encodeURIComponent(state.activeTypeKey)}`;
      });
    }

    els.refreshHistoryBtn.addEventListener('click', async () => {
      await loadAllTargetFiles();
      renderTableForActiveType();
      showToast('Đã tải lại dữ liệu mới nhất từ file Excel trong DB/.', 'success');
    });
  }

  /* =========================================================================
   * NẠP KHO SINH VIÊN & CÁC FILE EXCEL ĐÍCH TỪ SERVER CỤC BỘ
   * ======================================================================= */
  function normalizeMssvKey(val) {
    return String(val || '').trim().toUpperCase().replace(/\s+/g, '');
  }

  function setSyncIndexStatus(mode, text) {
    if (!els.syncIndexBtn || !els.syncIndexText) return;
    els.syncIndexBtn.className = 'status-pill status-pill--btn status-pill--' + mode;
    els.syncIndexText.textContent = text;
  }

  async function bootstrapLocalExcelData(forceReload) {
    if (state.isIndexSyncing) return;
    state.isIndexSyncing = true;
    setSyncIndexStatus('pending', 'Đang nạp kho Excel DB...');

    try {
      const [indexRes] = await Promise.all([
        fetch(`/api/students-index?force=${forceReload ? '1' : '0'}`),
        loadAllTargetFiles(),
      ]);

      if (!indexRes.ok) throw new Error('Không kết nối được server cục bộ (HTTP ' + indexRes.status + ')');
      const data = await indexRes.json();
      if (!data.ok) throw new Error(data.error || 'Lỗi đọc file DS DuLieuSinhVien.xls');

      const map = new Map();
      const recs = data.records || [];
      for (let i = 0; i < recs.length; i++) {
        const r = recs[i];
        if (!r || !r.m) continue;
        map.set(normalizeMssvKey(r.m), r);
      }

      state.studentIndex = map;
      state.indexReady = map.size > 0;
      setSyncIndexStatus('fast', `⚡ ${map.size.toLocaleString('vi-VN')} SV (0ms)`);
      renderTableForActiveType();

      if (forceReload) {
        showToast(
          `Đã nạp lại ${map.size.toLocaleString('vi-VN')} sinh viên từ DB\\DS DuLieuSinhVien.xls.`,
          'success'
        );
      }

      const typed = els.mssvInput.value.trim();
      if (typed && !state.currentStudent) {
        const normKey = normalizeMssvKey(typed);
        if (state.studentIndex.has(normKey)) {
          const instantData = buildInstantResultFromRam(normKey, state.activeTypeKey);
          if (instantData) applyLookupResult(instantData);
        }
      }
    } catch (err) {
      setSyncIndexStatus('error', 'Chưa chạy ChayHeThong.bat');
      showToast(
        'Vui lòng chạy file ChayHeThong.bat để mở hệ thống kết nối trực tiếp với thư mục DB/.',
        'error'
      );
      els.recentTableBody.innerHTML =
        '<tr><td colspan="8" class="empty-cell">Chưa kết nối được máy chủ cục bộ. Hãy chạy file <strong>ChayHeThong.bat</strong> và mở http://127.0.0.1:5000.</td></tr>';
    } finally {
      state.isIndexSyncing = false;
    }
  }

  async function loadAllTargetFiles() {
    const formTypes = Array.isArray(cfg.FORM_TYPES) ? cfg.FORM_TYPES : [];
    await Promise.all(
      formTypes.map(async (ft) => {
        try {
          const res = await fetch(`/api/records?type=${encodeURIComponent(ft.key)}`);
          if (!res.ok) return;
          const data = await res.json();
          if (!data.ok) return;
          const list = Array.isArray(data.records) ? data.records : [];
          state.recordsByType.set(ft.key, list);

          const map = new Map();
          for (let i = 0; i < list.length; i++) {
            const r = list[i];
            if (!r.mssv) continue;
            map.set(normalizeMssvKey(r.mssv), Object.assign({ exists: true }, r));
          }
          state.targetIndex.set(ft.key, map);
        } catch {
          // ignore
        }
      })
    );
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

  function findPhoneInTargetIndex(normMssv, activeTypeKey) {
    const activeMap = state.targetIndex.get(activeTypeKey);
    if (activeMap) {
      const r = activeMap.get(normMssv);
      if (r && r.sdt) return r.sdt;
    }
    for (const [, map] of state.targetIndex.entries()) {
      const r = map.get(normMssv);
      if (r && r.sdt) return r.sdt;
    }
    return '';
  }

  function buildInstantResultFromRam(normMssv, activeTypeKey) {
    const compact = state.studentIndex.get(normMssv);
    if (!compact) return null;

    const student = expandCompactStudent(compact);
    const activeMap = state.targetIndex.get(activeTypeKey);
    const existingRow = activeMap ? activeMap.get(normMssv) || null : null;

    if (!student.sdt) {
      const prevPhone = findPhoneInTargetIndex(normMssv, activeTypeKey);
      if (prevPhone) {
        student.sdt = prevPhone;
        student.sdtSource = 'previous_submission';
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

  /* =========================================================================
   * TRA CỨU SINH VIÊN THEO MSSV
   * ======================================================================= */
  async function lookupStudent(mssv, forceServerCheck) {
    const seq = ++state.lookupSeq;
    const normKey = normalizeMssvKey(mssv);

    if (state.indexReady && state.studentIndex.has(normKey)) {
      const instantData = buildInstantResultFromRam(normKey, state.activeTypeKey);
      if (instantData) {
        applyLookupResult(instantData);
        return;
      }
    }

    if (state.indexReady && !forceServerCheck) {
      clearStudentFields();
      els.mssvInput.classList.add('is-error');
      setMssvFeedback(`Không tìm thấy sinh viên có mã "${mssv}" trong DB\\DS DuLieuSinhVien.xls.`, 'error');
      return;
    }

    setLookupLoading(true);
    setMssvFeedback('Đang tra cứu trong kho Excel...', '');

    try {
      const url = `/api/lookup?mssv=${encodeURIComponent(mssv)}&type=${encodeURIComponent(state.activeTypeKey)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (seq !== state.lookupSeq) return;
      applyLookupResult(data);
    } catch (err) {
      if (seq !== state.lookupSeq) return;
      clearStudentFields();
      setMssvFeedback('Không kết nối được máy chủ cục bộ: ' + err.message, 'error');
    } finally {
      if (seq === state.lookupSeq) {
        setLookupLoading(false);
      }
    }
  }

  function applyLookupResult(data) {
    if (!data.ok) {
      clearStudentFields();
      setMssvFeedback(data.error || 'Không thể tra cứu dữ liệu.', 'error');
      return;
    }

    if (!data.found) {
      clearStudentFields();
      els.mssvInput.classList.add('is-error');
      setMssvFeedback(data.message || 'Không tìm thấy sinh viên trong kho dữ liệu.', 'error');
      return;
    }

    const st = data.student;
    state.currentStudent = st;
    els.mssvInput.classList.remove('is-error');
    els.mssvInput.classList.add('is-valid');

    els.hoTenInput.value = st.hoTen || '';
    if (els.lopInput) els.lopInput.value = st.lopHoc || st.maLop || '';
    els.nganhInput.value = st.nganh || '';

    const speedNote =
      data.fastEngine === 'ram'
        ? ' (⚡ 0ms)'
        : typeof data.elapsedMs === 'number'
        ? ` (${data.elapsedMs}ms)`
        : '';
    setMssvFeedback(`Đã khớp sinh viên: ${st.hoTen} (${st.mssv})${speedNote}.`, 'success');

    const autoSdt = normalizePhone(st.sdt || '');
    if (autoSdt) {
      els.sdtInput.value = autoSdt;
      const valid = validatePhone(false);
      if (valid) {
        const sourceText =
          st.sdtSource === 'previous_submission'
            ? 'Đã tự động lấy SĐT từ lần nộp trước (có thể chỉnh sửa nếu thay đổi).'
            : 'Đã tự động lấy SĐT từ kho DS DuLieuSinhVien.xls (có thể chỉnh sửa nếu thay đổi).';
        setSdtFeedback(sourceText, 'success');
      }
    } else {
      els.sdtInput.value = '';
      els.sdtInput.classList.remove('is-valid', 'is-error');
      setSdtFeedback('Sinh viên chưa có SĐT trong kho — vui lòng nhập SĐT liên hệ.', '');
    }

    els.previewNgaySinh.textContent = st.ngaySinh || '—';
    els.previewGioiTinh.textContent = st.gioiTinh || '—';
    els.previewLopHoc.textContent = st.lopHoc || st.maLop || '—';
    els.previewKhoaHoc.textContent = st.khoaHoc || '—';
    els.previewKhoa.textContent = st.khoa || '—';
    els.previewTrangThai.textContent = st.trangThai || 'Đang theo học';
    els.studentPreviewCard.classList.remove('hidden');

    if (data.alreadySubmitted && data.existingRow) {
      state.isAlreadySubmitted = true;
      state.existingRow = data.existingRow;
      const oldStatus = data.existingRow.tinhTrang
        ? `, tình trạng: ${data.existingRow.tinhTrang}`
        : '';
      els.duplicateWarningText.textContent = `MSSV ${st.mssv} đã có trong "${getActiveType().title}" (STT ${data.existingRow.stt}, ngày nhập ${data.existingRow.ngayNhap}${oldStatus}).`;
      els.dupModeUpdate.checked = true;
      els.dupModeAppend.checked = false;
      els.duplicateWarning.classList.remove('hidden');

      if (data.existingRow.tinhTrang) {
        const lower = String(data.existingRow.tinhTrang).toLowerCase();
        const targetVal = lower.includes('thiếu') || lower.includes('thieu') ? 'Thiếu' : 'Đầy đủ';
        const radio = els.entryForm.querySelector(`input[name="tinhTrang"][value="${targetVal}"]`);
        if (radio) radio.checked = true;
      }
    } else {
      hideDuplicateWarning();
    }

    updateSubmitState();
    if (!els.sdtInput.value.trim()) {
      els.sdtInput.focus();
    }
  }

  function clearStudentFields() {
    state.currentStudent = null;
    els.mssvInput.classList.remove('is-valid', 'is-error');
    els.hoTenInput.value = '';
    if (els.lopInput) els.lopInput.value = '';
    els.nganhInput.value = '';
    els.studentPreviewCard.classList.add('hidden');
    hideDuplicateWarning();
    updateSubmitState();
  }

  function hideDuplicateWarning() {
    state.isAlreadySubmitted = false;
    state.existingRow = null;
    if (els.dupModeUpdate) els.dupModeUpdate.checked = true;
    if (els.dupModeAppend) els.dupModeAppend.checked = false;
    els.duplicateWarning.classList.add('hidden');
  }

  /* =========================================================================
   * VALIDATE & GHI / CẬP NHẬT TRỰC TIẾP VÀO FILE EXCEL (.xlsx)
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

  function isUpdateModeActive() {
    return Boolean(state.isAlreadySubmitted && state.existingRow && els.dupModeUpdate.checked);
  }

  function updateSubmitState() {
    const hasStudent = Boolean(state.currentStudent && els.hoTenInput.value.trim());
    const isUpdate = isUpdateModeActive();
    const phoneOk = isUpdate || /^(0|\+84)\d{9,10}$/.test(normalizePhone(els.sdtInput.value));
    els.submitBtn.disabled = state.isSubmitting || !(hasStudent && phoneOk);

    if (!state.isSubmitting) {
      if (isUpdate) {
        els.submitBtn.classList.remove('btn-primary');
        els.submitBtn.classList.add('btn-update');
        els.submitBtnText.textContent = `Cập nhật tình trạng hồ sơ (STT ${state.existingRow.stt})`;
      } else {
        els.submitBtn.classList.remove('btn-update');
        els.submitBtn.classList.add('btn-primary');
        els.submitBtnText.textContent = state.isAlreadySubmitted
          ? 'Lưu thêm dòng mới vào file Excel'
          : 'Lưu thông tin vào file Excel';
      }
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (state.isSubmitting) return;

    if (!state.currentStudent) {
      setMssvFeedback('Vui lòng tra cứu và chọn đúng MSSV trước khi lưu.', 'error');
      els.mssvInput.focus();
      return;
    }

    const isUpdate = isUpdateModeActive();
    if (!isUpdate && !validatePhone(true)) {
      els.sdtInput.focus();
      return;
    }

    const selectedTinhTrangEl = els.entryForm.querySelector('input[name="tinhTrang"]:checked');
    const tinhTrang = selectedTinhTrangEl ? selectedTinhTrangEl.value : 'Đầy đủ';
    const submitMode = isUpdate ? 'update' : state.isAlreadySubmitted ? 'append_duplicate' : 'append';

    const payload = {
      type: state.activeTypeKey,
      mssv: state.currentStudent.mssv,
      hoTen: els.hoTenInput.value.trim(),
      sdt: normalizePhone(els.sdtInput.value) || (state.existingRow && state.existingRow.sdt) || '',
      lop: (els.lopInput && els.lopInput.value.trim()) || '',
      nganh: els.nganhInput.value.trim(),
      tinhTrang,
      mode: submitMode,
    };

    state.isSubmitting = true;
    els.submitBtn.disabled = true;
    els.submitBtnText.textContent = isUpdate
      ? 'Đang cập nhật file Excel...'
      : 'Đang ghi vào file Excel...';

    try {
      const res = await fetch('/api/records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!data.ok) {
        showToast(data.error || 'Không thể ghi dữ liệu vào file Excel.', 'error');
        return;
      }

      showToast(data.message || 'Đã lưu thành công vào file Excel!', 'success');
      await loadAllTargetFiles();
      renderTableForActiveType();
      resetForm();
    } catch (err) {
      showToast('Lỗi khi ghi file Excel: ' + err.message, 'error');
    } finally {
      state.isSubmitting = false;
      updateSubmitState();
    }
  }

  function resetForm() {
    if (state.lookupTimer) clearTimeout(state.lookupTimer);
    els.entryForm.reset();
    clearStudentFields();
    els.sdtInput.classList.remove('is-valid', 'is-error');
    setMssvFeedback(
      'Hệ thống tự động tra cứu Họ tên, Lớp, Ngành và SĐT (nếu có) ngay khi bạn nhập MSSV.',
      ''
    );
    setSdtFeedback('Nhập số điện thoại liên hệ của sinh viên (10–11 chữ số).', '');
    updateClock();
    els.mssvInput.focus();
  }

  /* =========================================================================
   * HIỂN THỊ BẢNG DỮ LIỆU TỪ FILE EXCEL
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

  function renderTableForActiveType() {
    const records = state.recordsByType.get(state.activeTypeKey) || [];
    els.historyTotalBadge.textContent = `${records.length} bản ghi`;
    els.historyTotalBadge.classList.remove('hidden');

    if (!records.length) {
      els.recentTableBody.innerHTML =
        '<tr><td colspan="8" class="empty-cell">Chưa có bản ghi nào trong file Excel này.</td></tr>';
      return;
    }

    const displayList = records.slice().reverse();
    els.recentTableBody.innerHTML = displayList
      .map(
        (row) => `
        <tr>
          <td><strong>${escapeHtml(row.stt)}</strong></td>
          <td><code>${escapeHtml(row.mssv)}</code></td>
          <td>${escapeHtml(row.hoTen)}</td>
          <td>${escapeHtml(row.sdt)}</td>
          <td>${escapeHtml(row.lop || '—')}</td>
          <td>${escapeHtml(row.nganh)}</td>
          <td>${escapeHtml(row.ngayNhap)}</td>
          <td>${renderTinhTrangBadge(row.tinhTrang)}</td>
        </tr>
      `
      )
      .join('');
  }

  /* =========================================================================
   * TIỆN ÍCH
   * ======================================================================= */
  function setLookupLoading(loading) {
    els.lookupBtn.disabled = loading;
    els.lookupSpinner.classList.toggle('hidden', !loading);
    els.lookupBtnText.textContent = loading ? 'Đang tìm...' : 'Tra cứu';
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
    }, 4200);
  }

  function escapeHtml(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  init();
})();
