# HƯỚNG DẪN ĐƯA CHATBOT LÊN VẬN HÀNH THỰC TẾ 24/7 CHO FANPAGE Á CHÂU

Hệ thống đã được cấu hình sẵn 2 phần để chạy thực tế 24/24 cho **100% khách hàng thật** trên Facebook mà **không cần bật máy tính cá nhân** và **không cần chờ Facebook xét duyệt giấy tờ App**.

---

## PHẦN 1: Đưa bộ não AI lên Server Online 24/7 (Miễn phí với Render.com)

1. Đăng ký tài khoản miễn phí tại **https://github.com** và tạo 1 kho chứa mới (New Repository, chọn **Private** để bảo mật, đặt tên `chatbot-fanpage-achau`).
2. Đẩy code từ thư mục `ChatBOTGemini` lên GitHub (tôi đã khởi tạo sẵn Git và chặn toàn bộ khóa bí mật không bị lộ lên GitHub).
3. Đăng nhập **https://render.com** bằng tài khoản GitHub vừa tạo:
   - Bấm **New +** -> chọn **Web Service** -> chọn kho `chatbot-fanpage-achau`.
   - Mục **Build Command**: `npm install`
   - Mục **Start Command**: `node src/server.js`
   - Mục **Instance Type**: Chọn **Free** (Miễn phí) hoặc **Starter ($7/tháng - chạy liên tục không ngủ)**.
   - Kéo xuống mục **Environment Variables**, bấm **Add Environment Variable** điền 4 dòng sau:
     - `GEMINI_API_KEY`: *(Mã AIza... trên Google AI Studio của bạn)*
     - `GEMINI_MODEL`: `gemini-3-flash-preview`
     - `GOOGLE_SHEETS_WEBHOOK_URL`: *(Đường dẫn `https://script.google.com/macros/s/.../exec` của file Google Sheet Á Châu)*
     - `ADMIN_PASSWORD`: *(Đặt 1 mật khẩu tùy ý, ví dụ `achau2026` để chỉ mình bạn mở xem được bảng web quản lý)*
   - Bấm **Deploy Web Service**. Chờ 2 phút Render sẽ cấp cho bạn đường dẫn cố định mãi mãi, ví dụ:
     `https://chatbot-fanpage-achau.onrender.com`

*(Mẹo giữ gói Free trên Render thức 24/24 không ngủ: Vào https://cron-job.org tạo tài khoản miễn phí, đặt lịch gọi vào `https://chatbot-fanpage-achau.onrender.com/health` mỗi 10 phút/lần là server thức 24/7 miễn phí 100%!).*

---

## PHẦN 2: Gắn lên Fanpage Á Châu thật qua Fchat.vn hoặc Botcake.io (Chạy ngay cho mọi khách lạ)

Vì **Fchat.vn** và **Botcake.io (Pancake)** đã có sẵn chứng nhận đối tác của Meta, 100% khách lạ bình luận và nhắn tin đều nhận được phản hồi ngay lập tức!

### Cách A: Dùng Fchat.vn (Có gói Miễn phí trọn đời, cài cực nhanh 3 phút)
1. Đăng nhập **https://fchat.vn** bằng Facebook quản trị Fanpage Á Châu -> bấm **Kết nối Fanpage** chọn Fanpage thật của bạn.
2. **Cài tự động trả lời Inbox bằng AI Gemini:**
   - Vào menu **Tin nhắn mặc định (Default Answer)** -> xóa nội dung mẫu, bấm thêm đối tượng **`Json API`**:
     - Phương thức: **`POST`**
     - URL: `https://chatbot-fanpage-achau.onrender.com/api/partner-webhook?format=fchat`
     - Trong ô tham số gửi đi (Body JSON), chọn truyền các biến của Fchat:
       ```json
       {
         "sender_id": "{{psid}}",
         "sender_name": "{{full_name}}",
         "text": "{{user_message}}",
         "source": "inbox"
       }
       ```
     - Bấm **Lưu** và gạt nút **Bật** Tin nhắn mặc định! (Từ giây này mọi tin nhắn khách gửi vào Inbox sẽ do Gemini AI trả lời thành 1-2 nhịp chat tự nhiên và tự ghi thẳng vào Google Sheet theo từng tháng!).
3. **Cài tự động Tag tên trả lời Comment & Nhắn riêng vào Inbox:**
   - Trong Fchat vào mục **Tự động trả lời bình luận (Auto Reply Comment)**:
     - **Trả lời bình luận công khai**: Bật lên và điền đúng câu mẫu (bấm chèn biến Tag tên khách của Fchat):
       `Dạ, anh {{tag_user}} kiểm tra phần tin nhắn chờ giúp em nhé ạ.`
     - **Nhắn tin riêng vào Inbox khi khách bình luận**: Chọn chuyển hướng sang 1 Block có gắn **`Json API` (`POST`)**:
       - URL: `https://chatbot-fanpage-achau.onrender.com/api/partner-webhook?format=fchat`
       - Body JSON:
         ```json
         {
           "sender_id": "{{psid}}",
           "sender_name": "{{full_name}}",
           "text": "{{last_comment}}",
           "source": "comment"
         }
         ```
     - Như vậy vừa **tag xanh tên khách thật dưới bình luận**, vừa **nhắn tin riêng đúng tên phụ tùng khách vừa comment**, vừa **tự động ghi dòng mới lên Google Sheet `Tháng MM/YYYY`**!

---

### Cách B: Nếu công ty bạn đang dùng Pancake / Botcake.io
1. Đăng nhập **https://botcake.io** -> kết nối Fanpage Á Châu.
2. Vào **Flows (Luồng tin nhắn)** -> mở **Default Reply (Trả lời mặc định)**:
   - Thêm hành động **HTTP Request (`POST`)** tới: `https://chatbot-fanpage-achau.onrender.com/api/partner-webhook`
   - Body JSON:
     ```json
     {
       "sender_id": "{{psid}}",
       "sender_name": "{{full_name}}",
       "text": "{{last_input_text}}",
       "source": "inbox"
     }
     ```
   - Phần **Response Mapping (Lưu kết quả trả về vào biến Custom Field)**:
     - `$.reply_1` -> lưu vào biến `ai_tin_1`
     - `$.reply_2` -> lưu vào biến `ai_tin_2`
   - Nối sang khối **Gửi tin nhắn**: hiển thị `{{ai_tin_1}}`, sau đó thêm điều kiện nếu `ai_tin_2` không rỗng thì trễ 1 giây gửi tiếp `{{ai_tin_2}}`.
3. Ở mục **Công cụ tăng trưởng -> Bình luận bài viết (Comment Keyword / All Posts)** của Botcake:
   - Bật **Trả lời bình luận**: `Dạ, anh @[Tên khách] kiểm tra phần tin nhắn chờ giúp em nhé ạ.`
   - Bật **Nhắn tin riêng cho khách bình luận**: gọi Flow có HTTP Request ở trên với `"source": "comment"` và `"text": "{{comment_text}}"`.
