/**
 * ============================================================================
 * HỆ THỐNG NHẬP THÔNG TIN SINH VIÊN - GOOGLE APPS SCRIPT BACKEND
 * ============================================================================
 * Hướng dẫn triển khai:
 * 1. Truy cập https://script.google.com/ -> Tạo dự án mới (New project).
 * 2. Xóa toàn bộ code mặc định và dán toàn bộ nội dung file này vào Code.gs.
 * 3. Đảm bảo tài khoản Google dùng để deploy có quyền:
 *    - XEM (Viewer) trở lên với Sheet Danh sách sinh viên (STUDENT_SHEET_ID).
 *    - CHỈNH SỬA (Editor) với các Sheet nhận dữ liệu (FORM_SHEETS).
 * 4. Nhấn "Deploy" (Triển khai) -> "New deployment" (Tùy chọn triển khai mới):
 *    - Type: Web app (Ứng dụng web)
 *    - Execute as (Thực thi dưới dạng): Me (Tôi)
 *    - Who has access (Ai có quyền truy cập): Anyone (Bất kỳ ai)
 * 5. Copy URL Web App (dạng https://script.google.com/macros/s/.../exec)
 *    và dán vào file js/config.js trên GitHub Pages.
 */

const CONFIG = {
  TIMEZONE: 'Asia/Ho_Chi_Minh',
  DATE_FORMAT: 'dd/MM/yyyy HH:mm:ss',

  // Sheet nguồn chứa danh sách toàn bộ sinh viên (chỉ đọc)
  STUDENT_SHEET: {
    id: '1u9G7ld0Muiirn18rJlTqNwRuelv3USagCqm0Aw1ZyvY',
    // Để trống '' để tự động lấy tab (sheet) đầu tiên, hoặc ghi rõ tên tab
    sheetName: '',
  },

  // Các Sheet đích nhận dữ liệu theo từng loại biểu mẫu
  // Cột mặc định: STT | MSSV | Họ và Tên | SĐT | Ngành | Ngày nhập
  FORM_SHEETS: {
    mien_chuan_dau_ra: {
      name: 'Xét Miễn chuẩn đầu ra',
      id: '1VgrLaRaOd5Kn4FtQ97KnlAKmaIBqx3woS6rLX64MfRc',
      sheetName: '', // Để trống để lấy tab đầu tiên
    },
    don_de_nghi_hoc: {
      name: 'Đơn đề nghị học',
      id: '1ZHx5Ldj9W1pXWTxFBR1X0pwfNHMzId5i98M4s6VliFc',
      sheetName: '', // Để trống để lấy tab đầu tiên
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
 * - ?action=health                  -> Kiểm tra kết nối & quyền truy cập Sheet
 * - ?action=lookup&mssv=XXXX        -> Tra cứu thông tin sinh viên theo MSSV
 * - ?action=recent&type=KEY&limit=8 -> Lấy danh sách bản ghi mới nhập gần đây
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
 * Ghi mới một dòng vào Sheet đích tương ứng với `type`.
 * Payload JSON (gửi dạng text/plain để tránh lỗi CORS preflight):
 * {
 *   "type": "mien_chuan_dau_ra",
 *   "mssv": "20123456",
 *   "hoTen": "Nguyễn Văn A",
 *   "sdt": "0912345678",
 *   "nganh": "Công nghệ thông tin",
 *   "allowDuplicate": false
 * }
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000); // Đợi tối đa 15 giây để tránh xung đột STT

    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const payload = JSON.parse(rawBody);

    const type = String(payload.type || '').trim();
    const mssv = String(payload.mssv || '').trim();
    const hoTen = String(payload.hoTen || '').trim();
    const sdt = String(payload.sdt || '').trim();
    const nganh = String(payload.nganh || '').trim();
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

    // Kiểm tra trùng MSSV trong Sheet đích
    const existingInfo = findExistingMssvInTarget(sheet, mssv);
    if (existingInfo.exists && !allowDuplicate) {
      return jsonResponse({
        ok: false,
        duplicate: true,
        existingRow: existingInfo,
        error: 'MSSV ' + mssv + ' đã tồn tại trong danh sách "' + sheetConfig.name + '" (STT ' + existingInfo.stt + ', ngày nhập ' + existingInfo.ngayNhap + ').',
      });
    }

    // Tính STT tiếp theo dựa trên số dòng dữ liệu hiện có (trừ dòng tiêu đề)
    const nextStt = computeNextStt(sheet);
    const nowFormatted = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, CONFIG.DATE_FORMAT);

    // Lưu SĐT dưới dạng chuỗi có dấu ' phía trước nếu bắt đầu bằng 0 để giữ nguyên số 0 trên Google Sheets
    const safeSdt = /^0\d+/.test(sdt) ? "'" + sdt : sdt;
    const safeMssv = /^0\d+/.test(mssv) ? "'" + mssv : mssv;

    // Thứ tự cột: STT | MSSV | Họ và Tên | SĐT | Ngành | Ngày nhập
    sheet.appendRow([nextStt, safeMssv, hoTen, safeSdt, nganh, nowFormatted]);

    return jsonResponse({
      ok: true,
      message: 'Đã lưu thông tin thành công vào "' + sheetConfig.name + '".',
      record: {
        stt: nextStt,
        mssv: mssv,
        hoTen: hoTen,
        sdt: sdt,
        nganh: nganh,
        ngayNhap: nowFormatted,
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
 * CÁC HÀM XỬ LÝ NGHIỆP VỤ
 * ========================================================================== */

function handleHealthCheck() {
  const status = {
    ok: true,
    timestamp: Utilities.formatDate(new Date(), CONFIG.TIMEZONE, CONFIG.DATE_FORMAT),
    studentSheet: null,
    formSheets: {},
  };

  try {
    const ss = SpreadsheetApp.openById(CONFIG.STUDENT_SHEET.id);
    const sh = getTargetSheet(CONFIG.STUDENT_SHEET.id, CONFIG.STUDENT_SHEET.sheetName);
    status.studentSheet = {
      ok: true,
      title: ss.getName(),
      sheetName: sh.getName(),
      rows: Math.max(sh.getLastRow() - 1, 0),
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
      status.formSheets[key] = {
        ok: true,
        name: cfg.name,
        title: ss.getName(),
        sheetName: sh.getName(),
        rows: Math.max(sh.getLastRow() - 1, 0),
      };
    } catch (err) {
      status.ok = false;
      status.formSheets[key] = { ok: false, name: cfg.name, error: err.message };
    }
  });

  return status;
}

function handleLookup(mssv, type) {
  if (!mssv) {
    return { ok: false, error: 'Vui lòng nhập Mã số sinh viên.' };
  }

  const sheet = getTargetSheet(CONFIG.STUDENT_SHEET.id, CONFIG.STUDENT_SHEET.sheetName);
  const values = sheet.getDataRange().getDisplayValues();

  if (!values || values.length < 2) {
    return { ok: false, error: 'Sheet danh sách sinh viên chưa có dữ liệu.' };
  }

  const headers = values[0].map(normalizeHeader);

  // Tìm vị trí cột theo tên tiêu đề, có fallback theo thứ tự cột bạn đã cung cấp:
  // 0:STT, 1:Mã sinh viên, 2:Họ đệm, 3:Tên, 4:Giới tính, 5:Ngày sinh,
  // 6:Mã lớp, 7:Lớp học, 8:Dân tộc, 9:Khóa học, 10:Bậc đào tạo,
  // 11:Loại đào tạo, 12:Ngành, 13:Chuyên ngành, 14:Trạng thái, 15:Ngày nhập học, 16:Khoa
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
  };

  const targetCode = normalizeCode(mssv);
  let matchedRow = null;

  for (var i = 1; i < values.length; i++) {
    var rowCode = normalizeCode(values[i][idx.mssv]);
    if (rowCode && rowCode === targetCode) {
      matchedRow = values[i];
      break;
    }
  }

  if (!matchedRow) {
    return {
      ok: true,
      found: false,
      message: 'Không tìm thấy sinh viên có mã "' + mssv + '" trong hệ thống.',
    };
  }

  const hoDem = String(matchedRow[idx.hoDem] || '').trim();
  const ten = String(matchedRow[idx.ten] || '').trim();
  const hoTen = [hoDem, ten].filter(Boolean).join(' ');

  const student = {
    mssv: String(matchedRow[idx.mssv] || '').trim(),
    hoDem: hoDem,
    ten: ten,
    hoTen: hoTen,
    gioiTinh: String(matchedRow[idx.gioiTinh] || '').trim(),
    ngaySinh: String(matchedRow[idx.ngaySinh] || '').trim(),
    maLop: String(matchedRow[idx.maLop] || '').trim(),
    lopHoc: String(matchedRow[idx.lopHoc] || '').trim(),
    danToc: String(matchedRow[idx.danToc] || '').trim(),
    khoaHoc: String(matchedRow[idx.khoaHoc] || '').trim(),
    bacDaoTao: String(matchedRow[idx.bacDaoTao] || '').trim(),
    loaiDaoTao: String(matchedRow[idx.loaiDaoTao] || '').trim(),
    nganh: String(matchedRow[idx.nganh] || '').trim(),
    chuyenNganh: String(matchedRow[idx.chuyenNganh] || '').trim(),
    trangThai: String(matchedRow[idx.trangThai] || '').trim(),
    ngayNhapHoc: String(matchedRow[idx.ngayNhapHoc] || '').trim(),
    khoa: String(matchedRow[idx.khoa] || '').trim(),
  };

  // Nếu có truyền loại biểu mẫu, kiểm tra luôn xem MSSV đã nộp trước đó chưa
  let existing = { exists: false };
  if (type && CONFIG.FORM_SHEETS[type]) {
    try {
      const targetSheet = getTargetSheet(CONFIG.FORM_SHEETS[type].id, CONFIG.FORM_SHEETS[type].sheetName);
      existing = findExistingMssvInTarget(targetSheet, student.mssv);
    } catch (e) {
      // Bỏ qua nếu chưa có quyền đọc sheet đích
    }
  }

  return {
    ok: true,
    found: true,
    student: student,
    alreadySubmitted: existing.exists,
    existingRow: existing.exists ? existing : null,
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

  const total = lastRow - 1;
  const startRow = Math.max(2, lastRow - limit + 1);
  const numRows = lastRow - startRow + 1;
  const rows = sheet.getRange(startRow, 1, numRows, 6).getDisplayValues();

  const records = rows
    .map(function (r) {
      return {
        stt: r[0],
        mssv: r[1],
        hoTen: r[2],
        sdt: r[3],
        nganh: r[4],
        ngayNhap: r[5],
      };
    })
    .filter(function (item) {
      return item.mssv || item.hoTen;
    })
    .reverse();

  return { ok: true, total: total, records: records };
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

function findExistingMssvInTarget(sheet, mssv) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return { exists: false };

  const targetCode = normalizeCode(mssv);
  const data = sheet.getRange(2, 1, lastRow - 1, 6).getDisplayValues();

  for (var i = data.length - 1; i >= 0; i--) {
    if (normalizeCode(data[i][1]) === targetCode) {
      return {
        exists: true,
        rowNumber: i + 2,
        stt: data[i][0],
        mssv: data[i][1],
        hoTen: data[i][2],
        sdt: data[i][3],
        nganh: data[i][4],
        ngayNhap: data[i][5],
      };
    }
  }
  return { exists: false };
}

function computeNextStt(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return 1;

  // Đọc cột STT (cột A) để lấy giá trị lớn nhất, tránh trùng nếu có dòng bị xóa
  const sttValues = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  let maxStt = 0;
  for (var i = 0; i < sttValues.length; i++) {
    var num = parseInt(sttValues[i][0], 10);
    if (!isNaN(num) && num > maxStt) {
      maxStt = num;
    }
  }
  return maxStt > 0 ? maxStt + 1 : lastRow;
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
