# Hệ Thống Nhập Thông Tin Sinh Viên (GitHub Pages + Google Sheets)

Hệ thống web tĩnh chạy trên **GitHub Pages**, cho phép người dùng chọn loại biểu mẫu, nhập **MSSV** để tự động tra cứu thông tin sinh viên từ Google Sheet nguồn và đổ dữ liệu trực tiếp vào các Google Sheet đích.

## Tính năng chính

- **Chọn loại dữ liệu nhanh:**
  1. **Xét Miễn chuẩn đầu ra** → ghi vào Sheet *Danh Sách Thông Tin Miễn Môn* (`1VgrLaRaOd5Kn4FtQ97KnlAKmaIBqx3woS6rLX64MfRc`)
  2. **Đơn đề nghị học** → ghi vào Sheet *Đơn đề nghị học* (`1ZHx5Ldj9W1pXWTxFBR1X0pwfNHMzId5i98M4s6VliFc`)
  3. **Sẵn sàng mở rộng Loại dữ liệu thứ 3** trong `apps-script/Code.gs` và `js/config.js`.
- **Tự động tra cứu theo MSSV:** Lấy dữ liệu từ Sheet danh sách sinh viên (`1u9G7ld0Muiirn18rJlTqNwRuelv3USagCqm0Aw1ZyvY`), tự ghép `Họ đệm` + `Tên` thành **Họ và Tên**, tự điền **Ngành**, đồng thời hiển thị nhanh *Ngày sinh, Giới tính, Lớp học, Khóa học, Khoa, Trạng thái* để đối chiếu.
- **Tự động điền `STT` và `Ngày nhập`**, kiểm tra định dạng số điện thoại, giữ nguyên số `0` đầu của SĐT trên Google Sheets, và **cảnh báo trùng MSSV** trong từng loại biểu mẫu.
- **Khóa đồng thời (`LockService`)** ở phía Apps Script giúp nhiều người nhập cùng lúc không bị trùng STT.
- **Hiển thị danh sách nhập gần đây** theo từng loại biểu mẫu ngay trên trang.

---

## Cấu trúc thư mục

```text
HeThongNhapMBL/
├── index.html            # Giao diện chính (GitHub Pages)
├── css/style.css         # Giao diện hiện đại, hỗ trợ điện thoại & máy tính
├── js/config.js          # Cấu hình URL Apps Script và danh sách các loại biểu mẫu
├── js/app.js             # Logic tra cứu tự động, kiểm tra dữ liệu, gửi lên Google Sheets
├── apps-script/Code.gs   # Mã nguồn Google Apps Script Web App kết nối Google Sheets
├── .nojekyll             # Tắt Jekyll khi chạy trên GitHub Pages
└── README.md             # Tài liệu hướng dẫn triển khai
```

---

## Hướng dẫn triển khai (3 bước — khoảng 3 phút)

### Bước 1: Triển khai Google Apps Script (`apps-script/Code.gs`)

1. Đăng nhập tài khoản Google có quyền:
   - **Xem (Viewer)** trở lên đối với Sheet Danh sách sinh viên (`...ZyvY`).
   - **Chỉnh sửa (Editor)** đối với 2 Sheet nhận dữ liệu (`...MfRc` và `...liFc`).
2. Truy cập [https://script.google.com/](https://script.google.com/) → nhấn **Dự án mới (New project)**.
3. Xóa toàn bộ mã mặc định trong `Code.gs`, sao chép toàn bộ nội dung file `apps-script/Code.gs` dán vào và nhấn **Lưu (Ctrl + S)**.
4. Nhấn nút **Triển khai (Deploy)** → **Tùy chọn triển khai mới (New deployment)**.
5. Nhấn biểu tượng bánh răng chọn loại **Ứng dụng web (Web app)**:
   - **Thực thi dưới dạng (Execute as):** `Tôi (Me)`
   - **Ai có quyền truy cập (Who has access):** `Bất kỳ ai (Anyone)`
6. Nhấn **Triển khai (Deploy)** → cấp quyền truy cập Google Sheets cho script (nếu hiện cảnh báo *Google hasn't verified this app*, chọn **Advanced / Nâng cao** → **Go to ... (unsafe)** → **Allow / Cho phép**).
7. Sao chép **URL ứng dụng web** (có dạng `https://script.google.com/macros/s/AKfycb.../exec`).

### Bước 2: Gắn URL vào `js/config.js`

Mở file `js/config.js` và dán URL vừa copy vào `APPS_SCRIPT_URL`:

```js
APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycb.../exec',
```

*(Mẹo: Bạn cũng có thể nhấn nút **Kết nối** ngay trên góc phải trang web để dán và bấm **Kiểm tra kết nối** trước khi lưu vào `js/config.js`.)*

### Bước 3: Đưa lên GitHub Pages

1. Tạo một repository mới trên GitHub (ví dụ `HeThongNhapMBL`).
2. Push toàn bộ thư mục dự án lên nhánh `main`:
   ```bash
   git init
   git add .
   git commit -m "Khoi tao he thong nhap thong tin sinh vien"
   git branch -M main
   git remote add origin https://github.com/<TEN_GITHUB>/<TEN_REPO>.git
   git push -u origin main
   ```
3. Trên GitHub, vào **Settings** → **Pages** → mục **Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` / `/ (root)` → nhấn **Save**.
4. Sau 1–2 phút, truy cập trang web tại `https://<TEN_GITHUB>.github.io/<TEN_REPO>/`.

---

## Cách thêm Loại dữ liệu thứ 3 sau này

1. Trong `apps-script/Code.gs`, bỏ comment mục `loai_3` trong `CONFIG.FORM_SHEETS` và điền ID Google Sheet thứ 3, sau đó **Deploy → Manage deployments → Edit (bút chì) → New version → Deploy** (URL Web App vẫn giữ nguyên).
2. Trong `js/config.js`, bỏ comment mục `loai_3` trong `FORM_TYPES` và điền tên hiển thị + link Google Sheet thứ 3 rồi push lên GitHub.
