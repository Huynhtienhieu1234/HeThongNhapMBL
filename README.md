# Hệ Thống Nhập Thông Tin Sinh Viên (Đọc/Ghi Trực Tiếp Excel DB)

Hệ thống web chạy cục bộ kết nối trực tiếp với thư mục `DB\`, không cần Google Apps Script (`Code.gs`) và không cần Internet khi thao tác.

## Cấu trúc dữ liệu Excel (`DB\`)

1. **Kho dữ liệu sinh viên (đọc tự động 0ms):**
   - `DB\DS DuLieuSinhVien.xls` (nạp toàn bộ vào RAM `O(1)` ngay khi khởi động — tự động lấy **Họ và Tên, Lớp, Ngành, SĐT, Ngày sinh, Trạng thái...**).
2. **2 file Excel nhận kết quả (đọc/ghi/cập nhật trực tiếp):**
   - Loại 1 (**Xét Miễn chuẩn đầu ra**): `DB\Danh Sách Thông Tin Miễn Môn .xlsx`
   - Loại 2 (**Đơn đề nghị học**): `DB\Danh Sách Đăng Ký Học Lại.xlsx`
   - Đủ 8 cột chuẩn: `STT | MSSV | Họ và Tên | SĐT | Lớp | Ngành | Ngày nhập | Tình trạng hồ sơ`

## Cách chạy (1 nhấp chuột)

- Nhấp đúp file **`ChayHeThong.bat`** (hoặc chạy `python server.py` trong terminal).
- Trình duyệt sẽ tự động mở tại **`http://127.0.0.1:5000`**.
- *(Lưu ý: Khi bấm Lưu hoặc Cập nhật, hãy đảm bảo bạn không đang mở file `.xlsx` đích trong Microsoft Excel để tránh bị Windows khóa quyền ghi).*
