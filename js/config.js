/**
 * CẤU HÌNH HỆ THỐNG NHẬP THÔNG TIN SINH VIÊN (KẾT NỐI TRỰC TIẾP FILE EXCEL DB/)
 * -----------------------------------------------------------------------------
 * - Kho dữ liệu sinh viên: DB\DS DuLieuSinhVien.xls
 * - File nhận kết quả 1:   DB\Danh Sách Thông Tin Miễn Môn .xlsx
 * - File nhận kết quả 2:   DB\Danh Sách Đăng Ký Học Lại.xlsx
 */

window.APP_CONFIG = {
  SITE_TITLE: 'Hệ Thống Nhập Thông Tin Sinh Viên',
  SITE_SUBTITLE: 'Đào Tạo Từ Xa — Đọc/Ghi trực tiếp kho Excel nội bộ (0ms)',
  LOGO_URL: 'assets/logo.svg',

  // Đường dẫn file kho sinh viên hiển thị tham khảo
  STUDENT_DB_LABEL: 'DB\\DS DuLieuSinhVien.xls',

  // Danh sách các loại dữ liệu / biểu mẫu
  // Cột Excel: STT | MSSV | Họ và Tên | SĐT | Lớp | Ngành | Ngày nhập | Tình trạng hồ sơ
  FORM_TYPES: [
    {
      key: 'mien_chuan_dau_ra',
      title: 'Xét Miễn chuẩn đầu ra',
      shortTitle: 'Miễn chuẩn đầu ra',
      fileLabel: 'DB\\Danh Sách Thông Tin Miễn Môn .xlsx',
      description: 'Ghi trực tiếp vào file DB\\Danh Sách Thông Tin Miễn Môn .xlsx',
      badge: 'Loại 1',
    },
    {
      key: 'don_de_nghi_hoc',
      title: 'Đơn đề nghị học',
      shortTitle: 'Đơn đề nghị học',
      fileLabel: 'DB\\Danh Sách Đăng Ký Học Lại.xlsx',
      description: 'Ghi trực tiếp vào file DB\\Danh Sách Đăng Ký Học Lại.xlsx',
      badge: 'Loại 2',
    },
  ],
};
