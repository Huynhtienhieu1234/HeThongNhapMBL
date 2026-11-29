/**
 * CẤU HÌNH HỆ THỐNG NHẬP THÔNG TIN SINH VIÊN
 * ------------------------------------------
 * Sau khi deploy file apps-script/Code.gs lên Google Apps Script,
 * hãy dán URL Web App vào biến APPS_SCRIPT_URL bên dưới.
 */

window.APP_CONFIG = {
  // URL Web App của Google Apps Script
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbwgxGKuKQdCz4TZT7T_fsrLZD3Cyb4T-E5_s5Bj36aaIfKSWh6YIv5MwtARIP1qDlwp3A/exec',

  // Thông tin hiển thị đầu trang
  SITE_TITLE: 'Hệ Thống Nhập Thông Tin Sinh Viên',
  SITE_SUBTITLE: 'Đào Tạo Từ Xa — Tra cứu tự động theo MSSV & đồng bộ Google Sheets',
  // Đường dẫn file logo (thay bằng 'assets/logo.png' hoặc link ảnh logo trường của bạn)
  LOGO_URL: 'assets/logo.svg',

  // Link tham khảo Sheet nguồn sinh viên (chỉ để hiển thị/quản trị)
  STUDENT_SHEET_URL:
    'https://docs.google.com/spreadsheets/d/1u9G7ld0Muiirn18rJlTqNwRuelv3USagCqm0Aw1ZyvY/edit?usp=sharing',

  // Danh sách các loại dữ liệu / biểu mẫu
  // Lưu ý: `key` phải khớp chính xác với key trong CONFIG.FORM_SHEETS ở apps-script/Code.gs
  FORM_TYPES: [
    {
      key: 'mien_chuan_dau_ra',
      title: 'Xét Miễn chuẩn đầu ra',
      shortTitle: 'Miễn chuẩn đầu ra',
      sheetTitle: 'Danh Sách Thông Tin Miễn Môn',
      description: 'Đăng ký thông tin xét miễn môn / miễn chuẩn đầu ra.',
      sheetUrl:
        'https://docs.google.com/spreadsheets/d/1VgrLaRaOd5Kn4FtQ97KnlAKmaIBqx3woS6rLX64MfRc/edit?usp=sharing',
      badge: 'Loại 1',
      icon: 'award',
    },
    {
      key: 'don_de_nghi_hoc',
      title: 'Đơn đề nghị học',
      shortTitle: 'Đơn đề nghị học',
      sheetTitle: 'Danh Sách Đơn Đề Nghị Học',
      description: 'Tiếp nhận thông tin sinh viên nộp đơn đề nghị học.',
      sheetUrl:
        'https://docs.google.com/spreadsheets/d/1ZHx5Ldj9W1pXWTxFBR1X0pwfNHMzId5i98M4s6VliFc/edit?usp=sharing',
      badge: 'Loại 2',
      icon: 'file-text',
    },
    // --- MẪU LOẠI DỮ LIỆU THỨ 3 (bỏ comment khi đã có link Google Sheet) ---
    // {
    //   key: 'loai_3',
    //   title: 'Loại dữ liệu thứ 3',
    //   shortTitle: 'Loại 3',
    //   sheetTitle: 'Tên Sheet Loại 3',
    //   description: 'Mô tả ngắn cho loại dữ liệu thứ 3.',
    //   sheetUrl: 'https://docs.google.com/spreadsheets/d/DIEN_ID_VAO_DAY/edit?usp=sharing',
    //   badge: 'Loại 3',
    //   icon: 'folder',
    // },
  ],
};
