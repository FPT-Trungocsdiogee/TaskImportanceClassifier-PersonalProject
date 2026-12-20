# Ma trận Eisenhower

**👉 Trải nghiệm ngay: <https://taskimportanceclassifier.ai.studio/>**

App phân loại công việc theo ma trận Eisenhower:

- **Khẩn cấp**: còn ≤ 48 giờ đến deadline (chỉnh được trong Cài đặt). Việc quá hạn luôn là khẩn cấp.
- **Quan trọng**: điểm người dùng tự chấm từ **-10 đến 10**, lớn hơn 0 là quan trọng (ngưỡng chỉnh được).

| | Khẩn cấp | Chưa khẩn cấp |
|---|---|---|
| **Quan trọng** | Làm ngay | Lên lịch |
| **Ít quan trọng** | Giao việc | Loại bỏ |

App tự phân loại lại mỗi 30 giây, nên một việc ở "Lên lịch" sẽ tự chuyển sang "Làm ngay" khi deadline đến gần.
Tích hết checklist (hoặc bấm "Hoàn thành") thì việc chuyển xuống mục "Đã hoàn thành".
Dữ liệu lưu trong trình duyệt (localStorage).

## Nhắc nhở sang Samsung Calendar qua tài khoản Google

Khi app đã có Client ID (xem bước 1 bên dưới), người dùng bấm **Đăng nhập Google** (góc trên hoặc trong Cài đặt)
và chọn tài khoản. App kiểm tra tài khoản có
Google Calendar ghi được không:

- **Có:** hiện danh sách lịch để chọn (mặc định là lịch chính), từ đó gửi nhắc nhở vào lịch đã chọn.
- **Không** (ví dụ tài khoản công ty bị tắt dịch vụ Lịch): báo lỗi và đề nghị đổi tài khoản khác.

Lần sau mở app, tài khoản được nhớ lại. Phiên đăng nhập Google kéo dài 1 giờ; hết hạn thì lần gửi lịch kế tiếp sẽ
mở nhanh cửa sổ Google với tài khoản đã chọn sẵn.

Mỗi công việc được gửi lên **Google Calendar** thành một sự kiện tại thời điểm deadline, kèm các mốc nhắc nhở:

- lúc việc chuyển sang nhóm khẩn cấp (mặc định 48 giờ trước hạn),
- việc quan trọng: thêm 1 ngày, 3 giờ, 30 phút trước và đúng lúc đến hạn,
- việc ít quan trọng: thêm 1 giờ trước và đúng lúc đến hạn.

Sửa công việc hoặc tích checklist thì sự kiện được cập nhật; hoàn thành thì sự kiện đổi thành ✅ và bỏ nhắc nhở;
xoá công việc thì xoá luôn sự kiện. Đổi sang lịch khác thì các sự kiện đã gửi được chuyển sang lịch mới.
Samsung Calendar đồng bộ tài khoản Google nên nhắc nhở hiện trên điện thoại.

Nút **📅 Gửi tất cả lên lịch** trên thanh trên cùng (hiện sau khi đăng nhập) gửi mọi công việc chưa hoàn thành lên
Google Calendar trong một lần bấm, đồng thời cập nhật các sự kiện đã thay đổi. Việc đã có trên lịch được cập nhật,
không tạo bản trùng. Nút hiện tiến độ (ví dụ "Đang gửi 2/5…") và báo việc nào chưa gửi được.

Chưa đăng nhập thì nút 📅 trên mỗi thẻ mở link "Thêm vào Google Calendar" thay thế; cách này không cần đăng nhập nhưng
chỉ dùng nhắc nhở mặc định của lịch.

### Không cần đăng nhập: nút "📥 Tải .ics"

Mỗi thẻ công việc có nút **📥 Tải .ics** tải về một file lịch chứa sự kiện deadline và **đủ các mốc nhắc** như trên.
Cách này không cần Client ID hay đăng nhập Google, nên ai dùng app cũng được.

Nút **📥 Tải tất cả .ics** trên thanh trên cùng gộp **mọi công việc chưa hoàn thành** vào một file, tên dạng
`ma-tran-eisenhower-2026-12-20.ics`. Mở một lần là Samsung Calendar nhập tất cả.

- **Trên điện thoại Samsung:** bấm nút, mở file vừa tải (từ thông báo tải xuống hoặc app *Tệp của bạn*), chọn
  **Samsung Calendar**, chọn lịch muốn lưu (lịch của tài khoản Google hoặc lịch trên máy) rồi bấm **Lưu**.
- **Trên máy tính:** mở file bằng Outlook/Apple Calendar, hoặc vào Google Calendar → Cài đặt → *Nhập và xuất* để nhập.

Hạn chế: sự kiện không tự cập nhật khi bạn sửa công việc. Hãy tải và mở lại file; mỗi công việc dùng một mã sự kiện
cố định nên phần lớn ứng dụng lịch sẽ cập nhật sự kiện cũ, nhưng một số ứng dụng có thể tạo bản trùng, khi đó hãy xoá
bản cũ trên lịch.

### 1. Tạo OAuth Client ID (một lần, bản hiện tại đã thiết lập sẵn)

Google bắt buộc mọi app web muốn đăng nhập bằng tài khoản Google phải có một Client ID. Việc này chỉ làm một lần;
người dùng cuối không phải nhập gì.

1. Vào <https://console.cloud.google.com>, tạo project mới.
2. **APIs & Services → Library**, bật **Google Calendar API**.
3. **APIs & Services → OAuth consent screen**: chọn *External*, điền tên app. Thêm các scope
   `.../auth/calendar.events` và `.../auth/calendar.calendarlist.readonly`.
   Khi còn ở chế độ **Testing**, thêm email của từng người dùng vào **Test users** (tối đa 100 người).
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**, loại **Web application**.
   Trong **Authorized JavaScript origins**, thêm địa chỉ app sau khi deploy (bản hiện tại: `https://taskimportanceclassifier.ai.studio`)
   và `http://localhost:3000` nếu chạy trên máy.
5. Dán Client ID (dạng `...apps.googleusercontent.com`) vào [`config.ts`](config.ts):
   `export const GOOGLE_CLIENT_ID = '...';`
   Để trống thì app ẩn toàn bộ phần đăng nhập Google; các nút tải file .ics vẫn dùng được.

Ở chế độ Testing, Google hiện cảnh báo "app chưa được xác minh": bấm *Tiếp tục*. Muốn mọi tài khoản Google đều đăng nhập
được mà không có cảnh báo, cần gửi app cho Google xác minh (Publish app) vì quyền Lịch là quyền nhạy cảm.

### 2. Bật đồng bộ trên điện thoại Samsung

1. **Cài đặt → Tài khoản và sao lưu → Quản lý tài khoản →** chọn đúng tài khoản Google đã đăng nhập trong app
   **→ Đồng bộ tài khoản**, bật **Lịch**.
2. Mở **Samsung Calendar → ☰ → Quản lý lịch**, bật hiển thị lịch của tài khoản Google đó.

## Deploy lên Google AI Studio

Mã nguồn theo cấu trúc app của AI Studio Build (`index.html`, `index.tsx`, `App.tsx`, `metadata.json`, React + TypeScript, Tailwind qua CDN), không cần Gemini API key.

1. Mở <https://aistudio.google.com>, vào **Build**, tạo app mới.
2. Trong tab **Code**, tạo các file và thư mục giống hệt thư mục này (bỏ qua `node_modules`, `dist`, `package-lock.json`, các file `utils/*.test.ts`) rồi dán nội dung vào.
   Nếu tài khoản của bạn có tuỳ chọn tải lên file zip hoặc nối GitHub, dùng cách đó sẽ nhanh hơn.
3. Bấm **Deploy** (Deploy app → Cloud Run). AI Studio trả về địa chỉ của app (bản hiện tại: <https://taskimportanceclassifier.ai.studio/>).
4. Thêm địa chỉ đó vào **Authorized JavaScript origins** của OAuth Client ID (bước 1.4 ở trên).

Lưu ý: cửa sổ xem trước bên trong AI Studio chạy trong iframe với địa chỉ tạm, nên đăng nhập Google ở đó thường không chạy.
Hãy đăng nhập Google trên bản đã deploy.

## Chạy trên máy

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # kiểm tra logic phân loại
```
