# Video Auto Design — CapCut Auto Studio & Windows Offline App

Ứng dụng sản xuất video dự thi hàng loạt từ thư mục project CapCut mẫu trên Windows 10/11, hỗ trợ tách nền theo vùng bảo vệ chuyển động, đồng bộ khung hình CFR không giật lag và chạy Offline hoàn toàn.

## 1. Xem bản Web trên GitHub Pages
Repository đã được cấu hình sẵn `base: './'`, `public/.nojekyll`, `404.html` và GitHub Actions (`.github/workflows/deploy-and-release.yml`).

1. Mở tab **Settings → Pages** trên repository GitHub của bạn.
2. Ở mục **Source**, chọn **GitHub Actions**.
3. Sau khi workflow `Deploy Web to GitHub Pages & Build Windows EXE Release` chạy xong, mở đường dẫn `https://<ten-tai-khoan>.github.io/<ten-repo>/` để dùng trực tiếp toàn bộ giao diện Web.

## 2. Tải file cài đặt Windows (.exe) từ GitHub Releases
Workflow trên tự động biên dịch bộ cài chuẩn **NSIS (`VideoAutoDesign-Setup.exe`)** tích hợp sẵn:
- Toàn bộ giao diện Web Offline (`dist/`)
- Node.js v22 Portable & FFmpeg Essentials (GPU NVENC/QSV/AMF + CPU)
- Trình điều khiển `bebros-windows-bridge.mjs` tự khởi động ngầm và tự kết nối với trình duyệt.

Mở mục **Releases** ở cột phải trang GitHub repo (hoặc nhập `owner/repo` vào tab **App Windows & Bridge** trong ứng dụng) để tải trực tiếp `VideoAutoDesign-Setup.exe`.
