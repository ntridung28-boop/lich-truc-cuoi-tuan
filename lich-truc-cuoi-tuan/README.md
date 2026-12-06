# Quản Lý Lịch Trực Cuối Tuần (36 Sinh Viên)

Ứng dụng web gọn nhẹ (HTML5 + Tailwind CSS + Vanilla JS) kết nối trực tiếp với **Google Sheets** thông qua **Google Apps Script Web App API**.

## Cấu trúc thư mục

```text
lich-truc-cuoi-tuan/
├── index.html     # Giao diện chính (Mobile-first & Desktop)
├── style.css      # CSS tùy chỉnh hiệu ứng tab, modal, toast
├── app.js         # Logic gọi API Google Apps Script & lưu URL vào localStorage
├── Code.gs        # Mã nguồn Backend dán vào Google Apps Script của Google Sheets
├── .gitignore     # Bỏ qua file rác hệ thống khi push Git
└── README.md      # Hướng dẫn triển khai
```

---

## Bước 1: Đẩy mã nguồn lên GitHub

### Cách A: Kéo thả trực tiếp trên trình duyệt (Nhanh nhất, không cần cài Git)
1. Truy cập [github.com/new](https://github.com/new), đặt tên repository là `lich-truc-cuoi-tuan` → bấm **Create repository**.
2. Ở màn hình tiếp theo, bấm link **uploading an existing file**.
3. Mở thư mục dự án trên máy, chọn toàn bộ các file (`index.html`, `style.css`, `app.js`, `Code.gs`, `README.md`) rồi kéo thả vào trình duyệt.
4. Bấm **Commit changes** là xong!

### Cách B: Dùng dòng lệnh Git (nếu máy đã cài Git)
Mở Terminal / PowerShell tại thư mục dự án và chạy (thay `TEN_GITHUB` bằng tài khoản của bạn):

```bash
git init -b main
git add .
git commit -m "Khoi tao ung dung quan ly lich truc cuoi tuan"
git remote add origin https://github.com/TEN_GITHUB/lich-truc-cuoi-tuan.git
git push -u origin main
```

---

## Bước 2: Triển khai lên Vercel (lấy link cố định dùng trên điện thoại)

1. Truy cập [vercel.com](https://vercel.com) và đăng nhập bằng tài khoản **GitHub**.
2. Chọn **Add New... → Project**.
3. Tìm repository `lich-truc-cuoi-tuan` vừa đẩy lên → bấm **Import**.
4. Giữ nguyên toàn bộ cấu hình mặc định (*Framework Preset: Other*, không cần lệnh Build) → bấm **Deploy**.
5. Sau khoảng 15–30 giây, Vercel sẽ cấp một đường link cố định dạng:
   `https://lich-truc-cuoi-tuan.vercel.app`
6. Mở link này trên điện thoại hoặc máy tính → bấm **Cấu hình API** → dán URL Web App Google Apps Script (`.../exec`) → bấm **Lưu & Kết nối**.

> **Mẹo dùng trên điện thoại:** Mở link Vercel bằng Safari (iPhone) hoặc Chrome (Android) → chọn **Thêm vào màn hình chính (Add to Home Screen)** để dùng như một ứng dụng thực thụ.

---

## (Tùy chọn) Triển khai bằng GitHub Pages

Nếu bạn muốn dùng trực tiếp GitHub Pages thay cho Vercel:
1. Vào repository trên GitHub → chọn tab **Settings** → mục **Pages** (cột bên trái).
2. Ở phần **Build and deployment**, chọn *Source*: `Deploy from a branch`, *Branch*: `main` và thư mục `/ (root)` → bấm **Save**.
3. Chờ 1–2 phút, trang web sẽ hoạt động tại `https://TEN_GITHUB.github.io/lich-truc-cuoi-tuan/`.
