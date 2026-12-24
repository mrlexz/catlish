# Phát hành bản mới

App chỉ cài bản cập nhật được ký bằng khóa trong `~/.catlish/update.key`. Khóa này chỉ nằm trên máy người phát hành, không đưa lên GitHub. **Sao lưu nó ở nơi an toàn:** mất khóa thì các app đã cài không cập nhật bằng nút được nữa, mọi người phải tải và cài tay. Lộ khóa thì người khác có thể ký bản giả.

1. Tăng `version` trong `src-tauri/Cargo.toml`, push, chờ GitHub Actions chạy xong.
2. Chạy, với file ghi chú phát hành viết sẵn:

   ```bash
   release/release.sh ghi-chu.md
   ```

Script build bản Mac, lấy bản Windows mà GitHub Actions đã thử cho đúng commit này, ký cả hai, tạo `latest.json` rồi tạo bản phát hành **nháp**. Xem lại bản nháp, bấm **Publish** thì các app đang dùng mới thấy bản mới.
