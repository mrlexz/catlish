# Catlish

Anh Hồ dạy từ vựng tiếng Anh trên màn hình máy tính, cho Mac và Windows. Vài lần mỗi ngày, anh đi vào từ mép trái màn hình, vẫy tay chào rồi đưa ra một từ. Bạn trả lời "Đã nhớ" hoặc "Chưa nhớ", anh đi tiếp và bạn quay lại công việc. Thích mèo hơn thì đổi sang mèo trong Cài đặt.

**[Tải Catlish cho Mac hoặc Windows](https://github.com/mrlexz/catlish/releases/latest)**

![Phòng Anh Hồ: các nút ôn tập, những ngày đã học và kệ chủ đề](docs/home.png)

## Tính năng

- **900 từ** đủ 6 cấp từ A1 đến C2, chia theo 5 chủ đề: công việc, du lịch, công nghệ, sức khỏe, cảm xúc và quan hệ. Mỗi từ có phiên âm, nghĩa, ví dụ, cụm từ hay dùng và phát âm.
- **Ôn đúng lúc:** từ đã nhớ quay lại sau 1, 3, 7, 14 rồi 30 ngày. Từ chưa nhớ quay lại sau 2 giờ.
- **Flashcard và quiz** để ôn bất cứ lúc nào. Quiz có 4 dạng câu hỏi: chọn nghĩa, chọn từ, nghe và gõ từ.
- **Thống kê:** chuỗi ngày học, biểu đồ 30 ngày, mức độ nhớ và những từ hay quên.
- **Từ của bạn:** nhập từ file CSV.
- **Chọn người dạy:** Anh Hồ (mặc định) hoặc mèo. Anh Hồ có ba mức khó tính, đổi tên được và biết nhận xét khi bạn nhớ, quên hay bấm "Để sau".
- **Dùng chung trong công ty** (không bắt buộc): học tiếp trên máy khác, bộ từ của công ty và bảng xếp hạng tuần. Xem [bên dưới](#dùng-chung-trong-công-ty).
- **Tùy chỉnh** cấp độ, chủ đề, số từ mới mỗi ngày, giờ ghé, tạm dừng và tự mở khi bật máy.

![Trang thống kê](docs/stats.png)

## Cài đặt

### Mac

Cần máy Mac chip Apple (M1 trở lên) và macOS 13 trở lên.

1. Tải file `.dmg` ở [trang phát hành](https://github.com/mrlexz/catlish/releases/latest), mở ra và kéo Catlish vào Applications.
2. Mở Catlish. App chưa được Apple xác nhận nên macOS sẽ chặn lần đầu.
3. Vào Cài đặt hệ thống, mục Quyền riêng tư và bảo mật, kéo xuống và bấm "Vẫn mở".

### Windows

Cần Windows 10 hoặc 11 bản 64-bit.

1. Tải file `Catlish_…_x64-setup.exe` ở [trang phát hành](https://github.com/mrlexz/catlish/releases/latest) rồi chạy. App chưa có chữ ký số nên Windows có thể cảnh báo; bấm "More info" rồi "Run anyway".
2. Để nghe phát âm, máy cần giọng đọc tiếng Anh. Nếu thiếu, thêm trong Settings, mục Time & language, Speech.

### Sau khi cài

Catlish nằm trên thanh menu của Mac hoặc khay hệ thống của Windows, không hiện ở Dock hay thanh taskbar khi đã đóng cửa sổ. Đóng cửa sổ thì Anh Hồ vẫn ghé theo giờ; muốn tắt hẳn, chọn "Thoát Catlish" ở biểu tượng Catlish ở đó.

## Dùng chung trong công ty

Phần này không bắt buộc. Không đăng nhập thì app vẫn dạy và nhắc ôn như bình thường.

### Đăng nhập

1. Nhờ người quản lý thêm email của bạn. Email cá nhân cũng được.
2. Mở Cài đặt, nhập email ở mục "Tài khoản công ty" rồi bấm "Gửi mã".
3. Nhập mã trong email. Không thấy thì xem thư rác.
4. Đặt tên hiển thị, và bật "Tham gia bảng xếp hạng" nếu muốn.

App đồng bộ 5 phút một lần. Mất mạng vẫn học được, có mạng lại thì app gửi lên sau. Cài đặt và "Từ của bạn" chỉ nằm trên từng máy.

### Bảng xếp hạng

Xếp theo số từ trả lời đúng từ thứ Hai. Chỉ người đã chọn tham gia mới có tên trong bảng.

![Bảng xếp hạng tuần, với dữ liệu mẫu](docs/board.png)

### Dành cho người quản lý

Mục "Quản lý" ở màn hình chính chỉ hiện với người có quyền. Ở đó bạn có thể:

- thêm người bằng cách dán một hoặc nhiều email
- xóa người; họ bị khóa ngay, còn kết quả học được giữ phòng khi thêm lại
- cho người khác cùng quản lý, sau khi họ đã đăng nhập một lần
- sửa bộ từ của công ty bằng file CSV; app của mọi người đổi theo sau vài phút

![Trang quản lý người dùng, với dữ liệu mẫu](docs/people.png)

Muốn tự dựng DB cho công ty khác, xem [hướng dẫn cài DB chung](supabase/README.md).

## Nhập từ của bạn

Tạo bảng trong Excel, Numbers hoặc Google Sheets rồi lưu thành CSV (trong Excel, chọn "CSV UTF-8"). Chỉ bắt buộc có từ và nghĩa.

```csv
Từ,Nghĩa,Ví dụ,Phiên âm,Cụm từ
tidy,gọn gàng,Her desk is always tidy.,/ˈtaɪ.di/,keep something tidy
break the ice,phá vỡ sự ngượng ngùng
```

Trong app, bấm cuốn sổ "Từ của bạn" trên kệ và chọn file. Bạn được xem trước khi thêm.

## Cập nhật

Từ bản 0.5.0, mỗi ngày một lần app hỏi GitHub xem có bản mới không. Nếu có, màn hình chính hiện nút **Cập nhật**: bấm một lần, app tự tải, cài rồi mở lại. Từ đã học vẫn được giữ. Muốn kiểm tra ngay thì vào **Cài đặt → Phiên bản**.

Bản 0.4.1 trở về trước chưa có nút này, cần tải bản mới và cài tay một lần.

## Dữ liệu của bạn

Tiến độ học lưu trên máy, trong `~/Library/Application Support/com.catlish.desktop/` (Mac) hoặc `%APPDATA%\com.catlish.desktop\` (Windows). Nếu không đăng nhập, app không gửi dữ liệu học đi đâu; nó chỉ hỏi GitHub xem có bản mới không.

Khi đăng nhập, app gửi lên DB chung các từ bạn đã học, câu trả lời đúng hay sai và giờ trả lời. Đồng nghiệp chỉ thấy tên, số từ và chuỗi ngày học của bạn, nếu bạn tham gia bảng xếp hạng. Người quản lý trong app thấy thêm email và bạn đã đăng nhập hay chưa, không thấy kết quả học. Người quản trị DB đọc được toàn bộ dữ liệu trên đó.

## Dành cho người phát triển

Catlish viết bằng Rust với [Tauri 2](https://tauri.app), giao diện là HTML, CSS và JavaScript thuần. Cần có Rust, Node.js (để chạy Tauri CLI), cùng Xcode Command Line Tools trên Mac hoặc Visual Studio Build Tools trên Windows.

Tạo bản cài cho hệ điều hành đang dùng, trong `src-tauri/target/release/bundle/`:

```bash
npx @tauri-apps/cli@2 build
```

Chạy test:

```bash
cargo test --manifest-path src-tauri/Cargo.toml
```

Test DB chung trên một Postgres tạm (cần Postgres 17, không cần Supabase):

```bash
supabase/tests/run.sh
```

```bash
supabase/tests/run-app.sh
```

Mỗi lần push, GitHub Actions build bản Windows rồi cài, dùng thử và cập nhật thử từ một bản cũ trên máy ảo Windows.

| Thư mục | Nội dung |
|---|---|
| `src-tauri/src/study.rs`, `study/` | Chọn từ, lịch ôn, quiz, thống kê, nhập CSV |
| `src-tauri/src/overlay/`, `login/` | Lớp trong suốt trên màn hình và tự mở khi bật máy, riêng cho từng hệ điều hành |
| `src-tauri/data/` | Danh sách từ, mỗi cấp một file |
| `ui/` | Giao diện; mèo được vẽ và chuyển động trong `cat.js`, sếp trong `boss.js` |
| `release/` | Phát hành bản mới |
| `.github/` | Build và thử bản Windows trên GitHub Actions |
| `src-tauri/src/cloud.rs`, `supabase/` | Đăng nhập, đồng bộ và DB chung |
| `docs/` | Ảnh trong trang này |
| `preview/` | Trang xem thử các động tác của mèo và sếp trong trình duyệt |

## Nguồn từ vựng

Cấp độ A1–C1 được đối chiếu với Oxford 3000 và Oxford 5000. Cấp C2 dựa trên [Octanove Vocabulary Profile](https://github.com/openlanguageprofiles/olp-en-cefrj) (CC BY-SA 4.0). Nghĩa, ví dụ và cụm từ được soạn riêng cho Catlish. Dự án này không liên kết với Oxford University Press hay Octanove Labs.
