# Catlish

Chú mèo dạy từ vựng tiếng Anh trên màn hình Mac. Vài lần mỗi ngày, mèo đi vào từ mép trái màn hình, vẫy tay chào rồi đưa ra một từ. Bạn trả lời "Đã nhớ" hoặc "Chưa nhớ", mèo đi tiếp và bạn quay lại công việc.

![Phòng mèo: các nút ôn tập, những ngày đã học và kệ chủ đề](docs/home.png)

## Tính năng

- **600 từ** cấp B1, B2, C1 và C2, chia theo 5 chủ đề: công việc, du lịch, công nghệ, sức khỏe, cảm xúc và quan hệ. Mỗi từ có phiên âm, nghĩa, ví dụ, cụm từ hay dùng và phát âm.
- **Ôn đúng lúc:** từ đã nhớ quay lại sau 1, 3, 7, 14 rồi 30 ngày. Từ chưa nhớ quay lại sau 2 giờ.
- **Flashcard và quiz** để ôn bất cứ lúc nào. Quiz có 4 dạng câu hỏi: chọn nghĩa, chọn từ, nghe và gõ từ.
- **Thống kê:** chuỗi ngày học, biểu đồ 30 ngày, mức độ nhớ và những từ hay quên.
- **Từ của bạn:** nhập từ file CSV.
- **Tùy chỉnh** cấp độ, chủ đề, số từ mới mỗi ngày, giờ mèo ghé, tạm dừng và tự mở khi bật máy.

![Trang thống kê](docs/stats.png)

## Cài đặt

Cần máy Mac chip Apple (M1 trở lên) và macOS 13 trở lên.

1. Tải file `.dmg` ở [trang phát hành](https://github.com/mrlexz/catlish/releases/latest), mở ra và kéo Catlish vào Applications.
2. Mở Catlish. App chưa được Apple xác nhận nên macOS sẽ chặn lần đầu.
3. Vào Cài đặt hệ thống, mục Quyền riêng tư và bảo mật, kéo xuống và bấm "Vẫn mở".

Catlish nằm trên thanh menu, không hiện ở Dock. Đóng cửa sổ thì mèo vẫn ghé theo giờ; muốn tắt hẳn, chọn "Thoát Catlish" ở biểu tượng trên thanh menu.

## Nhập từ của bạn

Tạo bảng trong Excel, Numbers hoặc Google Sheets rồi lưu thành CSV (trong Excel, chọn "CSV UTF-8"). Chỉ bắt buộc có từ và nghĩa.

```csv
Từ,Nghĩa,Ví dụ,Phiên âm,Cụm từ
tidy,gọn gàng,Her desk is always tidy.,/ˈtaɪ.di/,keep something tidy
break the ice,phá vỡ sự ngượng ngùng
```

Trong app, bấm cuốn sổ "Từ của bạn" trên kệ và chọn file. Bạn được xem trước khi thêm.

## Dữ liệu của bạn

Tiến độ học chỉ lưu trên máy, trong `~/Library/Application Support/com.catlish.desktop/catlish.db`. App không có tài khoản và không gửi dữ liệu đi đâu.

## Dành cho người phát triển

Catlish viết bằng Rust với [Tauri 2](https://tauri.app), giao diện là HTML, CSS và JavaScript thuần. Cần có Rust, Node.js (để chạy Tauri CLI) và Xcode Command Line Tools.

Tạo app và file `.dmg` trong `src-tauri/target/release/bundle/`:

```bash
npx @tauri-apps/cli@2 build
```

Chạy test:

```bash
cargo test --manifest-path src-tauri/Cargo.toml
```

| Thư mục | Nội dung |
|---|---|
| `src-tauri/src/study.rs`, `study/` | Chọn từ, lịch ôn, quiz, thống kê, nhập CSV |
| `src-tauri/src/overlay.rs` | Lớp trong suốt cho mèo đi trên màn hình |
| `src-tauri/data/` | Danh sách từ, mỗi cấp một file |
| `ui/` | Giao diện; mèo được vẽ và chuyển động trong `cat.js` |
| `preview/` | Trang xem thử các động tác của mèo trong trình duyệt |

## Nguồn từ vựng

Cấp độ B1–C1 được đối chiếu với Oxford 3000 và Oxford 5000. Cấp C2 dựa trên [Octanove Vocabulary Profile](https://github.com/openlanguageprofiles/olp-en-cefrj) (CC BY-SA 4.0). Nghĩa, ví dụ và cụm từ được soạn riêng cho Catlish. Dự án này không liên kết với Oxford University Press hay Octanove Labs.
