(function () {
  'use strict';

  const STORAGE_URL_KEY = 'hethongnhap_apps_script_url';
  const STORAGE_DEMO_RECORDS_KEY = 'hethongnhap_demo_records_v1';

  // Dữ liệu mẫu chỉ dùng khi chưa cấu hình APPS_SCRIPT_URL (chế độ xem trước)
  const DEMO_STUDENTS = {
    SV001: {
      mssv: 'SV001',
      hoTen: 'Nguyễn Minh Anh',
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
    isSubmitting: false,
  };

  // DOM refs
  const els = {
    siteTitle: document.getElementById('siteTitle'),
    siteSubtitle: document.getElementById('siteSubtitle'),
    studentDbLink: document.getElementById('studentDbLink'),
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
    if (cfg.STUDENT_SHEET_URL) {
      els.studentDbLink.href = cfg.STUDENT_SHEET_URL;
    }

    renderFormTypeCards();
    updateActiveTypeUI();
    updateClock();
    setInterval(updateClock, 15000);

    bindEvents();
    checkConnectionAndLoad();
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
    // Tự động tra cứu sau khi người dùng dừng gõ 550ms
    els.mssvInput.addEventListener('input', () => {
      const val = els.mssvInput.value.trim();
      clearStudentFields();

      if (state.lookupTimer) clearTimeout(state.lookupTimer);
      if (!val) {
        setMssvFeedback(
          'Hệ thống tự động tra cứu Họ tên và Ngành từ danh sách sinh viên ngay khi bạn nhập MSSV.',
          ''
        );
        return;
      }

      if (val.length >= 4) {
        state.lookupTimer = setTimeout(() => {
          lookupStudent(val);
        }, 550);
      }
    });

    // Nhấn Enter trong ô MSSV -> tra cứu ngay
    els.mssvInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (state.lookupTimer) clearTimeout(state.lookupTimer);
        const val = els.mssvInput.value.trim();
        if (val) lookupStudent(val);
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
      lookupStudent(val);
    });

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
   * TRA CỨU SINH VIÊN THEO MSSV
   * ======================================================================= */
  async function lookupStudent(mssv) {
    const seq = ++state.lookupSeq;
    setLookupLoading(true);
    setMssvFeedback('Đang tra cứu thông tin sinh viên...', '');

    try {
      let data;
      if (isDemoMode()) {
        await delay(250);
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
        const url = new URL(getScriptUrl());
        url.searchParams.set('action', 'lookup');
        url.searchParams.set('mssv', mssv);
        url.searchParams.set('type', state.activeTypeKey);

        const res = await fetch(url.toString(), { method: 'GET' });
        if (!res.ok) throw new Error('Máy chủ trả về mã lỗi ' + res.status);
        data = await res.json();
      }

      // Bỏ qua kết quả cũ nếu người dùng đã gõ mã mới hơn
      if (seq !== state.lookupSeq) return;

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
      setMssvFeedback(`Đã khớp sinh viên: ${st.hoTen} (${st.mssv}).`, 'success');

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
      // Chuyển focus sang ô SĐT nếu chưa nhập
      if (!els.sdtInput.value.trim()) {
        els.sdtInput.focus();
      }
    } catch (err) {
      if (seq !== state.lookupSeq) return;
      clearStudentFields();
      setMssvFeedback('Lỗi kết nối khi tra cứu: ' + err.message, 'error');
    } finally {
      if (seq === state.lookupSeq) {
        setLookupLoading(false);
      }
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

    const payload = {
      type: state.activeTypeKey,
      mssv: state.currentStudent.mssv,
      hoTen: els.hoTenInput.value.trim(),
      sdt: normalizePhone(els.sdtInput.value),
      nganh: els.nganhInput.value.trim(),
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
        };
        list.unshift(record);
        saveDemoRecords(payload.type, list);
        data = {
          ok: true,
          message: `[Chế độ xem trước] Đã lưu "${payload.hoTen}" vào ${getActiveType().title} (STT ${nextStt}).`,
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
  async function loadRecentRecords(notifyOnRefresh) {
    els.recentTableBody.innerHTML =
      '<tr><td colspan="6" class="empty-cell">Đang tải danh sách...</td></tr>';

    try {
      let data;
      if (isDemoMode()) {
        const list = getDemoRecords(state.activeTypeKey);
        data = { ok: true, total: list.length, records: list.slice(0, 10) };
      } else {
        const url = new URL(getScriptUrl());
        url.searchParams.set('action', 'recent');
        url.searchParams.set('type', state.activeTypeKey);
        url.searchParams.set('limit', '10');

        const res = await fetch(url.toString(), { method: 'GET' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        data = await res.json();
      }

      if (!data.ok) {
        els.recentTableBody.innerHTML = `<tr><td colspan="6" class="empty-cell">${escapeHtml(
          data.error || 'Không tải được dữ liệu.'
        )}</td></tr>`;
        return;
      }

      els.historyTotalBadge.textContent = `${data.total || 0} bản ghi`;
      els.historyTotalBadge.classList.remove('hidden');

      if (!data.records || data.records.length === 0) {
        els.recentTableBody.innerHTML =
          '<tr><td colspan="6" class="empty-cell">Chưa có bản ghi nào trong danh sách này.</td></tr>';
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
          </tr>
        `
        )
        .join('');

      if (notifyOnRefresh) {
        showToast('Đã cập nhật danh sách mới nhất.', 'success');
      }
    } catch (err) {
      els.recentTableBody.innerHTML = `<tr><td colspan="6" class="empty-cell">Không thể tải danh sách (${escapeHtml(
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
