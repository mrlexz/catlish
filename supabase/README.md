# DB chung của Catlish

App vẫn học được khi mất mạng: mỗi máy giữ một bản riêng và đồng bộ 5 phút một lần. DB chung chạy trên [Supabase](https://supabase.com).

## Cài đặt lần đầu

1. Tạo project trên Supabase. Chọn vùng gần Việt Nam, ví dụ Singapore.
2. Mở **SQL Editor**, chạy lần lượt từng file trong [`migrations`](migrations/) theo thứ tự tên, mỗi file một lần.
3. Cho phép email của mọi người, vẫn trong SQL Editor. Ghi chữ thường; có thể là cả tên miền hoặc từng địa chỉ:

   ```sql
   insert into private.allowed values ('congty.vn'), ('cong.tac.vien@gmail.com');
   ```

4. **Authentication, Hooks:** bật "Before User Created", chọn Postgres, schema `private`, hàm `before_user_created`. Nhờ vậy người ngoài không khiến Supabase gửi mail được.
5. **Authentication, Emails, SMTP Settings:** nhập hộp mail dùng để gửi mã, ví dụ một Gmail riêng với mật khẩu ứng dụng. Bắt buộc, vì mail có sẵn của Supabase chỉ gửi cho người trong nhóm quản trị, 2 mail mỗi giờ. Sau đó xem lại giới hạn số mail mỗi giờ trong **Rate Limits**.
6. **Authentication, Emails, Templates** (chỉ sửa được sau khi có SMTP): app cần mã chứ không cần link. Sửa cả hai mẫu "Confirm signup" và "Magic Link", nội dung ví dụ:

   ```html
   <p>Mã đăng nhập Catlish của bạn: <strong>{{ .Token }}</strong></p>
   ```

7. **Project Settings, API Keys:** chép địa chỉ project và khóa **publishable** (`sb_publishable_…`) vào `src-tauri/cloud.json`, rồi build lại app. Khóa này công khai được. Không bao giờ đưa khóa `sb_secret_…` vào app hay repo.

   ```json
   { "url": "https://abcd.supabase.co", "key": "sb_publishable_…" }
   ```

8. Người quản lý đầu tiên đăng nhập trong app một lần, rồi chạy:

   ```sql
   insert into private.admins select id from auth.users where email = 'quan.ly@congty.vn';
   ```

Từ đó, người quản lý thêm hoặc xóa người dùng, cấp quyền quản lý và sửa bộ từ công ty ngay trong app, ở mục **Quản lý** trên màn hình chính.

Khi `cloud.json` để trống, app chạy như trước và không hiện phần tài khoản.

## Khi có người nghỉ việc

Xóa họ trong mục **Quản lý** của app. Họ bị khóa ngay và biến khỏi bảng xếp hạng, còn kết quả học vẫn được giữ, phòng khi thêm lại. Muốn xóa hẳn kết quả học thì xóa người đó trong Supabase, **Authentication, Users**.

Nếu cho phép cả tên miền thì không xóa riêng từng người được. Họ hết đăng nhập mới được khi email công ty bị khóa.

## Ai thấy gì

- Mỗi người chỉ lấy được tiến độ của mình. Bảng xếp hạng chỉ hiện tên, số từ và chuỗi ngày học của người đã chọn tham gia.
- Người quản lý trong app thấy email, tên hiển thị và ai đã đăng nhập, không thấy kết quả học.
- Người quản trị project Supabase đọc được toàn bộ dữ liệu. Nên báo trước cho mọi người.

## Thử trên máy

Cần Postgres 17, không cần Supabase. Hai lệnh này dùng một Postgres tạm rồi xóa đi:

```bash
supabase/tests/run.sh
```

```bash
supabase/tests/run-app.sh
```
