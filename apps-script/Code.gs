/**
 * ============================================================================
 * HỆ THỐNG NHẬP THÔNG TIN SINH VIÊN - GOOGLE APPS SCRIPT BACKEND (TỐI ƯU TỐC ĐỘ)
 * ============================================================================
 * Tính năng nổi bật:
 * 1. Tra cứu siêu nhanh trên >26.000 dòng bằng CacheService + TextFinder
 *    (chỉ đọc đúng 1 dòng khớp MSSV thay vì tải toàn bộ bảng).
 * 2. Tự động lấy SĐT nếu Sheet sinh viên có cột SĐT (hoặc đã từng nhập trước đó).
 * 3. Đánh STT tuần tự chuẩn 1, 2, 3, 4... và ghi đúng vào dòng kế tiếp của dữ liệu
 *    thật (không bị nhảy dòng trống), kết hợp LockService chống xung đột đồng thời.
 *
 * Lưu ý sau khi cập nhật file này trên Google Apps Script:
 * -> Nhấn "Triển khai (Deploy)" -> "Quản lý các tùy chọn triển khai (Manage deployments)"
 * -> Nhấn biểu tượng bút chì (Chỉnh sửa) -> Chọn "Phiên bản mới (New version)" -> "Triển khai (Deploy)"
 * (URL Web App sẽ được giữ nguyên, không cần đổi trong js/config.js).
 */

const CONFIG = {
  TIMEZONE: 'Asia/Ho_Chi_Minh',
  DATE_FORMAT: 'dd/MM/yyyy HH:mm:ss',
  CACHE_TTL_SECONDS: 600, // Cache kết quả tra cứu 10 phút

  // Sheet nguồn chứa danh sách toàn bộ sinh viên (chỉ đọc)
  STUDENT_SHEET: {
    id: '1u9G7ld0Muiirn18rJlTqNwRuelv3USagCqm0Aw1ZyvY',
    sheetName: '', // Để trống để lấy tab đầu tiên
  },

  // Các Sheet đích nhận dữ liệu theo từng loại biểu mẫu
  // Cột: STT | MSSV | Họ và Tên | SĐT | Ngành | Ngày nhập
  FORM_SHEETS: {
    mien_chuan_dau_ra: {
      name: 'Xét Miễn chuẩn đầu ra',
      id: '1VgrLaRaOd5Kn4FtQ97KnlAKmaIBqx3woS6rLX64MfRc',
      sheetName: '',
    },
    don_de_nghi_hoc: {
      name: 'Đơn đề nghị học',
      id: '1ZHx5Ldj9W1pXWTxFBR1X0pwfNHMzId5i98M4s6VliFc',
      sheetName: '',
    },
    // --- MẪU THÊM LOẠI DỮ LIỆU THỨ 3 (bỏ comment và điền ID Sheet) ---
    // loai_3: {
    //   name: 'Tên loại dữ liệu thứ 3',
    //   id: 'DIEN_ID_GOOGLE_SHEET_LOAI_3_VAO_DAY',
    //   sheetName: '',
    // },
  },
};

/**
 * Xử lý GET request:
 * - ?action=health
 * - ?action=lookup&mssv=XXXX&type=KEY
 * - ?action=recent&type=KEY&limit=10
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = (params.action || 'health').trim().toLowerCase();

    if (action === 'health') {
      return jsonResponse(handleHealthCheck());
    }

    if (action === 'lookup') {
      const mssv = (params.mssv || '').trim();
      const type = (params.type || '').trim();
      return jsonResponse(handleLookup(mssv, type));
    }

    if (action === 'recent') {
      const type = (params.type || '').trim();
      const limit = Math.min(Math.max(parseInt(params.limit || '10', 10) || 10, 1), 50);
      return jsonResponse(handleRecent(type, limit));
    }

    return jsonResponse({ ok: false, error: 'Action không hợp lệ: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  }
}

/**
 * Xử lý POST request:
 * Ghi mới một dòng vào Sheet đích theo đúng thứ tự STT 1, 2, 3, 4...
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);

    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const payload = JSON.parse(rawBody);

    const type = String(payload.type || '').trim();
    const mssv = String(payload.mssv || '').trim();
    const hoTen = String(payload.hoTen || '').trim();
    const sdt = normalizePhoneNumber(payload.sdt);
    const nganh = String(payload.nganh || '').trim();
    const tinhTrang = String(payload.tinhTrang || 'Đầy đủ').trim() || 'Đầy đủ';
    const allowDuplicate = Boolean(payload.allowDuplicate);

    if (!type || !CONFIG.FORM_SHEETS[type]) {
      return jsonResponse({ ok: false, error: 'Loại dữ liệu không hợp lệ.' });
    }
    if (!mssv) {
      return jsonResponse({ ok: false, error: 'Vui lòng nhập Mã số sinh viên (MSSV).' });
    }
    if (!hoTen) {
      return jsonResponse({ ok: false, error: 'Thiếu thông tin Họ và Tên.' });
    }
    if (!sdt) {
      return jsonResponse({ ok: false, error: 'Vui lòng nhập Số điện thoại (SĐT).' });
    }

    const sheetConfig = CONFIG.FORM_SHEETS[type];
    const sheet = getTargetSheet(sheetConfig.id, sheetConfig.sheetName);

    // Kiểm tra trùng MSSV siêu nhanh bằng TextFinder
    const existingInfo = findExistingMssvInTarget(sheet, mssv);
    if (existingInfo.exists && !allowDuplicate) {
      return jsonResponse({
        ok: false,
        duplicate: true,
        existingRow: existingInfo,
        error:
          'MSSV ' +
          mssv +
          ' đã tồn tại trong danh sách "' +
          sheetConfig.name +
          '" (STT ' +
          existingInfo.stt +
          ', ngày nhập ' +
          existingInfo.ngayNhap +
          ').',
      });
    }

    // Xác định đúng dòng ghi kế tiếp và STT tuần tự 1, 2, 3, 4...
    const writeInfo = getNextSequentialWriteInfo(sheet);
    const nextStt = writeInfo.nextStt;
    const writeRow = writeInfo.writeRow;
    const nowFormatted = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, CONFIG.DATE_FORMAT);

    // Giữ nguyên số 0 ở đầu cho SĐT và MSSV
    const safeSdt = /^0\d+/.test(sdt) ? "'" + sdt : sdt;
    const safeMssv = /^0\d+/.test(mssv) ? "'" + mssv : mssv;

    // Tự động thêm tiêu đề cột G "Tình trạng" nếu ô G1 đang trống
    const colGHeader = String(sheet.getRange(1, 7).getDisplayValue() || '').trim();
    if (!colGHeader) {
      sheet.getRange(1, 7).setValue('Tình trạng');
    }

    // Ghi trực tiếp vào đúng dòng writeRow (không bị nhảy qua dòng trống)
    // Cột: STT | MSSV | Họ và Tên | SĐT | Ngành | Ngày nhập | Tình trạng
    sheet
      .getRange(writeRow, 1, 1, 7)
      .setValues([[nextStt, safeMssv, hoTen, safeSdt, nganh, nowFormatted, tinhTrang]]);

    return jsonResponse({
      ok: true,
      message: 'Đã lưu thông tin thành công vào "' + sheetConfig.name + '" (STT ' + nextStt + ').',
      record: {
        stt: nextStt,
        mssv: mssv,
        hoTen: hoTen,
        sdt: sdt,
        nganh: nganh,
        ngayNhap: nowFormatted,
        tinhTrang: tinhTrang,
        type: type,
        typeName: sheetConfig.name,
      },
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  } finally {
    lock.releaseLock();
  }
}

/* ============================================================================
 * GIẢI THUẬT TRA CỨU SIÊU NHANH (CACHE + TEXTFINDER 1 DÒNG)
 * ========================================================================== */

function handleLookup(mssv, type) {
  const startedAt = Date.now();
  if (!mssv) {
    return { ok: false, error: 'Vui lòng nhập Mã số sinh viên.' };
  }

  const normalizedMssv = normalizeCode(mssv);
  let student = getCachedStudent(normalizedMssv);
  let fromCache = Boolean(student);

  if (!student) {
    student = findStudentFastByTextFinder(mssv);
    if (student) {
      setCachedStudent(normalizedMssv, student);
    }
  }

  if (!student) {
    return {
      ok: true,
      found: false,
      elapsedMs: Date.now() - startedAt,
      message: 'Không tìm thấy sinh viên có mã "' + mssv + '" trong hệ thống.',
    };
  }

  // Kiểm tra trùng ở Sheet đích hiện tại + tìm SĐT dự phòng nếu Sheet sinh viên chưa có SĐT
  let existing = { exists: false };
  let resolvedSdt = student.sdt || '';
  let sdtSource = resolvedSdt ? 'student_sheet' : '';

  if (type && CONFIG.FORM_SHEETS[type]) {
    try {
      const targetSheet = getTargetSheet(CONFIG.FORM_SHEETS[type].id, CONFIG.FORM_SHEETS[type].sheetName);
      existing = findExistingMssvInTarget(targetSheet, student.mssv);
      if (!resolvedSdt && existing.exists && existing.sdt) {
        resolvedSdt = normalizePhoneNumber(existing.sdt);
        sdtSource = 'previous_submission';
      }
    } catch (e) {
      // Bỏ qua nếu không đọc được sheet đích
    }
  }

  // Nếu vẫn chưa có SĐT, thử kiểm tra nhanh các Sheet biểu mẫu khác
  if (!resolvedSdt) {
    const fallbackSdt = findPhoneInOtherFormSheets(student.mssv, type);
    if (fallbackSdt) {
      resolvedSdt = fallbackSdt;
      sdtSource = 'previous_submission';
    }
  }

  const studentPayload = Object.assign({}, student, {
    sdt: resolvedSdt,
    sdtSource: sdtSource,
  });

  return {
    ok: true,
    found: true,
    fromCache: fromCache,
    elapsedMs: Date.now() - startedAt,
    student: studentPayload,
    alreadySubmitted: existing.exists,
    existingRow: existing.exists ? existing : null,
  };
}

/**
 * Tìm sinh viên bằng TextFinder trực tiếp trên cột MSSV (không tải toàn bộ 26.000+ dòng).
 * Chỉ đọc đúng 1 dòng duy nhất khi tìm thấy -> nhanh gấp 10-20 lần so với getDataRange().
 */
function findStudentFastByTextFinder(mssv) {
  const sheet = getTargetSheet(CONFIG.STUDENT_SHEET.id, CONFIG.STUDENT_SHEET.sheetName);
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();

  if (lastRow < 2 || lastCol < 2) {
    return null;
  }

  const idx = getStudentColumnMap(sheet, lastCol);
  const cleanRaw = String(mssv || '').trim();
  const mssvColNumber = idx.mssv + 1;
  const colRange = sheet.getRange(2, mssvColNumber, lastRow - 1, 1);

  // Bước 1: Khớp chính xác toàn bộ ô (nhanh nhất, thực thi ở server Google)
  let foundCell = colRange
    .createTextFinder(cleanRaw)
    .matchEntireCell(true)
    .matchCase(false)
    .findNext();

  // Bước 2: Nếu ô trong Sheet có khoảng trắng thừa ở đầu/cuối, khớp bằng Regex
  if (!foundCell) {
    const escaped = escapeRegex(cleanRaw);
    foundCell = colRange
      .createTextFinder('^\\s*' + escaped + '\\s*$')
      .useRegularExpression(true)
      .matchCase(false)
      .findNext();
  }

  if (!foundCell) {
    return null;
  }

  // Chỉ đọc đúng 1 dòng tìm thấy!
  const matchedRow = sheet.getRange(foundCell.getRow(), 1, 1, lastCol).getDisplayValues()[0];

  const hoDem = getCellVal(matchedRow, idx.hoDem);
  const ten = getCellVal(matchedRow, idx.ten);
  const hoTen = [hoDem, ten].filter(Boolean).join(' ');
  const rawSdt = idx.sdt >= 0 ? getCellVal(matchedRow, idx.sdt) : '';

  return {
    mssv: getCellVal(matchedRow, idx.mssv),
    hoDem: hoDem,
    ten: ten,
    hoTen: hoTen,
    sdt: normalizePhoneNumber(rawSdt),
    gioiTinh: getCellVal(matchedRow, idx.gioiTinh),
    ngaySinh: getCellVal(matchedRow, idx.ngaySinh),
    maLop: getCellVal(matchedRow, idx.maLop),
    lopHoc: getCellVal(matchedRow, idx.lopHoc),
    danToc: getCellVal(matchedRow, idx.danToc),
    khoaHoc: getCellVal(matchedRow, idx.khoaHoc),
    bacDaoTao: getCellVal(matchedRow, idx.bacDaoTao),
    loaiDaoTao: getCellVal(matchedRow, idx.loaiDaoTao),
    nganh: getCellVal(matchedRow, idx.nganh),
    chuyenNganh: getCellVal(matchedRow, idx.chuyenNganh),
    trangThai: getCellVal(matchedRow, idx.trangThai),
    ngayNhapHoc: getCellVal(matchedRow, idx.ngayNhapHoc),
    khoa: getCellVal(matchedRow, idx.khoa),
  };
}

/**
 * Lấy bản đồ vị trí cột của Sheet sinh viên (có cache 10 phút).
 * Tự nhận diện thêm cột SĐT nếu Sheet nguồn có.
 */
function getStudentColumnMap(sheet, lastCol) {
  const cacheKey = 'COLMAP_V2_' + CONFIG.STUDENT_SHEET.id;
  try {
    const cached = CacheService.getScriptCache().get(cacheKey);
    if (cached) return JSON.parse(cached);
  } catch (e) {}

  const headerRow = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  const headers = headerRow.map(normalizeHeader);

  const idx = {
    mssv: findColIndex(headers, ['ma sinh vien', 'mssv', 'ma sv'], 1),
    hoDem: findColIndex(headers, ['ho dem', 'ho lot', 'ho'], 2),
    ten: findColIndex(headers, ['ten'], 3),
    gioiTinh: findColIndex(headers, ['gioi tinh'], 4),
    ngaySinh: findColIndex(headers, ['ngay sinh'], 5),
    maLop: findColIndex(headers, ['ma lop'], 6),
    lopHoc: findColIndex(headers, ['lop hoc', 'lop'], 7),
    danToc: findColIndex(headers, ['dan toc'], 8),
    khoaHoc: findColIndex(headers, ['khoa hoc'], 9),
    bacDaoTao: findColIndex(headers, ['bac dao tao'], 10),
    loaiDaoTao: findColIndex(headers, ['loai dao tao'], 11),
    nganh: findColIndex(headers, ['nganh'], 12),
    chuyenNganh: findColIndex(headers, ['chuyen nganh'], 13),
    trangThai: findColIndex(headers, ['trang thai'], 14),
    ngayNhapHoc: findColIndex(headers, ['ngay nhap hoc'], 15),
    khoa: findColIndex(headers, ['khoa'], 16),
    // Tự động nhận diện cột SĐT nếu có trong Sheet nguồn (-1 nếu không có)
    sdt: findColIndex(
      headers,
      ['sdt', 'so dien thoai', 'dien thoai', 'so dt', 'di dong', 'mobile', 'phone', 'dt lien he', 'lien he'],
      -1
    ),
  };

  try {
    CacheService.getScriptCache().put(cacheKey, JSON.stringify(idx), CONFIG.CACHE_TTL_SECONDS);
  } catch (e) {}

  return idx;
}

function findPhoneInOtherFormSheets(mssv, skipType) {
  const keys = Object.keys(CONFIG.FORM_SHEETS);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (k === skipType) continue;
    try {
      var cfg = CONFIG.FORM_SHEETS[k];
      var sh = getTargetSheet(cfg.id, cfg.sheetName);
      var found = findExistingMssvInTarget(sh, mssv);
      if (found.exists && found.sdt) {
        return normalizePhoneNumber(found.sdt);
      }
    } catch (e) {
      // Bỏ qua lỗi đọc sheet khác
    }
  }
  return '';
}

/* ============================================================================
 * XỬ LÝ STT TUẦN TỰ 1, 2, 3, 4... & DANH SÁCH GẦN ĐÂY
 * ========================================================================== */

/**
 * Quét các dòng dữ liệu thực sự (có MSSV hoặc Họ tên ở cột B/C)
 * -> Trả về dòng ghi kế tiếp (writeRow) và STT tuần tự tiếp theo (1, 2, 3, 4...).
 * Đảm bảo không bao giờ bị nhảy STT do các dòng trống phía trên.
 */
function getNextSequentialWriteInfo(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    return { writeRow: 2, nextStt: 1 };
  }

  const values = sheet.getRange(2, 1, lastRow - 1, 3).getDisplayValues();
  let lastDataRow = 1;
  let dataCount = 0;

  for (var i = 0; i < values.length; i++) {
    var mssvVal = String(values[i][1] || '').trim();
    var hoTenVal = String(values[i][2] || '').trim();
    if (mssvVal || hoTenVal) {
      dataCount++;
      lastDataRow = i + 2;
    }
  }

  return {
    writeRow: lastDataRow + 1,
    nextStt: dataCount + 1,
  };
}

function handleRecent(type, limit) {
  if (!type || !CONFIG.FORM_SHEETS[type]) {
    return { ok: false, error: 'Loại dữ liệu không hợp lệ.' };
  }
  const cfg = CONFIG.FORM_SHEETS[type];
  const sheet = getTargetSheet(cfg.id, cfg.sheetName);
  const lastRow = sheet.getLastRow();

  if (lastRow <= 1) {
    return { ok: true, total: 0, records: [] };
  }

  const allRows = sheet.getRange(2, 1, lastRow - 1, 7).getDisplayValues();
  const validRecords = [];

  for (var i = 0; i < allRows.length; i++) {
    var r = allRows[i];
    if (String(r[1] || '').trim() || String(r[2] || '').trim()) {
      validRecords.push({
        stt: r[0],
        mssv: r[1],
        hoTen: r[2],
        sdt: r[3],
        nganh: r[4],
        ngayNhap: r[5],
        tinhTrang: r[6] || '',
      });
    }
  }

  const total = validRecords.length;
  const recent = validRecords.slice(Math.max(0, total - limit)).reverse();

  return { ok: true, total: total, records: recent };
}

function handleHealthCheck() {
  const status = {
    ok: true,
    version: '2.0-fast',
    timestamp: Utilities.formatDate(new Date(), CONFIG.TIMEZONE, CONFIG.DATE_FORMAT),
    studentSheet: null,
    formSheets: {},
  };

  try {
    const ss = SpreadsheetApp.openById(CONFIG.STUDENT_SHEET.id);
    const sh = getTargetSheet(CONFIG.STUDENT_SHEET.id, CONFIG.STUDENT_SHEET.sheetName);
    const colMap = getStudentColumnMap(sh, sh.getLastColumn());
    status.studentSheet = {
      ok: true,
      title: ss.getName(),
      sheetName: sh.getName(),
      rows: Math.max(sh.getLastRow() - 1, 0),
      hasSdtColumn: colMap.sdt >= 0,
    };
  } catch (err) {
    status.ok = false;
    status.studentSheet = { ok: false, error: err.message };
  }

  Object.keys(CONFIG.FORM_SHEETS).forEach(function (key) {
    const cfg = CONFIG.FORM_SHEETS[key];
    try {
      const ss = SpreadsheetApp.openById(cfg.id);
      const sh = getTargetSheet(cfg.id, cfg.sheetName);
      const writeInfo = getNextSequentialWriteInfo(sh);
      status.formSheets[key] = {
        ok: true,
        name: cfg.name,
        title: ss.getName(),
        sheetName: sh.getName(),
        rows: writeInfo.nextStt - 1,
      };
    } catch (err) {
      status.ok = false;
      status.formSheets[key] = { ok: false, name: cfg.name, error: err.message };
    }
  });

  return status;
}

/* ============================================================================
 * HÀM TIỆN ÍCH (HELPERS)
 * ========================================================================== */

function getTargetSheet(spreadsheetId, sheetName) {
  const ss = SpreadsheetApp.openById(spreadsheetId);
  if (sheetName) {
    const sh = ss.getSheetByName(sheetName);
    if (!sh) throw new Error('Không tìm thấy tab "' + sheetName + '" trong file ' + ss.getName());
    return sh;
  }
  return ss.getSheets()[0];
}

/**
 * Kiểm tra trùng MSSV trong Sheet đích bằng TextFinder (chỉ quét cột B).
 */
function findExistingMssvInTarget(sheet, mssv) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return { exists: false };

  const cleanRaw = String(mssv || '').trim();
  const colRange = sheet.getRange(2, 2, lastRow - 1, 1);

  const matches = colRange
    .createTextFinder(cleanRaw)
    .matchEntireCell(true)
    .matchCase(false)
    .findAll();

  if (!matches || matches.length === 0) {
    return { exists: false };
  }

  // Lấy dòng trùng gần nhất (cuối cùng)
  const lastMatch = matches[matches.length - 1];
  const rowNum = lastMatch.getRow();
  const rowData = sheet.getRange(rowNum, 1, 1, 6).getDisplayValues()[0];

  return {
    exists: true,
    rowNumber: rowNum,
    stt: rowData[0],
    mssv: rowData[1],
    hoTen: rowData[2],
    sdt: rowData[3],
    nganh: rowData[4],
    ngayNhap: rowData[5],
  };
}

function getCachedStudent(normalizedMssv) {
  try {
    const raw = CacheService.getScriptCache().get('STU_V2_' + normalizedMssv);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function setCachedStudent(normalizedMssv, student) {
  try {
    CacheService.getScriptCache().put(
      'STU_V2_' + normalizedMssv,
      JSON.stringify(student),
      CONFIG.CACHE_TTL_SECONDS
    );
  } catch (e) {}
}

function getCellVal(row, index) {
  if (index < 0 || index >= row.length) return '';
  return String(row[index] || '').trim();
}

function normalizePhoneNumber(raw) {
  let s = String(raw || '').trim().replace(/^'+/, '').replace(/[\s.\-()]/g, '');
  if (!s) return '';
  // Nếu Google Sheet lỡ bỏ số 0 đầu của SĐT di động VN 9 chữ số (VD: 912345678 -> 0912345678)
  if (/^[35789]\d{8}$/.test(s)) {
    s = '0' + s;
  }
  return s;
}

function normalizeCode(val) {
  return String(val || '').trim().toUpperCase().replace(/\s+/g, '');
}

function normalizeHeader(str) {
  return String(str || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ');
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findColIndex(headers, candidates, fallbackIdx) {
  for (var i = 0; i < candidates.length; i++) {
    var exact = headers.indexOf(candidates[i]);
    if (exact !== -1) return exact;
  }
  for (var j = 0; j < candidates.length; j++) {
    for (var k = 0; k < headers.length; k++) {
      if (headers[k].indexOf(candidates[j]) !== -1) return k;
    }
  }
  return fallbackIdx;
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
