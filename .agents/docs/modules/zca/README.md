---
metadata:
  agent-artifact:
    id: docs-module-zca
    type: documentation
    depends_on:
      - .agents/knowledge/modules/zca/README.md
      - apps/api/src/zca/zca.service.ts
      - apps/api/src/zca/zca-connection-supervisor.ts
      - apps/api/src/zca/zca-connection-alert.service.ts
      - apps/api/src/zca/zca.controller.ts
      - apps/api/src/zca/listen-announcement.service.ts
      - apps/web/src/modules/zca/presentation/components/thread-config/listen-started-dialog.tsx
      - apps/api/src/zca/zca-bot-feature.service.ts
      - apps/api/src/zca/thread-config.service.ts
      - apps/api/src/zca/group-event-dispatcher.service.ts
      - apps/api/src/zca/strategies/welcome-group-event.strategy.ts
      - apps/api/src/zca/pending-image/pending-image-dispatcher.service.ts
      - apps/api/src/database/entities/zca-thread-config.entity.ts
      - .agents/docs/modules/zca/chat-memory.md
      - .agents/docs/modules/zca/member-access.md
      - .agents/docs/modules/zca/directory-cache.md
      - apps/api/src/zca/zca-directory-cache.ts
      - apps/api/src/zca/text/text-tool.definitions.ts
      - apps/api/src/zca/text/strategies/ask-clarification-tool.strategy.ts
      - apps/api/src/google/google-resources.controller.ts
      - apps/api/src/dashboard-auth/dashboard-user.ts
      - apps/web/src/modules/zca/view/zca-screen.tsx
      - apps/web/src/modules/zca/presentation/components/zca-admin-only-notice.tsx
      - apps/web/src/modules/zca/view/thread-config-screen.tsx
      - apps/web/src/modules/zca/view/sync-media-modal.tsx
      - apps/web/src/modules/zca/model/chat-rows.ts
      - apps/web/src/modules/zca/api/zca-api.ts
      - apps/web/src/modules/zca/presentation/components/chat-table-row.tsx
      - apps/web/src/modules/zca/presentation/components/chat-list-row.tsx
      - apps/web/src/modules/zca/presentation/components/chat-row-parts.tsx
---

# Module ZCA (Zalo Client Account)

Tài liệu này ánh xạ trực tiếp với tri thức canonical [`README.md`](../../../knowledge/modules/zca/README.md).

Module `apps/api/src/zca` và `apps/web/src/modules/zca` kết nối một tài khoản Zalo cá nhân qua `zca-js` (WebSocket), điều phối sự kiện tin nhắn/reaction/nhóm, lưu cấu hình bot cho từng cuộc trò chuyện, sao lưu media lên Google Drive/Photos, và chứa trang quản trị **Zalo & Người dùng**.

## 1. Chức Năng Chính Backend (`apps/api/src/zca`)

- **Kết nối & phiên đăng nhập (`ZcaService`)**:
  - Đăng nhập bằng mã QR từ dashboard, từ chat (`/zalo-login`, `/zca-login`, `/zlogin`; đăng xuất `/zalo-logout`, `/zca-logout`, `/zlogout`) hoặc bằng CLI `npm run zca:login --workspace @zalobot/api`.
  - Phiên được lưu ở **hai nơi**: file `.zca-session.json` trong thư mục `DATA_DIR` (mặc định `./data`, tính từ thư mục chạy; `npm run zca:login` dùng cùng mặc định) và Redis key `zca:session`. Khi khởi động, server đọc file trước, không có thì đọc Redis rồi ghi lại ra file. Nhờ vậy restart server hay đổi container (mất file) vẫn giữ được phiên. Đăng xuất xoá cả hai.
  - **Tự đăng nhập khi khởi động không cần cờ**: có phiên đã lưu hoặc có `ZCA_IMEI` + `ZCA_COOKIE` thì server tự đăng nhập; không có gì thì chỉ ghi log và chờ quét QR. Cờ `ZCA_AUTO_LOGIN` cũ đã bỏ vì khôi phục phiên vốn luôn chạy, cờ chỉ làm server gọi đăng nhập cả khi không có gì để đăng nhập rồi báo lỗi.
  - Ghi nhớ cặp `msgId -> cliMsgId` (bộ nhớ tối đa 5.000 cặp, đầy thì bỏ cặp cũ nhất vì mọi tin của mọi kênh đều nạp vào; Redis `zca:msg:cli:<msgId>` 24 giờ là bản bền) để lệnh thu hồi `undo(payload, threadId)` gửi đúng `cliMsgId`, tránh lỗi `"Lỗi không xác định"` của Zalo. Log mức `log` khi nhận tin chỉ ghi kênh, người gửi, loại tin; nội dung tin và payload thô chỉ ghi ở mức `debug` (production tắt). Với tin chữ bot tự gửi, Zalo chỉ trả `msgId`, còn `cliMsgId` chính là `clientId` zca-js tạo bằng `Date.now()` ngay lúc gửi. Wrapper `api.sendMessage` bắt giá trị này bằng `captureClientId` (`zca-client-id.util.ts`) rồi lưu cache, nên thẻ xác nhận thu hồi được cả khi không ai thả cảm xúc (hết hạn, gõ `yes/cancel <mã>`). Trước đây bot chỉ biết `cliMsgId` của thẻ khi có người thả cảm xúc vào thẻ, nên thẻ hết hạn vẫn báo "Hết hạn, chưa lưu" mà thẻ vẫn nằm đó. Cách bắt này dựa vào zca-js 2.2.0; nâng cấp zca-js thì phải kiểm tra lại (test `zca.service.spec.ts`). Thu hồi bị Zalo từ chối thì `undoMessage` ghi log và trả `false`, không còn xoá tin chỉ ở phía bot (cách đó che mất lỗi).
  - Lấy danh sách nhóm/bạn bè (`getAvailableThreads`) từ bản lưu Redis 7 ngày, chỉ gọi Zalo khi chưa có bản lưu, bản lưu đã cũ, hoặc admin bấm làm mới (xem [Cache danh bạ Zalo](directory-cache.md)), và đồng bộ trạng thái lắng nghe sang `ThreadConfigService`.
- **Xử lý tin nhắn & reaction (`ZcaBotFeatureService`)**: xem mục 1a và 1c.
- **Cấu hình theo kênh (`ThreadConfigService`, entity `ZcaThreadConfigEntity`, bảng `zca_thread_configs`)**: đọc theo thứ tự bộ nhớ → Redis `zca:thread_config:<id>` (24 giờ) → DB. Danh sách thread đang lắng nghe lưu ở Redis `zca:listened_threads`.
- **Xác nhận thao tác (`TransactionConfirmationService`)**: mã `yes/cancel/edit <mã>`, thả tim/phẫn nộ, thu hồi thẻ chờ.
- **Ảnh chờ xử lý (`pending-image/`)**: `ImageBatchHandler` gom ảnh trong 1 giây rồi hỏi "1 tạo bill / 2 lưu ảnh"; ảnh được giữ 5 phút (bộ nhớ + Redis `pending:image:user:<userId>`). **Từ khi chuyển sang "chỉ làm khi được gọi", ZCA không còn mở menu này cho ảnh không kèm chữ** (ảnh đó chỉ được lưu, xem mục 1a), nên không phát sinh ảnh chờ mới từ ZCA. Dispatcher vẫn trả lời nếu còn ảnh chờ, chuyển câu trả lời tới một trong ba strategy:
  - `1` hoặc `tạo bill [ghi chú]` → OCR + AI ghi giao dịch.
  - `2` hoặc `lưu drive/ảnh/photo` → tải lên Drive và Google Photos.
  - `hủy`, `cancel`, `bỏ qua`, `không`… → huỷ.
- **Sự kiện nhóm**: `GroupEventDispatcher` có sẵn `WelcomeGroupEventStrategy`. Khi bật `ZCA_ENABLE_WELCOME=true`, bot chào thành viên mới vào nhóm ("Chào mừng @tên đến với nhóm!"), kèm ảnh `ZCA_WELCOME_IMAGE_PATH` (mặc định `./welcome.jpg`) nếu file tồn tại.
- **Webhook API (`ZcaWebhookController`)**: Cung cấp endpoint `POST /api/webhooks/send` cho hệ thống bên ngoài gọi gửi tin nhắn Zalo tới cá nhân hoặc nhóm, bảo vệ bằng `WebhookApiKeyGuard` (`WEBHOOK_API_KEY`; để trống = tắt, trả 404), tối đa 30 lần gửi/phút; kèm `GET /api/webhooks/targets` trả bạn bè và nhóm có avatar để bên tích hợp chọn `targetId` (10 lần/phút), và `GET /api/webhooks/status` cho biết bot gửi được chưa và còn bao nhiêu lượt gọi (60 lần/phút); thêm chặn spam theo IP: 120 request/phút, sai key 10 lần thì khoá IP 15 phút. Xem [Webhook API gửi tin nhắn Zalo](webhook.md).

### Các trường cấu hình của một kênh

`financeDigest` (hằng tuần, hằng tháng, mặc định tắt): bot tự gửi tóm tắt tài chính vào kênh. Lý do mặc định tắt và lịch gửi ở `global/finance-domain.md`.

| Nhóm cấu hình | Trường | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| Chung | `isListened` | tắt | Bot có nhận tin từ kênh này không |
| Tương tác trực tiếp | `enabled` | tắt | Mở phần cấu hình tương tác trực tiếp trên dashboard; việc định tuyến tin nhắn không phụ thuộc cờ này |
| | `triggerPrefixes` | rỗng | Danh sách tiền tố gọi bot trong nhóm, ví dụ `!`, `bot:`. Không phân biệt hoa thường, không chứa dấu cách, 1–20 ký tự, tối đa 10 cái |
| | `allowAiChat` | tắt | Cho phép trò chuyện tự do ở L1: bot trả lời cả câu hỏi ngoài tài chính/lịch (gọi LLM thêm một lần không kèm tool). Tắt thì bot im lặng với tin không gọi tool |
| | `allowSelf` | tắt | Xử lý cả tin do chính tài khoản bot gửi |
| Sao lưu media | `enabled` + `uploadImages/Videos/Files/Audios` | tắt hết | Tự sao lưu theo từng loại (L3) |
| | `notifyInThread` | tắt | Gửi link Drive/Photos vào nhóm sau khi sao lưu |
| | `customFolder` | `zalobot/<tên nhóm>` nếu biết tên | Thư mục Drive tuỳ chỉnh |
| | `fileSuffix` | `_<tên hoặc id>` | Hậu tố tên file |
| | `photosAlbum` | rỗng | Tên album Google Photos tuỳ chỉnh |
| Quy tắc xác nhận | `allowReactions` | tắt | Cho phép duyệt/huỷ bằng ❤️/😡 |
| | `requiredHearts` | nhóm `5`, cá nhân `1` | Số tim cần để duyệt |
| | `timeoutMinutes` | `5` | Thời hạn thẻ chờ |
| Trí nhớ hội thoại | `chatMemory.enabled`, `readImageText`, `learnPeople` | tắt, bật, bật | Nhớ lâu dài (tìm theo từ khoá và theo ý nghĩa, model chạy trên máy chủ) và đọc chữ trong ảnh; `learnPeople` không còn tác dụng; Ghi nhớ không cần công tắc và chỉ quản lý trong chat ([chi tiết](chat-memory.md)) |
| Ai được gọi bot (chỉ nhóm) | `memberAccess.mode` / `memberIds` | `granted-users` / trống | Cấp quyền gọi bot trong riêng nhóm này, cộng thêm vào quyền toàn cục: không ai thêm, mọi thành viên, hoặc thành viên được chọn ([chi tiết](member-access.md)) |
| Lưu trữ | `driveFolderId/Url/Path`, `photosAlbumId/Url/Title` | trống | Link cũ tới **thư mục gốc** Drive và album Photos của kênh. Dashboard giờ liệt kê từ bảng lịch sử `channel_storage_links` (xem [Lưu trữ media theo kênh](channel-storage.md)) |

Lưu ý:
- Bật lắng nghe một kênh đang tắt tương tác trực tiếp thì hệ thống tự bật `directInteraction.enabled` kèm `allowAiChat` (giữ nguyên danh sách tiền tố).
- **Báo khi bắt đầu lắng nghe** (anh Đạt chốt 17/11/2026, để sau này nhìn vào là nhớ bot đang làm gì). Mỗi khi một kênh chuyển từ chưa nghe sang nghe, dù bật ở trang cấu hình, công tắc trên bảng `/zca` hay chọn nhiều kênh:
  - **Bot nhắn một tin vào cuộc trò chuyện**, gồm: bot đã bắt đầu nghe; cách gọi bot (chat riêng thì nhắn thẳng, nhóm thì tag bot hoặc dùng tiền tố); trí nhớ **đang bật** (lưu nguyên văn từ bây giờ, nhớ theo ý nghĩa sau khoảng 20 giây, `/sync`, đọc chữ trong ảnh nếu bật, chỉ trong kênh này, thu hồi là quên) hoặc **đang tắt** (không lưu gì, bật ở đâu); cách dặn "@bot nhớ là …" và "@bot quên vụ … đi". Tin này là kiểu `system` nên không vào trí nhớ. Cùng kênh bật lại trong 10 phút thì không nhắn lần nữa. ZCA chưa đăng nhập thì chỉ ghi log.
  - **Trang cấu hình kênh hiện hộp thoại** "✅ Bot đã bắt đầu lắng nghe" ngay sau khi bấm Lưu, tóm tắt các ý trên theo đúng cấu hình vừa lưu, có nút "Đã hiểu". Bật từ bảng `/zca` thì không có hộp thoại, nhưng tin nhắn Zalo vẫn được gửi.
  - Chọn nhiều kênh một lúc trên `/zca` thì mỗi kênh mới nghe nhận một tin.
  - Code: `ThreadConfigService.onListenStarted` (phát hiện chuyển trạng thái trong `updateConfig`), `ListenAnnouncementService` + `buildListenAnnouncement` (`apps/api/src/zca/listen-announcement*.ts`), `ListenStartedDialog` + `listenStartedSections` (web).
- **Dữ liệu cũ**: kênh lưu từ trước có thể còn một chuỗi `triggerPrefix` đơn. Hệ thống tự gộp nó vào `triggerPrefixes` mỗi khi đọc (DB, Redis, file JSON cũ) và bỏ khoá cũ ở lần lưu sau. Trường `requireMention` không còn: nhóm luôn phải @mention hoặc dùng tiền tố.
- **Đã gỡ bỏ**: hai cấu hình "Thu chi thụ động" (`expenseTracking`) và "Lịch thụ động" (`calendarExtraction`). Migration `1724800000000-DropZcaPassiveTrackingColumns` xoá hai cột này và xoá `requireMention` khỏi `direct_interaction`. Migration không khôi phục được giá trị cũ khi chạy `down`.

## 1.1. Tự Kết Nối Lại Khi Mất Kết Nối

Bot gửi tin qua HTTP nhưng nhận tin qua WebSocket, nên có lúc **vẫn đăng nhập, vẫn gửi được nhắc, mà không nghe được tin nào**. Vì vậy `isLoggedIn` không cho biết bot có khoẻ hay không; cần xem `getConnectionStatus()`.

| Trạng thái | Nghĩa | Bot làm gì | Admin cần làm |
| --- | --- | --- | --- |
| `connected` | Đang nghe tin | Không | Không |
| `reconnecting` | Vừa rớt | Thử lại sau 5 giây, 30 giây, 2 phút, rồi 5 phút; sau 2 lần thì đăng nhập lại từ phiên đã lưu | Chờ, quá 5 phút sẽ có tin báo |
| `replaced` | Tài khoản bot đăng nhập nơi khác (mã đóng 3000/3003) | Báo ngay, 30 phút thử lại một lần để không tranh phiên | Kiểm tra ai đang dùng tài khoản |
| `session_expired` | Đăng nhập lại thất bại 3 lần | 30 phút thử lại một lần | Quét lại mã QR ở `/zca` |
| `logged_out` | Chưa đăng nhập hoặc chủ động đăng xuất | Không tự nối lại | Không |

Vì sao làm như vậy:

- **Báo sau 5 phút**: tránh làm phiền với các lần rớt ngắn. Mỗi lần mất kết nối chỉ báo một lần, và báo thêm một lần khi kết nối lại.
- **Coi là ổn định sau 60 giây**: nếu socket vừa nối đã rớt, thời gian chờ vẫn tăng dần thay vì thử lại liên tục.
- **`/health` luôn trả 200**: nếu trả lỗi, Coolify sẽ khởi động lại container và admin mất luôn dashboard để quét QR. Hệ thống giám sát đọc trường `zca` trong kết quả.

- **Chỉ kết nối hiện hành mới được xử lý sự kiện**: mỗi lần đăng nhập (QR, phiên đã lưu, tự nối lại) đều đi qua `replaceApi`, hàm này tắt kết nối của phiên trước. Đăng xuất luôn tắt kết nối, kể cả khi socket đang trong lúc nối lại. Sự kiện (tin nhắn, reaction, sự kiện nhóm…) đến từ kết nối cũ bị bỏ qua. Lý do: sự cố 16/11/2026, sau một lần đăng xuất, socket cũ vẫn nhận tin; bot gọi AI và Google nhưng mọi câu trả lời đều lỗi "ZCA is not logged in", còn `/zca` báo chưa đăng nhập. Gặp lại triệu chứng này thì quét QR đăng nhập lại.

Hạn chế: tin nhắn gửi trong lúc mất kết nối không được xử lý bù. Khi phiên hỏng, bot không nhắn Zalo được nên chỉ có cảnh báo ở trang `/zca`, chưa có kênh báo ngoài.

## 1a. Luồng Xử Lý Tin Nhắn (L1 / L3)

Nguyên tắc phân vai: **module Users quyết định AI được tương tác với bot**, còn **cấu hình thread quyết định bot làm GÌ trong thread đó**.

Mọi tin nhắn đi qua hai cổng chung **theo đúng thứ tự**:
1. Lấy cấu hình (`getConfig` kèm loại kênh từ zca-js) và kiểm tra `isListened`. Kênh không lắng nghe thì bỏ qua ngay.
2. Quy tắc tin của chính bot: tin `isSelf` bị bỏ qua trừ khi bật `allowSelf` hoặc `ZCA_SELF_LISTEN`; tin do chính backend gửi đi luôn bị bỏ qua.

Sau đó tin nhắn rơi vào một trong các luồng:

| Luồng | Khi nào | Kiểm tra quyền user | Bot làm gì |
|---|---|---|---|
| **Thao tác chờ duyệt** | `yes/cancel/edit <mã>`, trả lời ảnh đang chờ | `yes`/`cancel`/thả tim: xác nhận tập thể, ai trong nhóm cũng được. `edit`: chỉ chủ yêu cầu, tài khoản bot hoặc user đã cấp quyền | `edit` chỉ được gọi lại đúng loại thao tác cũ |

**Lệnh chờ duyệt có tag bot**: người dùng trong nhóm hay gõ kèm tag, ví dụ `@Đen edit 125 …` hoặc `@bot yes 123`. Trước khi khớp lệnh, hệ thống gỡ tag **của bot**. Cách gỡ ưu tiên dựa trên dữ liệu mention Zalo gửi kèm (uid bot, vị trí, độ dài), vì tên hiển thị của bot trong nhóm ("Đen") có thể khác `botName` cấu hình; sau đó mới gỡ các bí danh `@bot`. Tag người khác được giữ nguyên để tin thường không bị hiểu nhầm thành lệnh. Trước đây tag đứng đầu làm lệnh `edit` không khớp, nên bot coi cả câu là yêu cầu mới và tạo thêm một thẻ chờ (ví dụ sự kiện có tiêu đề "Edit 125 …").
| **L3 – Media thụ động** | Ảnh/video/file/voice, thread bật `mediaBackup` và bật loại tương ứng | Không kiểm tra — kho Drive là của cả nhóm | Sao lưu lên Drive và album Photos của nhóm, chống trùng bằng Redis `zca:synced_media:<threadId>`; không OCR, không gọi AI |
| **L1 – Gọi trực tiếp** | **Nhóm**: có `@bot`/tên bot, mention bot, hoặc tin bắt đầu bằng một tiền tố của kênh (không phân biệt hoa thường). **Chat riêng 1-1**: mọi tin có chữ. Ảnh/video không kèm chữ không bao giờ tính là gọi bot | Kiểm tra **một lần** ngay sau khi biết tin có gọi bot: tài khoản bot được miễn → bootstrap admin → `GrantAccessGuard` kèm quyền theo kênh từ `ThreadAccessService` (báo từ chối, ghi nhận user chờ duyệt) → cooldown có thông báo ([Quyền tương tác theo kênh](member-access.md)) | Dùng toàn bộ tool, trò chuyện tự do theo `allowAiChat` |
| **Không gọi bot** | Mọi trường hợp còn lại: tin nhóm không mention/tiền tố, media không kèm chữ | Không kiểm tra | **Bỏ qua hoàn toàn**: không gọi AI, không trả lời |

**Vì sao bot chỉ làm khi được gọi?** Trước đây có luồng "L2 – văn bản thụ động": nhóm bật thu chi hoặc lịch thì **mọi** tin chữ của người đã được cấp quyền đều được gửi cho AI để dò xem có khoản chi hay lịch hẹn không. Hệ quả:
- Tốn request: mỗi tin "ok", "haha", "chờ xíu" cũng là một lần gọi Gemini, dù gần như không bao giờ ra tool nào. Nhóm sôi nổi có thể chạm giới hạn rate limit, khiến cả lệnh `@bot` thật cũng lỗi.
- Ghi nhầm: người dùng kể chuyện ("chủ nhật rồi mua đồ bơi 300k") mà không định ghi sổ, bot vẫn tạo thẻ xác nhận.

Giờ nguyên tắc là **người dùng chủ động gọi thì bot mới làm việc**. Ngoại lệ duy nhất là chat riêng 1-1 với tài khoản bot (nhắn riêng cho bot đã là gọi bot).

**Ảnh và video ở L1**:
- **Trả lời trích dẫn (quote) một ảnh/video kèm `@bot`**: nếu câu lệnh là yêu cầu lưu (ví dụ "@bot lưu ảnh này lên drive") thì tải lên Drive/Photos; nếu không thì **bắt buộc OCR ảnh** để làm ngữ cảnh rồi mới chuyển cho AI. Ví dụ quote ảnh thực đơn quán rồi gõ "@bot tạo lịch hẹn chiều nay" → AI đọc được tên quán, địa chỉ trong ảnh để điền vào sự kiện.
  - **Vì sao cần lấy URL kỹ**: với ảnh được quote, Zalo không để link ảnh ở cấp ngoài mà nhét trong chuỗi JSON lồng `attach.params.hd`. Trước đây hệ thống chỉ đọc `href` nên bỏ sót ảnh, tin nhắn rơi về luồng text thường và AI tạo sự kiện trống thông tin. Nay `extractQuotedImageUrl` đọc `params.hd` trước, rồi mới tới `href`, `thumb`…; nếu vẫn không thấy link thì log `warn` để dễ truy vết.
  - **Prompt trung tính**: văn bản OCR được gửi kèm nhãn "có thể sai chính tả", không còn gọi là "hoá đơn", nên AI tự chọn tool phù hợp (thu chi, lịch, task, nhắc việc). OCR cắt tối đa 2.000 ký tự. Nếu OCR không đọc được chữ, bot vẫn gửi yêu cầu kèm ghi chú "ảnh không đọc được chữ". Nếu người dùng chỉ tag bot mà không dặn gì, mặc định là "Ghi nhận hóa đơn này".
  - **Kiểm tra log**: mỗi lần chạy có dòng `Quoted image in thread … -> OCR N chars`. Nội dung OCR chỉ in ở mức DEBUG để tránh lộ dữ liệu.
- **Gửi ảnh kèm chú thích có `@bot`**: tách y như trên (lưu, hoặc OCR bắt buộc làm ngữ cảnh). Hai luồng dùng chung `prepareImageOcrContext`; ảnh vẫn được lưu vào Drive như bill để link không chết khi CDN Zalo hết hạn.
- **Ảnh không kèm chữ (nhóm lẫn chat 1-1)**: chỉ sao lưu L3 nếu kênh bật `mediaBackup` + lưu ảnh; không OCR, không hỏi menu. Kênh tắt sao lưu thì ảnh bị bỏ qua.
- **Muốn bot đọc ảnh đã gửi**: reply (quote) ảnh đó và @mention bot hoặc dùng tiền tố (chat 1-1 thì chỉ cần nhắn chữ khi reply). Bot OCR ảnh được quote rồi ghép với nội dung tin để làm nhiệm vụ tiếp theo (luồng quote ở trên).
- **Video có `@bot`**: tải lên Drive/Photos và trả lời tóm tắt.
- Mọi tin của kênh đang lắng nghe được đệm lại (200 tin gần nhất, Redis `zca:buffered_msgs:<threadId>`, 7 ngày) để dùng khi API lịch sử của Zalo không khả dụng.

**Bộ tool đầy đủ ở L1** (`ZALO_TOOL_DEFINITIONS`, gọi qua `LlmService`) gồm 18 tool: `MANAGE_DEBT`, `RECORD_TRANSACTION`, `DELETE_TRANSACTION`, `SET_REMINDER`, `GET_REPORT`, `CREATE_CALENDAR_EVENT`, `LIST_CALENDAR_EVENTS`, `DELETE_CALENDAR_EVENT`, `CREATE_TASK`, `LIST_TASKS`, `COMPLETE_TASK`, `LOGIN_GOOGLE`, `CREATE_PLACE`, `GET_STORAGE_LINKS`, `SEARCH_CHAT_HISTORY`, `REMEMBER_NOTE`, `FORGET_MEMORY`, `ASK_CLARIFICATION`. `SEARCH_CHAT_HISTORY` tra lại chuyện cũ trong chính kênh đang hỏi; `REMEMBER_NOTE`/`FORGET_MEMORY` thêm hoặc quên Ghi nhớ qua thẻ xác nhận, xem [Trí nhớ hội thoại](chat-memory.md).

**Bot hỏi lại khi thiếu thông tin (`ASK_CLARIFICATION`).** Khi một phần yêu cầu thiếu thông tin bắt buộc mà AI không suy ra được (nhờ nhắc sinh nhật mà không nói ngày, hoặc nói ngày âm lịch), AI gọi tool này với một câu hỏi ngắn, đồng thời vẫn gọi tool cho phần đã đủ. Ví dụ "mỗi dịp 14/2, 8/3, 20/10 và sinh nhật nhắc mua hoa" ⇒ một thẻ xác nhận lời nhắc hằng năm, rồi tin "Sinh nhật ngày nào để mình nhắc?".
- Câu hỏi luôn được gửi **sau** các thẻ xác nhận, kể cả ở kênh tắt `allowAiChat` (vì đây là tool, không phải trò chuyện tự do). Câu hỏi rỗng thì không gửi, dài quá 500 ký tự thì bị cắt.
- Vì sao phải là tool: chữ AI trả về ở lượt đầu bị bỏ khi có tool call; còn nếu AI chỉ trả chữ thì bot gọi lại lượt trò chuyện không tool (lượt này không biết ngữ cảnh tool) hoặc im lặng khi tắt `allowAiChat`. Nên dặn AI "hãy hỏi lại" trong prompt không bao giờ tới được người dùng.
- Luồng ảnh hoá đơn không dùng tool này: nếu AI gọi nó ở đó, bot vẫn gửi câu nhắc "nhắn lại thông tin chi tiêu" như cũ.

**Vì sao `edit <mã>` bị giới hạn?** Lệnh `edit` chạy trước mọi guard. Trước đây nó còn gửi đủ tool cho AI, nên ai trong nhóm cũng có thể "sửa" một thẻ chờ thành yêu cầu khác (ví dụ lấy link Drive). Giờ:
- Người không có quyền gõ `edit` thì bị bỏ qua im lặng; thẻ chờ **không** bị thu hồi hay xoá.
- AI chỉ được gọi lại đúng tool của thao tác gốc. Muốn đổi sang loại thao tác khác thì `cancel <mã>` rồi nhắn lại.
- Thao tác không ứng với tool (ví dụ cấm user) không chỉnh sửa được; bot sẽ hướng dẫn hủy và tạo lại.

**Cách đặt tiền tố trên dashboard**: bấm **Cấu hình** ở dòng của kênh để mở trang cấu hình (`/zca/thread?id=…`) → mục "Tương tác Bot trực tiếp" → ô "Tiền tố gọi bot nhanh". Gõ tiền tố rồi nhấn Enter (hoặc dấu phẩy, hoặc nút "Thêm"); bấm × để xoá. Ô báo lỗi ngay nếu tiền tố có dấu cách, quá 20 ký tự, trùng (không phân biệt hoa thường) hoặc đã đủ 10 cái. Nếu đặt tiền tố `/`, trang cấu hình cảnh báo vì `/dashboard` sẽ bị cắt thành `dashboard`. Khi tin khớp nhiều tiền tố, tiền tố dài nhất được ưu tiên (`bot:` thắng `b`). Logic kiểm tra dùng chung giữa API và web nằm trong `packages/contracts` (`validateTriggerPrefix`, `normalizeTriggerPrefixes`, `findTriggerPrefix`).

## 1b. Nhận Biết Nhóm Hay Cá Nhân

- ID nhóm của ZCA là chuỗi số thuần, trông giống hệt UID người dùng. Chỉ ID cũ của Bot API mới có tiền tố `g-` / `group_`. Vì thế **không được** đoán loại kênh bằng tiền tố hay độ dài ID.
- Dùng `ThreadConfigService.isGroupThread(id)`. Hàm này đọc `threadType` đã lưu theo thứ tự memory → Redis → DB, không tạo config mới, và chỉ dùng tiền tố cũ khi không có dữ liệu nào.
- Khi lưu thông tin thư mục Drive (lệnh `/drive`, `@bot share <email>`, API share/folder-link của dashboard):
  - nhóm → chỉ lưu vào cấu hình thread;
  - cá nhân → chỉ lưu vào user.
  - Đây là nguyên nhân trước đây ID nhóm lọt vào trang Users với trạng thái "Chờ phê duyệt".
- `isGroupThread` chỉ đúng khi `threadType` được **lưu đúng**. Trước đây config mặc định được tạo mà không biết loại kênh, nên hàm `createDefaultThreadConfig` phải đoán bằng tiền tố. Kết quả là nhóm ZCA (ID số) bị lưu thành `user`. Hệ quả: `/drive` và share Drive không lưu link vào thread config, `users:cleanup-groups` bỏ sót nhóm, và đồng bộ media lịch sử từ chối nhóm. Cách sửa:
  - Nơi nào biết loại kênh từ zca-js thì truyền vào `getConfig(id, { threadType })`: `onMessage` (lấy từ `message.type`), `onReaction` (lấy từ `reaction.isGroup`), và thao tác bật/tắt lắng nghe trên dashboard. Thao tác này lấy loại kênh từ danh sách nhóm/bạn bè mà ZCA trả về. Mục dự phòng "Cuộc trò chuyện <id>" chỉ là đoán nên bị bỏ qua.
  - Nếu config đã lưu sai loại kênh, `getConfig` sẽ ghi đè bằng loại kênh mới nhận và lưu lại vào DB + Redis. Số tim xác nhận đã cấu hình được giữ nguyên.
  - Dữ liệu cũ tự được sửa: mỗi lần danh bạ được tải mới từ Zalo (không tính lần đọc từ bản lưu), hàm này chạy ngầm `reconcileThreadTypes`. Hàm chỉ sửa config đã có, không tạo config mới.
- **Vì sao không dùng migration?** Trong DB, ID nhóm và UID người dùng đều là chuỗi số, nên SQL không phân biệt được; chỉ ZCA biết ID nào là nhóm. Script `users:cleanup-groups` cũng không tự đăng nhập ZCA, vì làm vậy sẽ mở thêm một WebSocket và có thể làm rớt phiên của server.
- **Sau khi deploy:** mở trang **Zalo & Người dùng** (danh sách thread) hoặc bấm **Đồng bộ thông tin** ít nhất một lần, để các dòng `thread_type` sai được sửa. Sau đó mới chạy `npm run users:cleanup-groups --workspace @zalobot/api` (dry-run trước, rồi thêm `-- --apply`).

## 1c. Thả Tim / Phẫn Nộ & Sao Lưu Media Lịch Sử

- **Reaction** chỉ được xử lý khi kênh đang lắng nghe **và** bật `allowReactions`. Bot đọc `gMsgID`/`cMsgID` từ `rMsg` để biết reaction thuộc thẻ chờ nào. ❤️ cộng dồn tới `requiredHearts` (bot báo "❤️ x/y"), 😡 huỷ thao tác. **Chỉ reaction đặt đúng lên thẻ chờ mới được tính** (khớp `msgId` hoặc `cliMsgId` của thẻ, cùng kênh, còn hạn). Trước đây nếu không khớp, hệ thống lấy luôn thẻ chờ gần nhất của nhóm/người dùng. Hậu quả là thả tim vào một tin bất kỳ (ví dụ tin "🎉 đã xác nhận" của yêu cầu trước) lại duyệt nhầm một yêu cầu khác, rồi còn thu hồi luôn tin vừa được thả tim. Trong nhóm đông người, điều này cho phép duyệt hoặc huỷ giao dịch ngoài ý muốn, nên cơ chế fallback đã bị bỏ. Mỗi thẻ chờ chép `requiredHearts` từ cấu hình kênh lúc tạo thẻ, nên đổi cấu hình sau đó không ảnh hưởng thẻ đang mở.
- **Sao lưu media lịch sử** (`POST /api/zca/threads/:threadId/sync-media`, mở từ menu **⋯** của dòng nhóm → "Sao lưu media lịch sử" → `SyncMediaModal`):
  - Tệp đính kèm (PDF, Office, file nén và mọi đuôi khác) được nhận diện bằng `share.file` của Zalo, đồng thời giữ hỗ trợ `sharefile` cũ; không lọc theo đuôi file. Trước đây chỉ nhận `sharefile` nên mọi tài liệu thật đều bị bỏ qua.
  - Cùng quy tắc nhận diện áp dụng cho sao lưu thời gian thực và lịch sử: ảnh, GIF (`chat.gif`) và ảnh vẽ (`chat.doodle`) theo công tắc **lưu ảnh**; video theo **lưu video**; tệp theo **lưu tệp**; ghi âm theo **lưu âm thanh**. Cả hai luồng đều yêu cầu kênh bật lắng nghe và sao lưu; lựa chọn loại media khi quét lịch sử chỉ thu hẹp các loại đang bật trong cấu hình nhóm.
  - Thư mục riêng, album và hậu tố lấy từ đúng cấu hình kênh. Giữ nguyên bytes và tên gốc, chèn hậu tố đã cấu hình trước đuôi file (không thêm lặp). MIME/đuôi ảnh, video, ghi âm được nhận diện từ tên file hoặc chữ ký bytes; định dạng chưa biết vẫn được lưu dạng nhị phân, không bị bỏ qua.
  - Ưu tiên URL media gốc, kể cả URL trong `params` dạng JSON; không lưu thumbnail thay cho PDF/video/GIF/ghi âm. Thiếu URL hoặc upload Drive thất bại có log kèm kênh và tin nhắn; chỉ đánh dấu chống trùng sau khi Drive lưu thành công. Link không còn tải được và giới hạn 100 MB vẫn áp dụng.
  - Sticker, vị trí và liên kết web/Google Docs vẫn không được sao lưu thành file trên Drive.
  - Chọn khoảng thời gian (`1_month`, `2_months`, `3_months`, `6_months`, `all`) và loại media (ảnh, video, file, âm thanh). Tối đa 500 tin mỗi lần.
  - Chỉ hỗ trợ **nhóm**; chat 1-1 trả về thông báo và số đếm 0. ZCA phải đang đăng nhập.
  - Nếu API đọc lịch sử nhóm của Zalo lỗi, hệ thống dùng tin đã đệm trong Redis; không có thì trả cảnh báo `zalo_history_api_unavailable` (sao lưu thời gian thực vẫn chạy bình thường).
  - Media đã sao lưu trước đó được bỏ qua để không trùng.

## 2. Giao Diện Quản Trị Web (`apps/web/src/modules/zca`)

Trang này có tên **"Zalo & Người dùng"** (đường dẫn `/zca`). Trang **Người dùng** (`/users`) cũ đã bị xoá và gộp hẳn vào đây.

### Vì sao gộp?

Với chat 1-1, một dòng "Cá nhân" trên ZCA và một dòng trong bảng `users` là **cùng một người Zalo** (`thread.id === users.id`). Trước đây admin phải sang trang ZCA để bật lắng nghe, rồi sang trang Users để cấp quyền, và trang này không thấy trạng thái của trang kia. Bây giờ mỗi dòng có cả hai.

### Hai lớp kiểm soát (cố ý để độc lập)

| Cột | Ý nghĩa | Lưu ở đâu |
| --- | --- | --- |
| **Lắng nghe** | Bot có nhận tin nhắn từ cuộc trò chuyện này không | `zca_thread_configs.is_listened` |
| **Quyền tương tác** | Người này có được dùng tính năng của bot (thu chi, lịch, Drive…) không | `users.grant_access` và `users.role` |

Bật lắng nghe **không** tự cấp quyền, và ngược lại. Ví dụ: bật lắng nghe một nhóm 10 người, nhưng chỉ người nào đã được cấp quyền mới dùng được lệnh.

### Ba loại dòng

- **Nhóm**: chỉ có cột Lắng nghe. Quyền được cấp cho từng người, không cấp cho nhóm.
- **Cá nhân**: bạn bè ZCA. Nếu người này chưa có trong `users`, cột quyền hiện "Chưa cấp". Bấm **Cấp quyền** thì backend tự tạo bản ghi `users`.
- **Người dùng**: có trong `users` nhưng không có trong danh bạ ZCA, ví dụ ID cũ từ Zalo Bot chính thức đã bỏ (hex 20 ký tự), tài khoản `dashboard-owner` (đăng nhập bằng `DASHBOARD_LOGIN_CODE`) hoặc thành viên nhóm chưa kết bạn. Các dòng này vẫn hiện khi chưa đăng nhập ZCA, nên admin luôn duyệt được người mới.

Logic ghép dòng là hàm thuần trong `model/chat-rows.ts`, có unit test ở `chat-rows.spec.ts`. "Chờ duyệt" tương ứng `grantAccess = 0` trong DB.

### Bố cục bảng (phẳng, mỗi ô một dòng)

Bảng này phục vụ việc lướt nhanh hàng trăm dòng, nên giữ cùng phong cách vuông, trung tính với các bảng khác (ví dụ bảng công nợ):

- **Không dùng chip/pill bo tròn và emoji trong ô.** Trạng thái là chữ kèm chấm `●`/`○`; màu chỉ nằm ở chữ và chỉ khi có ý nghĩa (xanh = đang nghe/đã cấp, vàng = chờ duyệt, tím = admin).
- **Mỗi ô một dòng.** Riêng ô tên có 2 dòng: dòng 1 là tên và `(gợi nhớ)`, dòng 2 là thông tin phụ nối bằng `·` (số thành viên, tên Zalo, SĐT, `@username`, link "N người liên quan"). Chữ dài thì cắt bớt, không xuống dòng.
- **Cột "Tính năng"** tách khỏi cột Lắng nghe, chỉ ghi các tính năng đang bật: `@Bot` (nhóm) hoặc `Chat riêng` (1-1), `Nhớ`, `Sao lưu media`. Trước đây chúng là chip màu nằm dưới nút lắng nghe nên mỗi dòng cao 2–3 dòng.
- **Cột Quyền tương tác**: trạng thái và nút Cấp quyền/Thu hồi nằm cùng một dòng.
- **Cột Thao tác**: chỉ một nút chính **Cấu hình** (là link sang trang cấu hình của kênh, Cmd/Ctrl+click để mở tab mới) và menu **⋯**. Mở Google Drive, mở Google Photos, Sao lưu media lịch sử (chỉ nhóm) và **Xoá cấu hình kênh** (chỉ ở dòng "Cuộc trò chuyện <id>" mà Zalo không còn trả về, xem [Cache danh bạ Zalo](directory-cache.md)) nằm trong menu, cùng các thao tác người dùng (sửa, gộp, xem người liên quan, xoá).
- Nút trong bảng là nút vuông `h-[22px] rounded-[2px]` có viền; avatar cũng vuông (`rounded-[3px]`).

### Cách duyệt người mới

1. Người dùng nhắn bot, bot trả lời "chưa được cấp quyền" kèm User ID của họ.
2. Admin mở **Zalo & Người dùng**, bấm thẻ **Quyền tương tác** (hoặc bộ lọc **Chờ duyệt**).
3. Bấm **Cấp quyền ✓** trên dòng của người đó.

### Thành phần màn hình

- **`ZcaScreen` (`view/zca-screen.tsx`)**: header (làm mới, đăng nhập QR / đăng xuất), 4 thẻ tổng quan (kết nối, số đang lắng nghe, số chờ duyệt, tổng số dòng), thanh công cụ ("Đồng bộ thông tin" lấy tên/avatar/SĐT từ danh bạ ZCA; "+ Thêm người dùng"; link kho Drive gốc), ô nhập ID để bật lắng nghe thủ công, tìm kiếm (không dấu), sắp xếp, bộ lọc và phân trang.
- **Người không phải admin mở `/zca`** (`presentation/components/zca-admin-only-notice.tsx`): mọi API `/api/zca/*` chỉ admin gọi được. Trước đây user thường vẫn vào được trang nhưng chỉ thấy thẻ trống, danh sách rỗng, còn lỗi 403 nằm trong DevTools nên không ai hiểu chuyện gì. Giờ khi `GET /api/zca/status` trả 403, cả trang được thay bằng khung **"Trang này chỉ dành cho admin"**, có hướng dẫn nhờ admin cấp quyền hoặc đăng nhập bằng tài khoản admin, kèm link về trang tổng quan (chữ ở các key `zca.forbidden.*`). Query status, thread-configs và link Drive không retry khi gặp 403 để thông báo hiện ngay. Các lỗi khác (mạng, 500) vẫn giữ trang như cũ.
- **Trạng thái bảng nằm trên URL** (`view/use-chat-table-url-state.ts`, logic thuần ở `model/chat-table-url-state.ts` có test): ô tìm kiếm, bộ lọc, sắp xếp, trang và số mục mỗi trang được ghi vào query của `/zca` (`?q=&filter=&sort=&page=&size=`, giá trị mặc định thì bỏ). Lý do: bấm **Cấu hình** là sang trang khác, nếu không giữ thì quay lại sẽ mất bộ lọc và trang đang xem, rất phiền khi cấu hình lần lượt nhiều kênh. Giá trị lạ trên URL tự về mặc định. Đổi tìm kiếm/bộ lọc/sắp xếp/số mục thì về trang 1. Query gần nhất cũng được giữ trong `sessionStorage` để nút quay lại ở trang cấu hình mở đúng chỗ cũ.
- **Modal đăng nhập QR**: tự nạp mã QR, polling trạng thái và tự đóng khi đăng nhập thành công.
- **`ChatTableRow` (`presentation/components/chat-table-row.tsx`)**: một dòng của bảng. Bấm vào nhãn "Đang lắng nghe / Bỏ qua" để bật/tắt lắng nghe; nút Cấp quyền / Thu hồi (thu hồi Admin phải xác nhận); nút Sao lưu lịch sử (nhóm, mở `SyncMediaModal`), nút Drive và nút Cấu hình. Các nút `📁 Drive` / `📸 Photos` (cột Lắng nghe) và nút Drive (cột thao tác) mở hộp thoại `ThreadStorageLinksDialog`, liệt kê mọi thư mục Drive/album Photos kênh từng dùng qua các tài khoản Google (xem [Lưu trữ media theo kênh](channel-storage.md)).
- **Menu "⋯" (`chat-row-menu.tsx`)**: **Xem hồ sơ** (đã có Người liên quan gắn) hoặc **Tạo hồ sơ** (chưa có: tạo Người liên quan gắn với người dùng rồi mở, xem [Hồ sơ người liên quan](../contacts/README.md#hồ-sơ-người-liên-quan-contactsprofileid)), Sửa thông tin & vai trò, Gộp tài khoản trùng, Xem người liên quan đã gắn, Xoá người dùng (không áp dụng cho Admin).
- **Badge "🔗 N người liên quan"** cạnh tên người dùng: hiện khi tài khoản đang được gắn với ít nhất một Người liên quan trong danh bạ công nợ. Bấm vào để mở dialog liệt kê (xem tài liệu module users). Nhờ badge này, trang ZCA và trang Người liên quan nối được với nhau theo cả hai chiều.
- **`UserFormDialog` (`user-form-dialog.tsx`)**: thêm mới hoặc sửa tên, SĐT, vai trò của người dùng.
- **`SyncMediaModal` (`view/sync-media-modal.tsx`)**: chọn khoảng thời gian và loại media để sao lưu lịch sử nhóm.
- **Trang cấu hình kênh** `/zca/thread?id=<mã kênh>` (`app/(private)/zca/thread/page.tsx` → `view/thread-config-screen.tsx`). Trang này thay cho modal Cấu hình cũ: modal rộng 672px phải chứa 5 nhóm cấu hình xếp một cột với chữ 10–11px nên quá chật. Web build dạng static export nên không có route động `/zca/[id]`; mã kênh nằm ở `?id=`, đọc bằng `useSearchParams` trong `<Suspense>`. Mục menu "Zalo & Người dùng" vẫn sáng khi ở trang này.
  - **Tên và loại kênh** lấy từ danh sách thread (đọc từ cache Redis, không gọi Zalo). Nếu Zalo không còn trả về kênh đó thì lấy từ cấu hình đã lưu. Nếu vẫn không biết là nhóm hay chat riêng thì trang báo "Không tìm thấy" và không cho lưu, vì API lưu bắt buộc có loại kênh.
  - **Các trạng thái**: thiếu `id` hoặc không tìm thấy kênh thì hiện thông báo kèm link quay lại; đang tải thì hiện khung xương; lỗi tải thì có nút "Thử lại".
  - **Bố cục**: header có link quay lại bảng (giữ bộ lọc cũ), chữ cái đại diện, tên (dài thì cắt `…`), nhãn Nhóm/Cá nhân và ID. Màn rộng chia 2 cột: trái là Lắng nghe, Tương tác trực tiếp, Ai được gọi bot (chỉ nhóm), Quy tắc xác nhận; phải là Lưu trữ tài nguyên và Trí nhớ hội thoại. Màn dưới 1024px còn 1 cột. Thanh "Lưu cấu hình" dính ở đáy màn hình và rộng đúng bằng form, không dùng margin âm: trên desktop vùng nội dung của layout tự cuộn (`overflow-y-auto`) và không có padding, nên chỉ cần lố vài px là cả vùng main bị scroll ngang. Lưu xong vẫn ở lại trang và hiện "Đã lưu" (lỗi thì báo "Lưu thất bại").
  - **Nội dung các mục** (không đổi so với modal cũ):
    - Lắng nghe kênh.
    - Tương tác trực tiếp: bật/tắt, ghi chú quy tắc gọi bot (nhóm cần @mention/tiền tố, chat riêng thì không), cho phép trò chuyện AI, xử lý tin của chính bot, ô nhập nhiều tiền tố dạng chip (`presentation/components/trigger-prefix-input.tsx`).
    - Sao lưu media: banner thư mục Drive và album Photos (mở hộp thoại lịch sử link), chọn loại (ảnh, video, file, âm thanh), thông báo trong nhóm, thư mục Drive tuỳ chỉnh, tên album Photos, hậu tố file.
    - Quy tắc xác nhận: thả tim, số tim tối thiểu (1–50), thời gian chờ (1–60 phút).
    - Nhóm "🧠 Trí nhớ": Nhớ lâu dài (tự học, trạng thái nạp, Bot đã học) và Đọc chữ trong ảnh. Không còn mục Ghi nhớ, Nhớ đoạn chat gần đây hay ô "Số kết quả mỗi lần tra" (bỏ ngày 26/10/2026, xem [Trí nhớ hội thoại](chat-memory.md)).
    - Ai được gọi bot trong nhóm (chỉ nhóm, mục mới): chọn 1 trong 3 chế độ; chế độ "Thành viên được chọn" có danh sách thành viên lấy từ Zalo với ô tìm, bộ lọc và công tắc từng người. Xem [Quyền tương tác theo kênh](member-access.md).
  - **Cách code tổ chức** (`presentation/components/thread-config/`, mỗi file dưới khoảng 100 dòng): `ConfigSectionCard` (khung một mục có nút bật mục), `ConfigToggleRow` và `ConfigSwitch` (một component nút gạt dùng chung, có `role="switch"` và viền focus khi dùng bàn phím; thay cho 8 khối markup lặp lại trước đây), `ConfigField` (nhãn gắn với ô nhập). Logic chuyển dữ liệu form ↔ API là hàm thuần ở `model/thread-config-form.ts`, có test; ví dụ cấu hình cũ chưa có quy tắc xác nhận thì mặc định 5 tim cho nhóm, 1 tim cho chat riêng.
  - **Không tràn ngang**: khung trang cuộn dọc nên chỉ cần một phần tử rộng quá là hiện thanh cuộn ngang, nhất là khi tên hoặc ID nhóm dài trên mobile. Vì vậy tên ở header bị cắt bằng `…` (rê chuột để xem đủ); ID và nhãn thư mục/album ngắt dòng ở bất kỳ ký tự nào (`break-all`); banner Drive/Photos dùng `flex-wrap`; mỗi hàng bật/tắt cho khối chữ `min-w-0` và nút gạt `shrink-0`. Khi thêm mục mới, giữ đúng mẫu này.
  - Chưa có cảnh báo "thay đổi chưa lưu" khi rời trang (modal cũ cũng không có).

- Modal QR đăng nhập, `SyncMediaModal`, `UserFormDialog`, `ThreadStorageLinksDialog`: Dialog dùng khung `Modal` dùng chung: trên mobile là bottom-sheet, tiêu đề và nút hành động luôn nằm trên bàn phím ảo. Chi tiết xem [web-ui-direction](../../global/web-ui-direction.md#modal-trên-mobile--bàn-phím-ảo). Trên điện thoại: nút ✕ và nút ở chân cao 40px, ô nhập 40px; `SyncMediaModal` mở toàn màn hình vì nội dung dài (khoảng thời gian, loại tệp, link Drive/Photos, kết quả).

### Trên điện thoại / tablet (≤ 960px)

Bảng 7 cột phải cuộn ngang trên màn 375px và các nút 22px quá nhỏ để chạm, nên ở chế độ compact trang đổi cách hiển thị:

- **Tiêu đề trên topbar** là "Zalo & Người dùng" (`nav.zca`, khai báo trong `ROUTE_HEADER_MAP`). Tiêu đề lớn của trang bị ẩn ở màn hẹp, nên nếu thiếu dòng khai báo này thì topbar chỉ hiện "zalobot".
- **Hàng chip sắp xếp/lọc** tự cuộn ngang trong khung của nó (`min-w-0 max-w-full`). Lỗi từng gặp trên prod: thiếu hai class này thì các chip không xuống dòng kéo cả trang rộng ~980px, thanh tab và thanh hành động bị tràn theo.

- **Danh sách phẳng thay cho bảng** (`ChatListRow`, `presentation/components/chat-list-row.tsx`). Mỗi dòng cao tối thiểu 52px: dòng 1 là tên (gợi nhớ) và bên phải là trạng thái lắng nghe (`● Đang nghe` xanh / `○ Bỏ qua`); dòng 2 là loại · ID rút gọn (`…` + 6 ký tự cuối) · trạng thái quyền (với người) hoặc số thành viên (với nhóm).
- **Chạm dòng mở bottom-sheet** có đủ chi tiết: loại, ID (nút sao chép 40px), nút bật/tắt lắng nghe, tính năng, trạng thái quyền + nút Cấp quyền/Thu hồi, rồi **mọi mục của menu ⋯** thành các hàng bấm cao 40px (mục xoá màu đỏ), chân sheet có nút **Cấu hình**. Menu ⋯ dạng popover không dùng trên màn cảm ứng vì nó tự đóng khi cuộn và nút quá nhỏ.
- **Dùng chung logic**: `useChatRowModel` (`chat-row-parts.tsx`) tính nhãn loại, dòng nhận diện, tính năng và danh sách thao tác cho cả dòng bảng (máy tính) lẫn dòng danh sách (điện thoại), nên hai giao diện luôn có cùng thao tác và gọi cùng handler của `ZcaScreen`. Thêm thao tác mới thì thêm ở đây.
- Tiêu đề trang (h1 + mô tả) bị ẩn vì thanh trên cùng đã hiện tên trang. Nút **Quét mã QR đăng nhập** (khi chưa đăng nhập) và **+ Thêm người dùng** chuyển xuống thanh hành động cố định phía dưới (`MobileActionBar`), bản trên thanh công cụ bị ẩn.
- Điện thoại (≤ 640px): ô tìm kiếm rộng hết hàng cao 36px (nút ✕ xoá 32×32); ô sắp xếp và các tab lọc nằm trên **một hàng cuộn ngang** cao 32px; nút Đồng bộ/Kho Drive cao 32px, cuộn ngang trên một hàng; ô nhập ID thủ công và nút thêm rộng hết hàng, cao 40px; nút phân trang và ô số mục 32px; nút ✕ của thông báo 40px.
- **Trang cấu hình kênh trên điện thoại**: nút gạt giữ nguyên hình dáng nhưng vùng chạm mở rộng thành 40×40px. Nút tròn bên trong được định vị theo chính thanh trượt (thanh trượt có `relative`), không theo vùng chạm; nếu thiếu, nút tròn sẽ bám mép trên của vùng 40px và lệch hẳn lên trên thanh trượt; ô tích loại media, ô nhập, nút banner Drive/Photos, ô tiền tố và nút xoá chip đều 40px. Thanh **Lưu cấu hình** dính đáy nhưng nằm **trên** thanh tab dưới (nếu không sẽ bị thanh tab che mất).

- Ngày giờ trên trang (lịch sử link lưu trữ, giờ tải danh bạ) định dạng qua `getDateTimeFormat` dùng chung (cache theo ngôn ngữ), không tạo `Intl.DateTimeFormat` mới cho từng dòng.

## 3. Các Endpoint API

`ZcaController` (`/api/zca`):

| Phương thức | Đường dẫn | Ý nghĩa |
| --- | --- | --- |
| GET | `/api/zca/status` | Trạng thái đăng nhập, ID tài khoản, listener, số thread lắng nghe, proxy, trạng thái QR |
| GET | `/api/zca/qr` | Ảnh PNG của mã QR mới nhất |
| POST | `/api/zca/login-qr` | Bắt đầu đăng nhập QR (`forceNew` tuỳ chọn), trả `qrUrl` và mã |
| POST | `/api/zca/logout` | Đăng xuất và xoá phiên |
| GET | `/api/zca/threads` | Danh sách nhóm và bạn bè kèm `fetchedAt`, đọc từ bản lưu Redis (`?refresh=true` để gọi Zalo lấy bản mới) |
| GET | `/api/zca/listened-threads` | ID các thread đang lắng nghe |
| PUT | `/api/zca/listened-threads` | Thay toàn bộ danh sách lắng nghe |
| POST | `/api/zca/listened-threads/toggle` | Bật/tắt lắng nghe một thread |
| GET | `/api/zca/thread-configs` | Tất cả cấu hình |
| GET | `/api/zca/thread-configs/:threadId` | Cấu hình một thread (chưa có thì tạo mặc định và lưu) |
| PUT | `/api/zca/thread-configs/:threadId` | Cập nhật cấu hình (`UpdateThreadBotConfigDto`) |
| DELETE | `/api/zca/thread-configs/:threadId` | Xoá hẳn cấu hình của cuộc trò chuyện mà Zalo không còn trả về (xem [Cache danh bạ Zalo](directory-cache.md)) |
| POST | `/api/zca/threads/:threadId/sync-media` | Sao lưu media lịch sử của nhóm |
| GET | `/api/zca/threads/:threadId/members` | Thành viên của nhóm cho mục "Ai được gọi bot" (cache Redis 10 phút, `?refresh=true` gọi Zalo lấy bản mới), xem [Quyền tương tác theo kênh](member-access.md) |

Link Google dùng trên trang (thuộc `GoogleResourcesController`): `GET /api/drive/folder-link`, `GET /api/drive/open`, `POST /api/drive/share`, `GET /api/photos/album-link`, `GET /api/photos/open`.

### Link Drive/Photos cố định theo kênh

**Vấn đề trước đây:** link 📁 Drive / 📸 Photos trong bảng lúc mở thư mục này, lúc mở thư mục khác. Nguyên nhân là nhiều nơi cùng ghi đè link đã lưu: mỗi lần bot sao lưu ảnh/video/file lại lưu **thư mục con của file vừa upload** (ví dụ `zalobot/<id>/image/2026-10`, sang tháng hoặc đổi loại file là đổi), còn lệnh `@bot share` / lấy link kho lại lưu `zalobot/<channelId>` và bỏ qua thư mục tuỳ chỉnh (`customFolder`) mà nhóm thực sự đang dùng. Album Photos cũng vậy: chỗ upload và chỗ mở link chọn tên album theo thứ tự khác nhau.

**Quy tắc hiện tại:**

- Mỗi kênh chỉ có **một thư mục gốc**: `customFolder` nếu admin đã đặt, ngược lại là `zalobot/<channelId>`. File vẫn được xếp vào thư mục con theo loại/tháng bên dưới, nhưng link luôn trỏ vào thư mục gốc để người dùng thấy toàn bộ.
- Mỗi kênh chỉ có **một album trên mỗi tài khoản Google**: tên album tuỳ chỉnh (`photosAlbum`) → album đã lưu → `[Zalo] <tên nhóm>`. Mọi đường upload (kể cả hoá đơn) và link đều dùng chung quy tắc này.
- Đổi tài khoản Google thì link cũ vẫn được giữ trong bảng lịch sử `channel_storage_links`; bấm Drive/Photos trên bảng sẽ thấy toàn bộ. Chi tiết: [Lưu trữ media theo kênh](channel-storage.md).
- Backend chặn tại một chỗ: `saveDriveFolderInfo` từ chối lưu thư mục không phải gốc, `savePhotosAlbumInfo` từ chối album khác album của kênh.
- Khi admin đổi thư mục tuỳ chỉnh hoặc tên album trong **Cấu hình**, link cũ tự bị xoá; lần bấm mở tiếp theo backend tìm lại đúng thư mục/album rồi lưu.
- Dữ liệu cũ đã lưu sai **không cần migration**: khi đọc cấu hình, link lệch gốc bị bỏ qua, web rơi về `/api/drive/open` / `/api/photos/open`. `/api/drive/open` lưu lại link thư mục đúng; `/api/photos/open` không dùng link album trong cấu hình nữa mà đọc album của kênh trên tài khoản Google đang dùng từ bảng `channel_storage_links` (xem [Lưu trữ media theo kênh](channel-storage.md)).

**Khi phát triển thêm:** đừng gọi `saveDriveFolderInfo` với thư mục trả về từ upload; muốn lấy thư mục gốc hãy dùng `getThreadDriveRoot(config)` / `resolveChannelDriveRoot(channelId)`, và tên album dùng `getThreadPhotosAlbumTitle(config)`. Phía web dùng `getThreadDriveFolderLabel` / `getThreadPhotosAlbumLabel` để hiển thị.

### Phân quyền

Mọi route của `ZcaController` và 5 route Drive/Photos ở trên đều **chỉ dành cho admin**: request phải mang access token dashboard (`Authorization: Bearer`, web tự gắn qua `httpClient`) và người dùng phải là admin. Thiếu hoặc sai token thì trả **401**, có token nhưng không phải admin thì trả **403**.

**Vì sao phải chặn chặt?** Các route này đăng nhập/đăng xuất tài khoản Zalo cá nhân của bot và đổi nhóm nào được bot lắng nghe. Riêng `GET /api/zca/status` trả về `qrStatus.code`, tức chính nội dung mã QR. Nếu để mở, người ngoài có thể quét mã QR khi admin đang đăng nhập và chiếm phiên ZCA của bot.

**Ngoại lệ cho link mở bằng trình duyệt** (`<img>` hoặc `<a href>` không gửi được header):
- `GET /api/zca/qr` chấp nhận một trong ba: `?key=<khóa QR>`, Bearer token admin, hoặc cookie `reports_refresh` của admin.
  - **Khóa QR** là chuỗi ngẫu nhiên 32 byte, sinh mỗi khi bắt đầu một luồng đăng nhập QR mới và bị thu hồi khi luồng kết thúc (thành công hoặc lỗi) hoặc khi logout.
  - Link bot gửi qua Zalo khi gõ `/zalo-login` và `qrUrl` trả về từ `POST /api/zca/login-qr` đều kèm `?key=…`, nên người nhận link mở được ảnh QR trên điện thoại mà không cần đăng nhập dashboard. Log server không in khóa.
  - Ảnh QR trên dashboard dùng `getZcaQrImageUrl()` (dựa trên `API_ROUTES.zcaQr`) và xác thực bằng cookie.
- `GET /api/drive/open` và `GET /api/photos/open` (link "📁 Drive ↗", "📸 Photos ↗") nhận Bearer hoặc cookie `reports_refresh` của admin.

**Xử lý sự cố**: trang Zalo & Người dùng hiện "Trang này chỉ dành cho admin" (API trả 403) nghĩa là tài khoản đang đăng nhập dashboard không phải admin. Hay gặp khi vào bằng link bot gửi trong Zalo: ID Zalo cá nhân (ZCA, dạng số) là một user khác với ID webhook cũ (20 ký tự hex), có thể mới chỉ được cấp quyền thường. Cách xử lý: đăng nhập bằng `DASHBOARD_LOGIN_CODE`, hoặc nhờ admin gộp ID cũ vào ID mới (quyền Admin được chuyển theo) hay đổi role thành Admin. Link QR trong Zalo báo 401 nghĩa là luồng đăng nhập đó đã kết thúc; hãy gõ lại `/zalo-login` để lấy link mới.

Contracts liên quan trong `packages/contracts`: `ThreadBotConfig`, `UpdateThreadBotConfigDto`, `ThreadDirectInteractionConfig`, `ThreadMediaBackupConfig`, `ThreadExpenseConfig`, `ThreadCalendarConfig`, `ThreadConfirmationConfig`, `SyncThreadMediaDto`, `SyncMediaTimeRange`, `SyncThreadMediaResponse`.

## 4. Biến Môi Trường ZCA

Trí nhớ hội thoại bật theo từng kênh trong "Cấu hình kênh", không cần biến env nào (Postgres phải là image có pgvector), xem [Trí nhớ hội thoại](chat-memory.md).

`DATA_DIR` (nơi lưu file phiên), `ZCA_PROXY_URL`, `ZCA_IMEI`, `ZCA_COOKIE`, `ZCA_USER_AGENT`, `ZCA_LANGUAGE`, `ZCA_SELF_LISTEN`, `ZCA_CHECK_UPDATE` (mặc định false), `ZCA_LOGGING`, `ZCA_ENABLE_WELCOME`, `ZCA_WELCOME_IMAGE_PATH` (đọc trong `apps/api/src/config/configuration.ts`). Chỉ khai báo khi muốn khác mặc định; xem [Biến môi trường](../../global/environment-guard.md).

## 5. Kiểm Thử

- Chạy `npm run test --workspace @zalobot/api` để chạy unit test cho ZCA service, thread config service, controller, chào mừng nhóm và ảnh chờ. Các luồng L1/L3, quy tắc chỉ xử lý khi được gọi (kể cả nhiều tiền tố) và chặn `edit` được kiểm tra trong `apps/api/src/zca/zca-bot-feature.service.spec.ts`; chuẩn hoá tiền tố trong `thread-config.service.spec.ts` và `bot-mention.util.spec.ts`.
- Test web: `apps/web/src/modules/zca/model/chat-rows.spec.ts`, `api/zca-drive-link.spec.ts`, `api/zca-sync-media.spec.ts`.
- Thử tay trong nhóm test: user chưa cấp quyền gõ `ăn trưa 45k` hoặc `@drive` → bot im lặng; gửi ảnh → vẫn được sao lưu. User đã cấp quyền gõ `ăn trưa 45k` → hiện thẻ xác nhận; `@bot /drive` → trả link và **không** sinh user mới trong bảng người dùng.
- Chạy `npm run typecheck` và `npm run lint` để kiểm tra an toàn kiểu dữ liệu.

## Nút bấm

- Màu nút lấy từ `BUTTON_TONE`; con trỏ, độ mờ khi khoá, viền focus và hiệu ứng chuyển màu do lớp nền lo, nên nút trong module không tự khai báo lại. Các nút chính đều dùng `primary` (đen slate-900, dark sky-600), thay cho các màu blue-600/indigo-600/emerald-600/amber-600 trước đây: đăng nhập QR (toolbar và thanh hành động mobile), thêm người dùng, nút lưu của `UserFormDialog`, đăng nhập Google lưu trữ, nút thêm link lưu trữ, nút Lưu cấu hình kênh, nút bắt đầu của `SyncMediaModal` cùng các link Drive/Photos ở kết quả, và nút mở Drive/Photos của `storage-link-banner`. Phân trang, Thử lại/Làm mới và chân dialog dùng `secondary`; ✕ và nút icon dùng `ghost`; Đăng xuất (màn hình và panel lưu trữ) và Xoá link lưu trữ dùng `dangerSoft`; mục nguy hiểm trong menu "⋯" của dòng chat dùng `dangerGhost`; nút Thêm tiền tố dùng `accent`; bộ lọc của `group-member-picker` dùng `chip`/`chipSelected`; các tab lọc mặc định của trang ZCA dùng `segment`/`segmentSelected`.
- `chat-row-parts.tsx` export các tone cho ô trong bảng: `NEUTRAL_TONE` (= `secondary`), `POSITIVE_TONE` (= `positiveSoft`, trạng thái đã cấp quyền) và `REVOKE_TONE` (màu nghỉ như `secondary`, hover chữ đỏ) cho nút thu hồi quyền. `ChatTableRow` và `ChatListRow` dùng chung các tone này.
- Ngoại lệ giữ màu riêng: dòng của danh sách (`data-press="none"`); thẻ KPI amber "Quyền tương tác" và các tab lọc chờ duyệt/đã cấp/admin (màu amber/emerald/tím thể hiện trạng thái); nút × xanh trong chip tiền tố; nút Thử lại/nút trong thông báo dạng chữ gạch chân, vì chúng lấy màu của khối thông báo. Xem [web-ui-direction](../../global/web-ui-direction.md#trạng-thái-tương-tác-của-nút).

## Bo góc

- Nút, ô nhập, thẻ/panel và khung dialog trong module này dùng `rounded-[3px]` (tối đa `rounded`, 4px), không dùng `rounded-lg/xl/2xl`. Lý do: giao diện dashboard theo phong cách gọn, sắc cạnh như công cụ quản trị; bo lớn làm các ô trông như app tiêu dùng và lệch với phần còn lại. `rounded-full` chỉ dành cho avatar, chấm trạng thái, công tắc, vòng quay tải và thanh tiến độ. Xem [web-ui-direction](../../global/web-ui-direction.md).
- Header trang ZCA trên điện thoại (<= 640px): chữ "Cập nhật lúc …", nút Làm mới và nút Đăng xuất nằm trên **một hàng không rớt dòng**. Chữ cập nhật nhỏ (11px) và tự cắt khi dài; nút Làm mới chỉ còn icon 40×40 (đọc màn hình vẫn nghe "Làm mới danh bạ Zalo" qua `zca.refreshDirectory`); nút Đăng xuất dùng nhãn ngắn "Đăng xuất", cao 40px. Lý do: trước đây hàng này rớt thành 2–3 dòng trên iPhone, đẩy nội dung xuống và nút bị lệch. Khi chưa đăng nhập chỉ còn nút Làm mới (nút quét QR nằm ở thanh hành động dưới đáy). Desktop giữ nguyên.
