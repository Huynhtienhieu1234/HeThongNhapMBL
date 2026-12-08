"""
Hệ Thống Nhập Thông Tin Sinh Viên — Local Excel Server
------------------------------------------------------
- Đọc kho dữ liệu sinh viên trực tiếp từ: DB/DS DuLieuSinhVien.xls (nạp RAM O(1) ~0ms)
- Đọc/Ghi/Cập nhật trực tiếp vào:
  + DB/Danh Sách Thông Tin Miễn Môn .xlsx
  + DB/Danh Sách Đăng Ký Học Lại.xlsx
"""

from __future__ import annotations

import datetime
import os
import re
import threading
import time
import unicodedata
from pathlib import Path
from typing import Any

from flask import Flask, jsonify, request, send_file, send_from_directory
import openpyxl
import xlrd

BASE_DIR = Path(__file__).resolve().parent
DB_DIR = BASE_DIR / "DB"

STUDENT_FILE = DB_DIR / "DS DuLieuSinhVien.xls"

TARGET_FILES: dict[str, dict[str, Any]] = {
    "mien_chuan_dau_ra": {
        "name": "Xét Miễn chuẩn đầu ra",
        "file": DB_DIR / "Danh Sách Thông Tin Miễn Môn .xlsx",
    },
    "don_de_nghi_hoc": {
        "name": "Đơn đề nghị học",
        "file": DB_DIR / "Danh Sách Đăng Ký Học Lại.xlsx",
    },
}

app = Flask(__name__, static_folder=str(BASE_DIR), static_url_path="")

_student_lock = threading.RLock()
_write_lock = threading.RLock()
_student_index: dict[str, dict[str, str]] = {}
_student_compact_list: list[dict[str, str]] = []
_student_loaded_at: float = 0.0
_student_mtime: float = 0.0


# =============================================================================
# TIỆN ÍCH CHUẨN HÓA DỮ LIỆU
# =============================================================================
def normalize_header(text: Any) -> str:
    s = str(text or "").strip().lower()
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = s.replace("đ", "d")
    s = re.sub(r"\s+", " ", s)
    return s


def normalize_code(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, float) and val.is_integer():
        s = str(int(val))
    else:
        s = str(val)
    return re.sub(r"\s+", "", s.strip()).upper()


def clean_cell_str(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, datetime.datetime):
        return val.strftime("%d/%m/%Y %H:%M:%S")
    if isinstance(val, datetime.date):
        return val.strftime("%d/%m/%Y")
    if isinstance(val, float):
        if val.is_integer():
            return str(int(val))
        return str(val).strip()
    return str(val).strip()


def normalize_phone(val: Any) -> str:
    s = clean_cell_str(val)
    s = re.sub(r"^'+", "", s)
    s = re.sub(r"[\s.\-()]", "", s)
    if not s:
        return ""
    if re.fullmatch(r"[35789]\d{8}", s):
        s = "0" + s
    return s


def find_col_index(headers: list[str], candidates: list[str], fallback: int = -1) -> int:
    for cand in candidates:
        if cand in headers:
            return headers.index(cand)
    for cand in candidates:
        for i, h in enumerate(headers):
            if cand in h:
                return i
    return fallback


def format_xlrd_cell(sheet: xlrd.sheet.Sheet, row: int, col: int, datemode: int) -> str:
    if col < 0 or col >= sheet.ncols:
        return ""
    cell = sheet.cell(row, col)
    if cell.ctype == xlrd.XL_CELL_EMPTY:
        return ""
    if cell.ctype == xlrd.XL_CELL_DATE:
        try:
            dt = xlrd.xldate_as_datetime(cell.value, datemode)
            return dt.strftime("%d/%m/%Y")
        except Exception:
            return clean_cell_str(cell.value)
    return clean_cell_str(cell.value)


# =============================================================================
# NẠP KHO SINH VIÊN TỪ DB/DS DuLieuSinhVien.xls VÀO RAM (O(1) ~0ms)
# =============================================================================
def load_student_database(force: bool = False) -> dict[str, Any]:
    global _student_index, _student_compact_list, _student_loaded_at, _student_mtime

    with _student_lock:
        if not STUDENT_FILE.exists():
            raise FileNotFoundError(f"Không tìm thấy file kho sinh viên: {STUDENT_FILE}")

        current_mtime = STUDENT_FILE.stat().st_mtime
        if not force and _student_index and current_mtime == _student_mtime:
            return {"count": len(_student_index), "elapsedMs": 0, "cached": True}

        t0 = time.perf_counter()
        wb = xlrd.open_workbook(str(STUDENT_FILE))
        try:
            sh = wb.sheet_by_index(0)
            datemode = wb.datemode

            # Tự động tìm dòng tiêu đề (dòng đầu tiên có chứa "Mã sinh viên")
            header_row_idx = 0
            for r in range(min(10, sh.nrows)):
                norm_row = [normalize_header(sh.cell_value(r, c)) for c in range(sh.ncols)]
                if any(h in ("ma sinh vien", "mssv", "ma sv") for h in norm_row):
                    header_row_idx = r
                    break

            headers = [normalize_header(sh.cell_value(header_row_idx, c)) for c in range(sh.ncols)]
            idx = {
                "mssv": find_col_index(headers, ["ma sinh vien", "mssv", "ma sv"], 4),
                "hoDem": find_col_index(headers, ["ho dem", "ho lot", "ho"], 6),
                "ten": find_col_index(headers, ["ten"], 7),
                "gioiTinh": find_col_index(headers, ["gioi tinh"], 8),
                "ngaySinh": find_col_index(headers, ["ngay sinh"], 9),
                "maLop": find_col_index(headers, ["ma lop"], 10),
                "lopHoc": find_col_index(headers, ["lop hoc", "lop"], 11),
                "khoaHoc": find_col_index(headers, ["khoa hoc"], 35),
                "nganh": find_col_index(headers, ["nganh"], 38),
                "sdt1": find_col_index(headers, ["dien thoại", "dien thoai", "sdt", "so dien thoai"], 44),
                "sdt2": find_col_index(headers, ["dien thoai 2"], -1),
                "sdt3": find_col_index(headers, ["dien thoai 3"], -1),
                "trangThai": find_col_index(headers, ["trang thai"], 50),
                "khoa": find_col_index(headers, ["khoa", "co so", "don vi tuyen sinh"], 34),
            }

            new_index: dict[str, dict[str, str]] = {}
            new_compact: list[dict[str, str]] = []

            for r in range(header_row_idx + 1, sh.nrows):
                mssv = format_xlrd_cell(sh, r, idx["mssv"], datemode)
                if not mssv:
                    continue
                key = normalize_code(mssv)
                if not key:
                    continue

                ho_dem = format_xlrd_cell(sh, r, idx["hoDem"], datemode)
                ten = format_xlrd_cell(sh, r, idx["ten"], datemode)
                ho_ten = f"{ho_dem} {ten}".strip() if (ho_dem and ten) else (ho_dem or ten)

                sdt = normalize_phone(format_xlrd_cell(sh, r, idx["sdt1"], datemode))
                if not sdt and idx["sdt2"] >= 0:
                    sdt = normalize_phone(format_xlrd_cell(sh, r, idx["sdt2"], datemode))
                if not sdt and idx["sdt3"] >= 0:
                    sdt = normalize_phone(format_xlrd_cell(sh, r, idx["sdt3"], datemode))

                gioi_tinh = format_xlrd_cell(sh, r, idx["gioiTinh"], datemode)
                ngay_sinh = format_xlrd_cell(sh, r, idx["ngaySinh"], datemode)
                ma_lop = format_xlrd_cell(sh, r, idx["maLop"], datemode)
                lop_hoc = format_xlrd_cell(sh, r, idx["lopHoc"], datemode)
                khoa_hoc = format_xlrd_cell(sh, r, idx["khoaHoc"], datemode)
                nganh = format_xlrd_cell(sh, r, idx["nganh"], datemode)
                trang_thai = format_xlrd_cell(sh, r, idx["trangThai"], datemode)
                khoa = format_xlrd_cell(sh, r, idx["khoa"], datemode)

                student = {
                    "mssv": mssv,
                    "hoTen": ho_ten,
                    "sdt": sdt,
                    "gioiTinh": gioi_tinh,
                    "ngaySinh": ngay_sinh,
                    "maLop": ma_lop,
                    "lopHoc": lop_hoc or ma_lop,
                    "khoaHoc": khoa_hoc,
                    "nganh": nganh,
                    "trangThai": trang_thai,
                    "khoa": khoa,
                }
                new_index[key] = student
                new_compact.append(
                    {
                        "m": mssv,
                        "n": ho_ten,
                        "p": sdt,
                        "g": gioi_tinh,
                        "b": ngay_sinh,
                        "ml": ma_lop,
                        "l": lop_hoc or ma_lop,
                        "kh": khoa_hoc,
                        "ng": nganh,
                        "st": trang_thai,
                        "k": khoa,
                    }
                )
        finally:
            wb.release_resources()

        _student_index = new_index
        _student_compact_list = new_compact
        _student_loaded_at = time.time()
        _student_mtime = current_mtime
        elapsed_ms = round((time.perf_counter() - t0) * 1000)
        return {"count": len(_student_index), "elapsedMs": elapsed_ms, "cached": False}


# =============================================================================
# ĐỌC / GHI / CẬP NHẬT TRỰC TIẾP FILE EXCEL ĐÍCH (.xlsx)
# Cột: A:STT | B:MSSV | C:Họ và Tên | D:SĐT | E:Lớp | F:Ngành | G:Ngày nhập | H:Tình trạng hồ sơ
# =============================================================================
def get_target_config(type_key: str) -> dict[str, Any]:
    if type_key not in TARGET_FILES:
        raise ValueError(f"Loại dữ liệu không hợp lệ: {type_key}")
    cfg = TARGET_FILES[type_key]
    if not cfg["file"].exists():
        raise FileNotFoundError(f"Không tìm thấy file Excel: {cfg['file']}")
    return cfg


def read_target_records(type_key: str) -> list[dict[str, Any]]:
    cfg = get_target_config(type_key)
    wb = openpyxl.load_workbook(str(cfg["file"]), read_only=True, data_only=True)
    try:
        ws = wb[wb.sheetnames[0]]
        records: list[dict[str, Any]] = []
        for row_num, row in enumerate(ws.iter_rows(min_row=2, max_col=8, values_only=True), start=2):
            vals = list(row) + [None] * (8 - len(row))
            mssv = clean_cell_str(vals[1])
            ho_ten = clean_cell_str(vals[2])
            if not mssv and not ho_ten:
                continue
            records.append(
                {
                    "rowNumber": row_num,
                    "stt": clean_cell_str(vals[0]),
                    "mssv": mssv,
                    "hoTen": ho_ten,
                    "sdt": normalize_phone(vals[3]),
                    "lop": clean_cell_str(vals[4]),
                    "nganh": clean_cell_str(vals[5]),
                    "ngayNhap": clean_cell_str(vals[6]),
                    "tinhTrang": clean_cell_str(vals[7]),
                }
            )
        return records
    finally:
        wb.close()


def find_existing_in_target(records: list[dict[str, Any]], mssv: str) -> dict[str, Any] | None:
    target_key = normalize_code(mssv)
    for rec in reversed(records):
        if normalize_code(rec["mssv"]) == target_key:
            return rec
    return None


def find_phone_in_any_target(mssv: str) -> str:
    target_key = normalize_code(mssv)
    for k in TARGET_FILES:
        try:
            recs = read_target_records(k)
            found = find_existing_in_target(recs, target_key)
            if found and found.get("sdt"):
                return found["sdt"]
        except Exception:
            continue
    return ""


# =============================================================================
# API ENDPOINTS
# =============================================================================
@app.get("/api/health")
def api_health():
    try:
        info = load_student_database(force=False)
        targets = {}
        for k, cfg in TARGET_FILES.items():
            try:
                recs = read_target_records(k)
                targets[k] = {
                    "ok": True,
                    "name": cfg["name"],
                    "file": cfg["file"].name,
                    "rows": len(recs),
                }
            except Exception as exc:
                targets[k] = {"ok": False, "name": cfg["name"], "error": str(exc)}
        return jsonify(
            {
                "ok": True,
                "studentFile": STUDENT_FILE.name,
                "studentCount": info["count"],
                "targets": targets,
            }
        )
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.get("/api/students-index")
def api_students_index():
    try:
        force = request.args.get("force", "0") == "1"
        info = load_student_database(force=force)
        return jsonify(
            {
                "ok": True,
                "count": info["count"],
                "elapsedMs": info["elapsedMs"],
                "records": _student_compact_list,
            }
        )
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.get("/api/lookup")
def api_lookup():
    t0 = time.perf_counter()
    mssv = (request.args.get("mssv") or "").strip()
    type_key = (request.args.get("type") or "").strip()
    if not mssv:
        return jsonify({"ok": False, "error": "Vui lòng nhập Mã số sinh viên."}), 400

    try:
        load_student_database(force=False)
        key = normalize_code(mssv)
        st = _student_index.get(key)
        if not st:
            return jsonify(
                {
                    "ok": True,
                    "found": False,
                    "elapsedMs": round((time.perf_counter() - t0) * 1000, 2),
                    "message": f'Không tìm thấy sinh viên có mã "{mssv}" trong kho dữ liệu.',
                }
            )

        existing = None
        if type_key in TARGET_FILES:
            recs = read_target_records(type_key)
            existing = find_existing_in_target(recs, st["mssv"])

        sdt = st.get("sdt", "")
        sdt_source = "student_sheet" if sdt else ""
        if not sdt:
            prev_phone = (existing or {}).get("sdt") or find_phone_in_any_target(st["mssv"])
            if prev_phone:
                sdt = prev_phone
                sdt_source = "previous_submission"

        student_payload = dict(st)
        student_payload["sdt"] = sdt
        student_payload["sdtSource"] = sdt_source

        return jsonify(
            {
                "ok": True,
                "found": True,
                "elapsedMs": round((time.perf_counter() - t0) * 1000, 2),
                "student": student_payload,
                "alreadySubmitted": existing is not None,
                "existingRow": existing,
            }
        )
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500


@app.get("/api/records")
def api_get_records():
    type_key = (request.args.get("type") or "").strip()
    try:
        records = read_target_records(type_key)
        return jsonify({"ok": True, "total": len(records), "records": records})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 400


@app.post("/api/records")
def api_save_record():
    payload = request.get_json(silent=True) or {}
    type_key = str(payload.get("type") or "").strip()
    mssv = str(payload.get("mssv") or "").strip()
    ho_ten = str(payload.get("hoTen") or "").strip()
    sdt = normalize_phone(payload.get("sdt"))
    lop = str(payload.get("lop") or "").strip()
    nganh = str(payload.get("nganh") or "").strip()
    tinh_trang = str(payload.get("tinhTrang") or "Đầy đủ").strip() or "Đầy đủ"
    mode = str(payload.get("mode") or "append").strip().lower()

    if type_key not in TARGET_FILES:
        return jsonify({"ok": False, "error": "Loại dữ liệu không hợp lệ."}), 400
    if not mssv:
        return jsonify({"ok": False, "error": "Vui lòng nhập Mã số sinh viên (MSSV)."}), 400
    if mode != "update":
        if not ho_ten:
            return jsonify({"ok": False, "error": "Thiếu thông tin Họ và Tên."}), 400
        if not sdt:
            return jsonify({"ok": False, "error": "Vui lòng nhập Số điện thoại (SĐT)."}), 400

    cfg = get_target_config(type_key)
    file_path: Path = cfg["file"]

    with _write_lock:
        try:
            wb = openpyxl.load_workbook(str(file_path))
            ws = wb[wb.sheetnames[0]]

            # Quét các dòng dữ liệu thực sự (có MSSV hoặc Họ tên ở cột B/C)
            last_data_row = 1
            data_count = 0
            existing_row_num = None
            existing_data: dict[str, str] = {}
            target_key = normalize_code(mssv)

            for r in range(2, ws.max_row + 1):
                c_mssv = clean_cell_str(ws.cell(r, 2).value)
                c_hoten = clean_cell_str(ws.cell(r, 3).value)
                if c_mssv or c_hoten:
                    data_count += 1
                    last_data_row = r
                    if normalize_code(c_mssv) == target_key:
                        existing_row_num = r
                        existing_data = {
                            "stt": clean_cell_str(ws.cell(r, 1).value),
                            "mssv": c_mssv,
                            "hoTen": c_hoten,
                            "sdt": normalize_phone(ws.cell(r, 4).value),
                            "lop": clean_cell_str(ws.cell(r, 5).value),
                            "nganh": clean_cell_str(ws.cell(r, 6).value),
                            "ngayNhap": clean_cell_str(ws.cell(r, 7).value),
                            "tinhTrang": clean_cell_str(ws.cell(r, 8).value),
                        }

            # Chế độ CẬP NHẬT TÌNH TRẠNG HỒ SƠ (cột H = 8) + CỘT LỚP (cột E = 5), giữ nguyên STT & Ngày nhập cũ
            if existing_row_num is not None and mode == "update":
                if lop:
                    ws.cell(existing_row_num, 5).value = lop
                ws.cell(existing_row_num, 8).value = tinh_trang
                wb.save(str(file_path))
                wb.close()
                updated_record = dict(existing_data)
                if lop:
                    updated_record["lop"] = lop
                updated_record["tinhTrang"] = tinh_trang
                updated_record["rowNumber"] = existing_row_num
                return jsonify(
                    {
                        "ok": True,
                        "updated": True,
                        "message": f'Đã cập nhật Lớp & Tình trạng hồ sơ ("{tinh_trang}") cho STT {existing_data["stt"]} trong file "{file_path.name}".',
                        "record": updated_record,
                    }
                )

            if existing_row_num is not None and mode != "append_duplicate":
                wb.close()
                return jsonify(
                    {
                        "ok": False,
                        "duplicate": True,
                        "existingRow": existing_data,
                        "error": f'MSSV {mssv} đã có trong "{cfg["name"]}" (STT {existing_data["stt"]}).',
                    }
                )

            # Ghi mới vào đúng dòng kế tiếp với STT tuần tự 1, 2, 3, 4...
            write_row = last_data_row + 1
            next_stt = data_count + 1
            now_str = datetime.datetime.now().strftime("%d/%m/%Y %H:%M:%S")

            ws.cell(write_row, 1).value = next_stt
            c_b = ws.cell(write_row, 2)
            c_b.value = str(mssv)
            c_b.number_format = "@"  # Giữ nguyên chuỗi MSSV dài, không bị E+13
            ws.cell(write_row, 3).value = ho_ten
            c_d = ws.cell(write_row, 4)
            c_d.value = str(sdt)
            c_d.number_format = "@"  # Giữ nguyên số 0 đầu SĐT
            ws.cell(write_row, 5).value = lop
            ws.cell(write_row, 6).value = nganh
            ws.cell(write_row, 7).value = now_str
            ws.cell(write_row, 8).value = tinh_trang

            wb.save(str(file_path))
            wb.close()

            return jsonify(
                {
                    "ok": True,
                    "updated": False,
                    "message": f'Đã lưu vào file "{file_path.name}" (STT {next_stt}).',
                    "record": {
                        "rowNumber": write_row,
                        "stt": str(next_stt),
                        "mssv": mssv,
                        "hoTen": ho_ten,
                        "sdt": sdt,
                        "lop": lop,
                        "nganh": nganh,
                        "ngayNhap": now_str,
                        "tinhTrang": tinh_trang,
                    },
                }
            )
        except PermissionError:
            return (
                jsonify(
                    {
                        "ok": False,
                        "error": f'File "{file_path.name}" đang được mở trong Microsoft Excel. Vui lòng đóng file Excel đó rồi bấm Lưu lại!',
                    }
                ),
                423,
            )
        except Exception as exc:
            return jsonify({"ok": False, "error": str(exc)}), 500


@app.get("/api/download")
def api_download_excel():
    type_key = (request.args.get("type") or "").strip()
    try:
        cfg = get_target_config(type_key)
        return send_file(str(cfg["file"]), as_attachment=True, download_name=cfg["file"].name)
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 404


# =============================================================================
# PHỤC VỤ GIAO DIỆN WEB TĨNH
# =============================================================================
@app.get("/")
def serve_index():
    return send_from_directory(str(BASE_DIR), "index.html")


if __name__ == "__main__":
    print("Dang nap kho du lieu sinh vien tu DB/DS DuLieuSinhVien.xls ...")
    try:
        info = load_student_database(force=True)
        print(f"Da nap {info['count']:,} sinh vien vao RAM trong {info['elapsedMs']}ms!")
    except Exception as e:
        print(f"Canh bao khi nap kho sinh vien: {e}")
    port = int(os.environ.get("PORT", "5000"))
    print(f"He thong dang chay tai: http://127.0.0.1:{port}")
    app.run(host="127.0.0.1", port=port, debug=False, threaded=True)
