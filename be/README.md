# Artium Backend — NestJS microservices monorepo

## Kiến trúc

```
FE (Vite :5173) ──► gateway :3000 ──┬─► identity :3001 ─► identity_db
                    /api/*           ├─► catalog  :3002 ─► catalog_db
                                     ├─► commerce :3003 ─► commerce_db   (VNPay / PayOS)
                                     ├─► social   :3004 ─► social_db
                                     └─► crm      :3005 ─► crm_db
              mọi service ──(outbox → RabbitMQ exchange artium.events → inbox)──► service khác
```

- **gateway**: chỉ định tuyến theo prefix (`apps/gateway/src/routes.ts`), không có DB, không parse body.
- Mỗi service **một database riêng**; không join/đọc chéo DB. Tham chiếu sang service khác chỉ là UUID (REF).
- **Xác thực**: identity ký access token JWT (HS256, 15 phút); mọi service tự verify bằng `JWT_ACCESS_SECRET` dùng chung
  (`@app/common` → `CommonAuthModule`). Route mặc định cần đăng nhập; dùng `@Public()` để mở, `@Roles(UserRole.Seller)` để giới hạn.
- **Refresh token**: chuỗi ngẫu nhiên, lưu SHA-256, xoay vòng mỗi lần refresh, cookie httpOnly `artium_rt` (path `/api/auth`).
  Dùng lại token cũ ⇒ thu hồi cả phiên (phát hiện token bị đánh cắp).
- **Event**: ghi vào bảng `outbox` trong cùng transaction với dữ liệu; `OutboxRelayService` publish lên RabbitMQ;
  consumer dùng `InboxService.processOnce()` để xử lý đúng một lần.

Schema chi tiết: [`docs/database/schema-entities.md`](../docs/database/schema-entities.md) và
[`docs/database/artium_database_erd.drawio`](../docs/database/artium_database_erd.drawio).

## Cấu trúc thư mục

```
be/
├── apps/
│   ├── gateway/     # API gateway (proxy)
│   ├── identity/    # ✅ hoàn chỉnh: auth, users, sellers
│   ├── catalog/     # ✅ tác phẩm, ảnh Cloudinary, thư mục, tag
│   ├── commerce/    # khung
│   ├── social/      # khung
│   └── crm/         # khung
├── libs/
│   ├── common/      # bootstrap, auth guard/decorator, env, health, utils
│   ├── database/    # DatabaseModule, outbox/inbox, helper migration
│   ├── messaging/   # RabbitMqService (publish/subscribe, tự reconnect)
│   ├── storage/     # CloudinaryService (ký upload, xác minh, URL ảnh, xóa)
│   └── contracts/   # tên event + kiểu payload dùng chung
└── scripts/         # dev-all, build-all, migrate, start-prod
```

## Chạy dev

```bash
# 1. Hạ tầng (ở thư mục gốc repo): Postgres (cổng 55432, tự tạo 5 DB), Redis, RabbitMQ
cp .env.example .env
docker compose up -d

# 2. Backend
cd be
cp .env.example .env            # đổi JWT_ACCESS_SECRET, điền GOOGLE_CLIENT_ID nếu dùng Google
npm install
npm run migrate -- all run      # migration cho cả 5 database
npm run dev                     # chạy cả 6 app (watch)
npm run dev -- identity gateway # hoặc chỉ một số app
```

- API qua gateway: `http://localhost:3000/api/...`
- Swagger từng service: `http://localhost:3001/docs` (identity), `:3002/docs`, ...
- RabbitMQ UI: `http://localhost:15672` (artium / artium_dev)
- Mailpit (hộp thư ảo khi dev): `http://localhost:8025`
- Postgres trong Docker dùng cổng **55432** trên máy (tránh đụng Postgres cài sẵn ở 5432).
  Kết nối bằng TablePlus/DBeaver: `localhost:55432`, user `artium`, mật khẩu `artium_dev`.

## Lệnh thường dùng

| Lệnh | Tác dụng |
| --- | --- |
| `npm run migrate -- <service\|all> run` | Chạy migration |
| `npm run migrate -- <service> revert` | Hoàn tác migration gần nhất |
| `npm run migrate -- <service> generate TenMigration` | Sinh migration từ thay đổi entity |
| `npm run db:inspect -- [service\|all] [bảng] [--summary\|--md\|--all-tables]` | Xem database thật đang có bảng nào, cột nào (kiểu, null, mặc định, PK/FK, index, enum). `--md` ghi ra `docs/database/db-actual.md` |
| `npm run seed` | Đổ dữ liệu mẫu (tài khoản, nghệ sĩ, tác phẩm) — xem mục bên dưới |
| `npm run sync:social` | Đồng bộ `user_summaries` / `artwork_summaries` của social từ identity + catalog (seed đã tự chạy) |
| `npm run sync:commerce` | Đồng bộ `artwork_summaries` / `seller_summaries` của commerce (giá, tồn kho cho giỏ hàng) — seed đã tự chạy |
| `npm run build` | Build cả 6 app vào `dist/apps/*` |
| `npm test` | Unit test |
| `npm run test:e2e` | E2E (cần Postgres đã migrate) |
| `npm run lint` / `npm run typecheck` | Kiểm tra code |

## Dữ liệu mẫu

`npm run seed` (sau khi đã `npm run migrate -- all run`). Chạy lại bao nhiêu lần cũng được: dữ liệu mẫu cũ bị xóa rồi tạo lại.
⚠ Mỗi lần chạy, **toàn bộ** tác phẩm, thư mục và tag riêng của 3 tài khoản nghệ sĩ mẫu bị xóa — kể cả thứ bạn
tự tạo khi đăng nhập bằng các tài khoản đó. Tài khoản bạn tự đăng ký thì không bị ảnh hưởng.
Mật khẩu mọi tài khoản: **`Artium123`**.

| Email | Vai trò | Ghi chú |
| --- | --- | --- |
| `admin@artium.vn` | admin | |
| `buyer@artium.vn` | collector | đã onboarding |
| `newbie@artium.vn` | collector | chưa onboarding → hiện popup chọn vai trò |
| `lan.nguyen@artium.vn` | seller | `/nguyen-thi-lan` — đã xác minh, nổi bật |
| `minh.tran@artium.vn` | seller | `/tran-duc-minh` — chưa xác minh hồ sơ |
| `gallery@artium.vn` | seller (gallery) | `/hanoi-art-space` |

Có 12 tác phẩm với đủ trạng thái (đang bán, hỏi giá, chỉ trưng bày, hết hàng, nháp, lưu trữ), thư mục và tag.
Ảnh mẫu được tải lên Cloudinary khi `be/.env` có `CLOUDINARY_*`. Chưa có khóa thì tác phẩm chỉ ở dạng nháp, không ảnh;
điền khóa rồi chạy lại `npm run seed`.

Cuối cùng seed đồng bộ người dùng và tác phẩm sang social (`user_summaries`, `artwork_summaries`), vì dữ liệu seed được
ghi thẳng vào database nên không có event nào gửi cho social. Muốn đồng bộ lại mà không seed: `npm run sync:social`.
Tương tự với CRM: seed gọi `npm run sync:crm` (người dùng, tác phẩm, khách từ đơn / hóa đơn đã thanh toán, người đăng ký
sự kiện, người nhắn tin) rồi thêm dữ liệu mẫu cho `lan.nguyen@artium.vn` (khách có nhãn, 2 nhóm, 1 chiến dịch nháp,
1 phòng xem riêng — link in ra cuối phần crm).

## API Identity

| Method | Path | Mô tả |
| --- | --- | --- |
| POST | `/api/auth/register` | Đăng ký email/mật khẩu (gửi event email xác minh) |
| POST | `/api/auth/login` | Đăng nhập |
| POST | `/api/auth/google` | Đăng nhập Google — body `{ idToken }` từ Google Identity Services |
| POST | `/api/auth/refresh` | Xoay vòng refresh token (cookie), trả access token mới |
| POST | `/api/auth/logout` · `/logout-all` | Đăng xuất phiên hiện tại / mọi thiết bị |
| POST | `/api/auth/verify-email` · `/resend-verification` | Xác minh email |
| POST | `/api/auth/forgot-password` · `/reset-password` | Quên mật khẩu |
| POST | `/api/auth/change-password` | Đổi (hoặc đặt lần đầu) mật khẩu |
| POST | `/api/auth/password/change-code` | Gửi mã 6 số qua email để đổi mật khẩu (1 mã/phút, hết hạn sau `PASSWORD_CHANGE_CODE_TTL_MINUTES`, mặc định 10) → `{sentTo, expiresAt}` |
| POST | `/api/auth/password/change-with-code` | `{code, newPassword}` — sai 5 lần thì mã bị hủy. Thành công: đăng xuất thiết bị khác, trả phiên mới (cookie + access token) |
| GET/PATCH | `/api/users/me` | Xem / sửa tài khoản |
| POST | `/api/users/me/avatar/upload-ticket` | Chữ ký Cloudinary để trình duyệt upload ảnh đại diện (thư mục `artium/avatars/<userId>`) |
| PUT / DELETE | `/api/users/me/avatar` | Gắn ảnh vừa upload `{publicId, version, signature}` (URL cắt vuông 256px theo khuôn mặt) / gỡ ảnh. Ảnh cũ bị xóa trên Cloudinary; hồ sơ nghệ sĩ dùng chung ảnh được cập nhật theo |
| GET | `/api/users/:id` | Hồ sơ công khai tối thiểu |
| POST | `/api/users/me/onboarding` | Hoàn tất popup chọn vai trò lần đầu (nhà sưu tầm / nghệ sĩ), trả access token mới |
| GET | `/api/sellers/slug-availability?slug=` hoặc `?name=` | Kiểm tra / gợi ý slug trang nghệ sĩ |
| POST | `/api/sellers/me` | Trở thành người bán: vai trò đổi từ collector sang seller (sau đó gọi `/auth/refresh` để token có role mới) |
| GET/PATCH | `/api/sellers/me` | Hồ sơ người bán |
| PUT | `/api/sellers/me/websites` | Thay danh sách website/portfolio |
| POST | `/api/sellers/me/verification-request` | Gửi yêu cầu xác minh |
| PATCH | `/api/sellers/:id/verification` | (admin) duyệt/từ chối |
| GET | `/api/sellers?q=&location=&profileType=&page=` | Danh sách nghệ sĩ / gallery công khai (trang Khám phá → Nghệ sĩ, Gần bạn): nổi bật, đã xác minh lên trước |
| GET | `/api/sellers/:slug` | Trang công khai người bán |

### Gửi email (SMTP)

Identity gửi email xác minh và đặt lại mật khẩu qua SMTP: event được ghi vào outbox → RabbitMQ →
consumer `identity.mailer` (thư mục `apps/identity/src/mail/`) gửi mail. Mỗi message chỉ gửi một lần (bảng `inbox`),
SMTP lỗi thì thử lại 3 lần (1s, 5s, 15s) rồi đẩy vào hàng đợi lỗi `identity.mailer.dlq` (xem ở RabbitMQ UI).
Link đã hết hạn thì không gửi.

| Môi trường | Cấu hình trong `be/.env` |
| --- | --- |
| Dev (Mailpit trong docker-compose) | `SMTP_HOST=localhost`, `SMTP_PORT=1025`, `SMTP_SECURE=false` — xem mail tại http://localhost:8025 |
| Gmail | `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER=<gmail>`, `SMTP_PASS=<App Password 16 ký tự>`, `MAIL_FROM="Artium <gmail>"` |
| Không cấu hình | `SMTP_HOST=` trống → nội dung mail (kèm link) chỉ in ra log của identity |

Gmail yêu cầu bật xác minh 2 bước và tạo **App Password** (Tài khoản Google → Bảo mật → Mật khẩu ứng dụng);
không dùng mật khẩu Gmail thường. Cần RabbitMQ đang chạy thì mail mới được gửi (event vẫn nằm an toàn trong outbox nếu broker tắt).

FE nên gọi API với `credentials: 'include'` để cookie refresh token được gửi kèm, và **không gọi `/auth/refresh` song song**
(refresh token xoay vòng). Backend có ân hạn `REFRESH_REUSE_GRACE_SECONDS` (mặc định 10 giây) cho trường hợp nhiều tab.

## API Catalog (đăng tác phẩm)

Quy trình đăng ảnh: trình duyệt upload **thẳng lên Cloudinary**, backend chỉ ký tham số và xác minh kết quả.

1. `POST /api/uploads/artwork-images` `{count}` → `{uploadUrl, apiKey, items:[{publicId, timestamp, signature}], allowedFormats, maxBytes}`.
2. FE gửi `multipart/form-data` tới `uploadUrl` cho từng file: `file`, `api_key`, `timestamp`, `signature`, `public_id`, `allowed_formats`.
3. Cloudinary trả `{public_id, version, signature, format, width, height, bytes}` → FE gửi nguyên các trường này
   (đổi sang camelCase) trong `images` khi tạo tác phẩm hoặc `PUT /api/artworks/:id/images`.
   Backend kiểm tra chữ ký và `publicId` phải nằm trong thư mục `artium/artworks/<sellerId>/` của chính seller.

Mỗi tài khoản có **đúng một vai trò** (`users.role`: `collector` | `seller` | `admin`); access token mang claim `role`.

Hình thức niêm yết (`listingType`): `for_sale` (bán, cần giá + số lượng), `inquire` (hỏi giá — giá chỉ là ghi chú riêng,
người ngoài không thấy), `sold` (đã bán ngoài nền tảng, kèm `saleRecord {collectorName, showOnProfile, soldPrice, soldAt}`;
người ngoài chỉ thấy giá + ngày khi `showOnProfile`), `display_only` (chỉ trưng bày).
Tác phẩm mới mặc định `creatorName` = tên nghệ sĩ.

Kích thước luôn lưu theo **cm / kg**; `dimensionUnit` (`cm`|`in`) và `weightUnit` (`kg`|`lb`) chỉ là đơn vị seller chọn để hiển thị.
Giá tính bằng VND (số nguyên).

| Method | Đường dẫn | Ghi chú |
| --- | --- | --- |
| GET | `/api/artworks` | Công khai: `sellerId`, `sellerSlug`, `tag` (slug), `tags` (nhiều slug, có ít nhất một), `q`, `listingType`, `minPrice` / `maxPrice` (VND), `orientation` (portrait \| landscape \| square), `size` (small \| medium \| large \| xlarge \| oversized, theo cạnh dài nhất), `sort` (… \| popular), `page`, `pageSize` |
| GET | `/api/artworks/stats?sellerSlug=` | Công khai: tổng hợp 1 câu SQL cho hồ sơ nghệ sĩ `{artworkCount, soldCount, likeCount, commentCount}` (tính các tác phẩm `published` + `sold_out` chưa xóa) |
| GET | `/api/artworks/stats/platform` | Công khai: số liệu toàn sàn cho landing `{artworkCount, soldCount, artistCount, averagePrice}` — chỉ tác phẩm công khai; `averagePrice` là giá trung bình các tác phẩm có giá |
| GET | `/api/artworks/:id` | Công khai (chủ tác phẩm xem trước được cả bản nháp) |
| GET | `/api/artworks/mine` | (seller) Kho: `status` (mặc định ẩn archived, `all`), `folderId` (uuid / `none`), `tagId`, `q`, `sort` + `counts` theo trạng thái |
| GET | `/api/artworks/mine/:id` | (seller) |
| POST | `/api/artworks` | (seller) Tạo bản nháp, có thể kèm `images`, `tagIds`, `folderId` |
| PATCH | `/api/artworks/:id` | (seller) Sửa; tác phẩm đang hiển thị vẫn phải đủ điều kiện đăng |
| PUT | `/api/artworks/:id/images` | (seller) Thay danh sách ảnh — thứ tự = vị trí, ảnh đầu là ảnh bìa; ảnh bị bỏ bị xóa khỏi Cloudinary |
| POST | `/api/artworks/:id/publish` | (seller, email đã xác minh) Cần tên, ≥1 ảnh; bán thì cần giá > 0, số lượng ≥ 1. Lỗi → 422 `{errors: [...]}` |
| POST | `/api/artworks/:id/unpublish` · `/archive` · `/restore` | (seller) |
| DELETE | `/api/artworks/:id` | (seller) Xóa mềm; chặn khi đang có đơn chờ thanh toán |
| POST | `/api/artworks/bulk` | (seller) `{ids, action: move|archive|unpublish, folderId?}` |
| GET/POST | `/api/folders` | (seller) Danh sách phẳng kèm `artworkCount`; lồng tối đa 3 cấp |
| PATCH/DELETE | `/api/folders/:id` | (seller) Xóa thư mục: tác phẩm ra "chưa xếp", thư mục con lên một cấp |
| GET | `/api/tags` | `category`, `scope=all|system|mine` — 33 tag hệ thống (chất liệu, phong cách, chủ đề) |
| POST | `/api/tags` | (seller) Tạo tag riêng; trùng slug với tag có sẵn thì trả lại tag đó |

Event phát qua outbox: `catalog.artwork.published`, `catalog.artwork.updated`, `catalog.artwork.archived` (`reason`: unpublished/archived/deleted).
Catalog nhận `identity.seller_profile.upserted` (queue `catalog.identity-sellers`) để dựng bảng `seller_summaries`.

Cấu hình trong `be/.env` (Cloudinary Console → Dashboard → API Keys):
`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER=artium`.
Chưa cấu hình thì các API khác vẫn chạy, riêng xin chữ ký upload trả 503.

## Social: nền tảng (projection + TargetRegistry)

Social không gọi API sang identity / catalog. Nó giữ bản sao cần thiết, cập nhật qua RabbitMQ:

| Bảng | Nguồn (event) | Dùng để |
| --- | --- | --- |
| `user_summaries` | `identity.user.registered`, `identity.user.updated`, `identity.seller_profile.upserted` | Tên, avatar, slug nghệ sĩ trong bình luận, danh sách theo dõi, moment |
| `artwork_summaries` | `catalog.artwork.published / updated / archived` | Tác phẩm có tồn tại, của ai, đang công khai không. Gỡ / xóa: giữ dòng, `is_public = false` |

Consumer nằm ở `apps/social/src/summaries/` (idempotent nhờ inbox, event đến trễ không ghi đè).

`TargetRegistry` (`apps/social/src/targets/`) trả lời "đối tượng `artwork` / `comment` / `moment` có id X có tồn tại không, ai là chủ".
Like và bình luận chỉ làm việc qua registry. Thêm một loại đối tượng mới:

```ts
@Injectable()
export class MomentTargetResolver implements TargetResolver, OnModuleInit {
  readonly type = SocialTargetType.Moment;
  constructor(private readonly registry: TargetRegistry) {}
  onModuleInit() { this.registry.register(this); }
  async resolve(m: EntityManager, id: string, viewerId?: string) { /* { ownerId, visible } | null */ }
  async setCount(m: EntityManager, id: string, field: 'reactions' | 'comments', count: number) { /* tùy chọn */ }
}
// module của bạn: imports: [TargetsModule], providers: [MomentTargetResolver]
```

- `registry.require(m, type, id, viewerId?)`: không tồn tại hoặc không hiển thị => 404; loại chưa đăng ký => 400.
- `registry.find(...)`: như trên nhưng không kiểm tra hiển thị (bỏ like / xóa bình luận trên tác phẩm đã gỡ).
- Event `social.reaction.changed` / `social.comment.changed` (`SocialEvents` trong `@app/contracts`) mang **số đếm mới nhất**.

## API Moments (social)

Moment = 1 ảnh hoặc 1 video ngắn, có chú thích và tối đa 5 tác phẩm của chính mình. Hiển thị trong feed
`MOMENT_TTL_HOURS` giờ (mặc định 24), sau đó chỉ chủ xem lại. Mỗi người tối đa `MOMENT_DAILY_LIMIT` moment / 24 giờ.

| Method | Đường dẫn | Mô tả |
| --- | --- | --- |
| POST | `/api/moments/upload-ticket` | `{mediaType: 'image' \| 'video'}` → vé upload 1 file (video: `/video/upload`), kèm `maxBytes`, `maxDurationSec` |
| POST | `/api/moments` | `{media: {publicId, version, signature, mediaType}, caption?, artworkIds?}` → 201 moment |
| GET | `/api/moments/me?status=active\|expired&page` | Moment của tôi, mới nhất trước |
| DELETE | `/api/moments/:id` | Chỉ chủ moment; xóa cả file trên Cloudinary |

Luồng upload giống ảnh tác phẩm: xin vé → trình duyệt POST file thẳng lên Cloudinary → gửi kết quả cho `POST /api/moments`.
Backend **kiểm lại** file bằng Admin API của Cloudinary (định dạng, dung lượng, thời lượng video) vì không tin số liệu trình duyệt gửi:
ảnh jpg/png/webp/gif/heic ≤ 10 MB; video mp4/mov/webm ≤ 100 MB và ≤ 60 giây. File không đạt (hoặc tác phẩm gắn kèm không hợp lệ,
hoặc vượt giới hạn mỗi ngày) bị xóa khỏi Cloudinary ngay. Seed tạo 4 moment ảnh mẫu cho `lan.nguyen` và `minh.tran` (1 đã hết hạn)
khi có `CLOUDINARY_*`.

## Commerce: giỏ hàng, đặt hàng, thanh toán (`/api/cart`, `/api/orders`, `/api/seller-orders`)

> **Tách bạch vai trò:** chỉ tài khoản **nhà sưu tầm** (`collector`) mua hàng được — `/api/cart/*`, `POST /api/orders`,
> `POST /api/promotions/preview`, `POST /api/invoices/:id/pay` trả 403 cho nghệ sĩ / quản trị (`BuyerOnlyGuard`).
> Trang **Doanh thu / rút tiền** đã ẩn khỏi web vì chưa tích hợp chuyển khoản ngân hàng; API `/api/payouts/*` vẫn giữ.

### Luồng mua

```text
Giỏ hàng ──POST /orders──► đơn "chờ thanh toán" (stage: reserving), tách theo nghệ sĩ, phí sàn PLATFORM_FEE_PERCENT
   │ commerce.order.created
   ▼
catalog giữ hàng (tất cả hoặc không gì; trừ quantity_available; hết thì "Hết hàng")
   ├─ catalog.reservation.succeeded ─► commerce tạo URL VNPay / link PayOS (hoặc trang giả lập) ─► stage: awaiting_payment
   └─ catalog.reservation.failed ────► đơn bị hủy, cancelReason = "<tên tranh>: <lý do>"
   ▼
IPN VNPay / webhook PayOS (kiểm chữ ký) / người mua quay về (VNPay: /payments/vnpay/return, PayOS: /orders/:id/payment/refresh) / giả lập
   │ commerce.order.paid ─► catalog chốt giữ hàng
   ▼
Đơn bán của từng nghệ sĩ: confirmed → ship (đơn vị vận chuyển + mã vận đơn) → delivered (nghệ sĩ hoặc người mua)
   └─ mọi phần đã giao ⇒ đơn "Hoàn tất"
Quá hạn ORDER_PAYMENT_TTL_MINUTES (job 30 giây) hoặc người mua hủy ⇒ commerce.order.cancelled ⇒ catalog nhả hàng
```

Giỏ hàng và bước kiểm tra trước khi đặt dùng **bản sao** tác phẩm trong commerce (`artwork_summaries`, nghe `catalog.artwork.*`);
quyết định cuối cùng là catalog khi giữ hàng, nên hai người mua cùng lúc tác phẩm độc bản thì chỉ một người giữ được.

### API

| Method | Đường dẫn | Mô tả |
| --- | --- | --- |
| GET | `/api/cart` | Giỏ nhóm theo nghệ sĩ: `{groups[{seller, items[{artworkId, unitPrice, quantity, available, problem}], subtotal}], itemCount, subtotal, hasProblems}` |
| POST | `/api/cart/items` | `{artworkId, quantity?}`. 400 nếu là tranh của mình, không mở bán, hết hàng, vượt số lượng |
| PATCH / DELETE | `/api/cart/items/:artworkId` | Sửa số lượng `{quantity}` / bỏ khỏi giỏ |
| POST | `/api/orders` | `{shippingAddress{fullName, phone, line1, ward?, district?, province}, buyerNote?, items?, promotionCode?}` — bỏ `items` = đặt cả giỏ. 409 `{message, problems[]}` nếu có món không mua được; mã giảm giá sai / hết lượt ⇒ 400 |
| GET | `/api/orders?status=&page=` · `/api/orders/:id` | Đơn mua của tôi; `stage`: reserving · awaiting_payment · paid · completed · cancelled · refunded; `payment{mode, checkoutUrl, qrCode, orderCode, expiresAt}`, `promotionCode`, `refund` (yêu cầu hoàn gần nhất) |
| POST | `/api/orders/:id/cancel` | Hủy đơn chờ thanh toán (hủy luôn link PayOS) |
| POST | `/api/orders/:id/payment/refresh` | Hỏi lại PayOS (khi người mua quay về; máy local không nhận được webhook) |
| GET | `/api/payments/config` | `{mode: 'vnpay' \| 'payos' \| 'mock' \| 'disabled'}` — cổng dùng cho lần thanh toán mới |
| POST | `/api/webhooks/payos` | Webhook PayOS (công khai, kiểm chữ ký bằng `PAYOS_CHECKSUM_KEY`, ghi `payment_webhook_events`, chống xử lý trùng) |
| GET | `/api/webhooks/vnpay` | IPN VNPay (công khai, kiểm chữ ký bằng `VNPAY_HASH_SECRET`). Trả `{RspCode, Message}`: 00 · 01 không có giao dịch · 02 đã xử lý · 04 sai số tiền · 97 sai chữ ký |
| POST | `/api/payments/vnpay/return` | `{params: {vnp_*...}}` — web gửi nguyên tham số VNPay trả về; kiểm chữ ký rồi xử lý như IPN. Trả `{orderId, invoiceId, success, message}` (một trong hai id có giá trị) |
| POST | `/api/payments/mock/:orderId/pay` · `/api/payments/mock/invoices/:invoiceId/pay` | Chỉ ở chế độ giả lập: người mua bấm "Đã thanh toán" |
| GET | `/api/seller-orders?status=confirmed\|shipped\|delivered` | Đơn bán (đã thanh toán) của nghệ sĩ, kèm địa chỉ giao hàng và `counts` theo trạng thái |
| POST | `/api/seller-orders/:id/ship` | `{carrier, trackingNumber}` |
| POST | `/api/seller-orders/:id/deliver` | Nghệ sĩ hoặc người mua xác nhận đã giao / đã nhận |

### Mã giảm giá (`/api/promotions`)

Mã của **nghệ sĩ** chỉ giảm cho tác phẩm của nghệ sĩ đó, nghệ sĩ chịu (phí sàn tính trên tiền sau giảm). Mã của **sàn**
(admin tạo, `sellerId = null`) giảm cả đơn, sàn chịu: nghệ sĩ nhận đủ, `platform_fee_amount` của phần đơn giảm tương ứng
(có thể âm = sàn bù). Một đơn tối đa 1 mã; đơn sau giảm phải từ 10.000 ₫; hủy đơn ⇒ trả lại lượt dùng.

| Method | Path | Ghi chú |
| --- | --- | --- |
| POST | `/api/promotions/preview` | `{code, items?}` — người mua xem trước số tiền giảm cho giỏ (hoặc "Mua ngay") |
| GET | `/api/promotions?state=active\|inactive` | Nghệ sĩ: mã của mình · admin: mã sàn |
| POST | `/api/promotions` | `{code, discountType: percent\|fixed, discountValue, minOrderAmount?, maxDiscountAmount?, startsAt?, endsAt?, maxUses?, maxUsesPerUser?, description?}` |
| PATCH | `/api/promotions/:id` | Bật/tắt, mô tả, hạn, giới hạn lượt; đổi mức giảm chỉ khi chưa ai dùng |

### Hóa đơn bán nhanh (`/api/invoices`)

Nghệ sĩ lập hóa đơn (nháp) → gửi ⇒ có link `WEB_ORIGIN/invoices/:id` → khách đăng nhập, bấm thanh toán (cùng cổng với
đơn hàng) ⇒ `commerce.invoice.paid` (catalog trừ kho các tác phẩm trong hóa đơn). Tiền hóa đơn (trừ phí sàn) được rút như đơn bán.

| Method | Path | Ghi chú |
| --- | --- | --- |
| GET | `/api/invoices?status&q&page` | Nghệ sĩ; `q` tìm theo số hóa đơn / tên / email khách. Kèm `counts` và `amounts` (tổng tiền) theo trạng thái (draft · sent · paid · cancelled), tính trên mọi hóa đơn |
| POST | `/api/invoices` · PUT `/api/invoices/:id` | `{customerName, customerEmail, items[{artworkId?, description, unitPrice, quantity}], discountAmount?, note?, dueAt?}` — chỉ sửa được nháp |
| POST | `/api/invoices/:id/send` · `/api/invoices/:id/cancel` | Gửi (tổng ≥ 10.000 ₫) · hủy (nháp hoặc chưa trả) |
| GET | `/api/invoices/:id/public` | Public: khách xem hóa đơn đã gửi (nháp ⇒ 404) |
| POST | `/api/invoices/:id/pay` | Khách (đăng nhập) lấy link thanh toán; dùng lại link đang chờ nếu còn hạn |
| POST | `/api/invoices/:id/payment/refresh` | Hỏi lại PayOS khi khách quay về |

### Hoàn tiền (`/api/orders/:id/refund`, `/api/refunds`)

Luôn hoàn toàn bộ một lần thanh toán. Cổng thanh toán không tự hoàn: admin chuyển khoản trong app ngân hàng rồi ghi nhận
mã giao dịch. Hoàn xong ⇒ đơn `refunded`, phần chưa gửi ⇒ hủy và `commerce.order.refunded` (catalog trả lại kho).
Có yêu cầu hoàn đang chờ ⇒ nghệ sĩ không gửi hàng được. Tiền đã nằm trong đợt chi cho nghệ sĩ ⇒ 409 (xử lý thủ công).

| Method | Path | Ghi chú |
| --- | --- | --- |
| POST | `/api/orders/:id/refund` | Người mua: `{reason, account{bankName, accountNumber, accountName}}` — chỉ khi đơn đã trả và chưa phần nào được gửi |
| GET | `/api/refunds?status=` · `/api/refunds/attention` | Admin: danh sách yêu cầu · khoản tiền về khi đơn / hóa đơn đã hủy |
| POST | `/api/refunds` | Admin tạo: `{orderId \| invoiceId, reason, account?}` |
| POST | `/api/refunds/:id/complete` · `/api/refunds/:id/reject` | `{bankTransferRef}` · `{reason}` |

### Chi trả cho nghệ sĩ (`/api/payouts`)

Khoản rút được: phần đơn đã **giao** từ `PAYOUT_HOLD_DAYS` ngày trước (mặc định 3) và hóa đơn đã trả từ chừng ấy ngày,
không có hoàn tiền đang chờ / đã hoàn, chưa nằm trong đợt chi nào. Mỗi lần rút tối thiểu `PAYOUT_MIN_AMOUNT` (50.000 ₫).

| Method | Path | Ghi chú |
| --- | --- | --- |
| GET · PUT | `/api/payouts/account` | Tài khoản nhận tiền `{bankBin, bankName, accountNumber, accountName}`; đổi số ⇒ chưa xác minh |
| GET | `/api/payouts/summary` | Rút được · đang chờ · đang chuyển · đã nhận (kèm danh sách khoản) |
| POST | `/api/payouts` · GET `/api/payouts` | Rút toàn bộ số rút được · lịch sử |
| GET | `/api/payouts/admin?status=` | Admin: mọi đợt chi |
| POST | `/api/payouts/:id/processing` · `/paid` · `/failed` | Admin: đang chuyển · đã chuyển `{transferReference}` (tài khoản ⇒ đã xác minh) · lỗi `{reason}` (các khoản quay lại "rút được") |

### Chọn cổng thanh toán

**VNPay là cổng chính** của Artium. PayOS được giữ làm cổng phụ, tùy chọn.

`PAYMENT_PROVIDER=auto` (mặc định): đủ khóa VNPay ⇒ VNPay; không thì đủ khóa PayOS ⇒ PayOS; không thì giả lập
(nếu `PAYMENT_MOCK_ENABLED=true` — mặc định **tắt**; `NODE_ENV=production` mà bật thì commerce không khởi động).
Đặt `vnpay` / `payos` / `mock` để ép một cổng. Mỗi lần thanh toán lưu cổng của nó
(`payments.provider`), nên đổi cổng không ảnh hưởng đơn đang chờ.

- **Giả lập**: link thanh toán trỏ tới trang `/payments/mock/:orderId` của web, có nút "Đã thanh toán". Đủ để demo trọn luồng.

### VNPay (sandbox, không cần CCCD)

1. Đăng ký tại https://sandbox.vnpayment.vn/devreg/ — email gửi về `vnp_TmnCode`, `vnp_HashSecret`.
2. Điền `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` vào `be/.env`, khởi động lại commerce.
3. Đặt hàng ⇒ "Thanh toán qua VNPay" ⇒ trang VNPay sandbox, chọn ngân hàng NCB và dùng thẻ test VNPay cung cấp
   (trang https://sandbox.vnpayment.vn/apis/vnpay-demo/).
4. VNPay chuyển về `WEB_ORIGIN/payments/vnpay/return`; web gửi tham số lên server để kiểm chữ ký và ghi nhận
   (cách này chạy được ở máy local). IPN `https://<domain công khai>/api/webhooks/vnpay` khai báo trong trang quản trị
   merchant sandbox nếu muốn server tự nhận kết quả (local thì cần ngrok).

Kết quả: thành công ⇒ đơn đã thanh toán · người mua hủy (24) / hết hạn (11) ⇒ hủy đơn, nhả hàng ·
lỗi khác (sai OTP, thiếu số dư...) ⇒ lần thanh toán đó `failed`, tự tạo URL mới cho cùng đơn để trả lại.
URL ký HMAC-SHA512 giống code mẫu VNPay (đã đối chiếu với thư viện npm `vnpay`).

### PayOS (cổng phụ, tùy chọn)

- Có khóa ⇒ gọi PayOS thật (`POST /v2/payment-requests`, chữ ký HMAC-SHA256 như thư viện chính thức `@payos/node`).
  Khai báo webhook `https://<domain>/api/webhooks/payos` trong my.payos.vn; khi chạy local, web tự gọi
  `/payment/refresh` lúc người mua quay về nên vẫn cập nhật được.
- Tiền về khi đơn đã hủy (quá hạn) ⇒ đơn giữ nguyên trạng thái hủy, webhook được ghi `failed` để hoàn tiền thủ công.

## Thêm tính năng cho service khác

1. Viết entity theo đúng bảng trong `docs/database/schema-entities.md`.
2. `npm run migrate -- catalog generate AddArtworks` → kiểm tra file sinh ra → `npm run migrate -- catalog run`.
3. Phát event: `outbox.enqueue(manager, {...})` trong cùng transaction.
4. Nhận event: `rabbit.subscribe({ queue: 'catalog.commerce-events', routingKeys: ['commerce.order.*'], handler })`
   và bọc xử lý trong `inbox.processOnce(envelope.id, 'catalog.reserve', ...)`.
5. Sửa schema thì sửa `docs/database/tools/schema_spec.py` rồi chạy `npm run docs:db` ở thư mục gốc.

## API Social: tym / like (`/api/reactions`)

Like tác phẩm, moment, bình luận (`targetType`: `artwork` | `moment` | `comment`). Mỗi người 1 lượt / 1 đối tượng.
Mỗi thay đổi ghi outbox `social.reaction.changed` mang số đếm mới → catalog cập nhật `artworks.like_count`;
moment và bình luận lưu số ngay tại social (`moments.reaction_count`, `comments.reaction_count`).

| Method | Đường dẫn | Quyền | Trả về |
| --- | --- | --- | --- |
| PUT | `/api/reactions/:targetType/:targetId` | Đăng nhập | `{liked: true, count}` (tym lại không tăng) |
| DELETE | `/api/reactions/:targetType/:targetId` | Đăng nhập | `{liked: false, count}` (đối tượng đã gỡ vẫn bỏ tym được) |
| GET | `/api/reactions/:targetType/:targetId` | Công khai | `{liked, count}` |
| POST | `/api/reactions/status` | Công khai | `{targetType, ids: [1–100 uuid]}` → `{[id]: {liked, count}}` |

## API Social: bình luận (`/api/comments`)

Bình luận dưới tác phẩm (và moment), trả lời **1 cấp**. Swagger: `http://localhost:3004/docs`.

| Method | Đường dẫn | Quyền | Ghi chú |
| --- | --- | --- | --- |
| GET | `/api/comments?targetType&targetId&page&pageSize` | Công khai | Chỉ câu gốc, cũ trước mới sau, `pageSize` ≤ 50 (mặc định 20). Câu gốc đã xóa chỉ hiện khi còn trả lời (`deleted: true`, `content: null`) |
| GET | `/api/comments/:id/replies?page&pageSize` | Công khai | Câu trả lời của một câu gốc, cũ trước mới sau |
| POST | `/api/comments` | Đăng nhập | `{targetType, targetId, content, parentId?}` → 201. `parentId` trỏ vào câu trả lời thì BE tự gắn về câu gốc; khác đối tượng → 400. Tối đa 10 bình luận / phút / người (429) |
| PATCH | `/api/comments/:id` | Tác giả | `{content}` → 200, đặt `editedAt`. Đã xóa → 404 |
| DELETE | `/api/comments/:id` | Tác giả / chủ đối tượng | 204. Xóa mềm (`deleted_at`), giữ nguyên `content` trong DB |

- `content`: bỏ khoảng trắng đầu cuối, dài 1–1000 ký tự, lưu văn bản thuần (không lọc HTML; FE hiển thị bằng text).
- `targetType`: `artwork` hoặc `moment` (không bình luận vào bình luận).
- Tác phẩm nháp / đã gỡ: đọc và viết đều 404; xóa vẫn được.
- Mỗi lần tạo / xóa, social ghi outbox `social.comment.changed {targetType, targetId, targetOwnerId, count}` (count = số bình luận chưa xóa, tính cả trả lời). Catalog (`social-counts.consumer.ts`) nhận và cập nhật `artworks.comment_count`.
- Bình luận đăng ký resolver `comment` vào `TargetRegistry` nên like được bình luận (issue 01). `likedByMe` đọc bảng `reactions` khi bảng này đã có; chưa có thì trả `false`.
- Seed (`npm run seed`) tạo 4 bình luận + 2 trả lời trên tác phẩm "Phố cổ mùa thu".

## API Social: theo dõi (`/api/follows`)

Theo dõi hoặc bỏ theo dõi người dùng (nghệ sĩ và nhà sưu tầm). Swagger: `http://localhost:3004/docs`.

| Method | Đường dẫn | Quyền | Ghi chú |
| --- | --- | --- | --- |
| POST | `/api/follows/:userId` | Đăng nhập | 200 `{following: true, followerCount}`. Tự theo dõi → 400; không tồn tại → 404; theo dõi lại → 200. Tối đa 30 lượt / phút / người (429) |
| DELETE | `/api/follows/:userId` | Đăng nhập | 200 `{following: false, followerCount}`. Chưa theo dõi vẫn trả 200 |
| GET | `/api/follows/:userId/stats` | Công khai | 200 `{followerCount, followingCount, isFollowing}` (`isFollowing = false` khi chưa đăng nhập hoặc xem chính mình) |
| GET | `/api/follows/:userId/followers?page&pageSize` | Công khai | Danh sách `Page<UserSummary>` mới nhất trước (`pageSize` ≤ 50, mặc định 20), kèm `isFollowing` theo người xem |
| GET | `/api/follows/:userId/following?page&pageSize` | Công khai | Danh sách `Page<UserSummary>` người đó đang theo dõi, mới nhất trước |

- `FollowsService` export `followeeIds(me)` và `followeeIdsSubquery(qb, meParam)` cho feed moment (#05).
- Seed (`npm run seed`) tạo sẵn: `buyer@artium.vn` theo dõi `lan.nguyen` và `minh.tran`; hai nghệ sĩ theo dõi lẫn nhau.

## Social: tin nhắn (`/api/conversations`)

Chat trực tiếp giữa hai người dùng; mỗi cặp chỉ có một hội thoại nhờ `direct_key` duy nhất. Tin nhắn văn bản hỗ trợ trả lời, sửa trong 15 phút và thu hồi mềm. Tác phẩm công khai có thể được chia sẻ trực tiếp trong cuộc trò chuyện. Thành viên ngoài cuộc hội thoại luôn nhận 404.

| Method | Đường dẫn | Quyền | Ghi chú |
| --- | --- | --- | --- |
| GET | `/api/conversations?cursor` | Đăng nhập | Danh sách hội thoại, có tin cuối, số chưa đọc và thời điểm tắt tiếng |
| POST | `/api/conversations` | Đăng nhập | `{userId}` mở hoặc tạo chat trực tiếp; tạo mới 201, đã có 200 |
| GET | `/api/conversations/unread-count` | Đăng nhập | `{count}` số hội thoại có tin chưa đọc |
| GET | `/api/conversations/:id` | Thành viên | Chi tiết hội thoại |
| GET | `/api/conversations/:id/messages?before&after&limit` | Thành viên | Phân trang cũ hoặc lấy tin mới hơn để polling |
| POST | `/api/conversations/:id/messages` | Thành viên | `{type: 'text', content, replyToId?}` hoặc `{type: 'artwork_share', artworkId}`; tối đa 20 tin / 10 giây / người |
| PATCH | `/api/conversations/:id/messages/:messageId` | Tác giả | `{content}` sửa tin văn bản trong 15 phút |
| DELETE | `/api/conversations/:id/messages/:messageId` | Tác giả | Thu hồi mềm tin nhắn |
| POST | `/api/conversations/:id/read` | Thành viên | `{messageId}` đánh dấu đã đọc; mốc đọc không lùi |
| PATCH | `/api/conversations/:id/mute` | Thành viên | `{until: ISO timestamp \| null}` tắt tiếng hoặc bật lại |

FE đặt ở `/messages` và `/messages/:id`; trang nghệ sĩ có nút **Nhắn tin**, trang tác phẩm có nút **Hỏi về tác phẩm**. Danh sách và badge cập nhật mỗi 15 giây, cuộc trò chuyện đang mở mỗi 4 giây; polling dừng khi tab bị ẩn. Migration social: `1764900000000-Conversations`.

### Thời gian thực (WebSocket `/api/realtime`)

Tin nhắn, "đang nhập…" và thông báo mới được đẩy qua **một** WebSocket (thư viện `ws`, service social).
Gateway chuyển nguyên kết nối (`upgrade`) sang social; nginx / Caddy phải cho qua header `Upgrade`.

1. Trình duyệt mở `ws(s)://<web>/api/realtime` và gửi `{"type":"auth","token":"<access token>"}` trong 10 giây đầu.
   Server trả `{"type":"ready"}`. Token sai / hết hạn → đóng với mã **4401**; trình duyệt làm mới token rồi nối lại.
2. Server chỉ đẩy **id**, dữ liệu vẫn lấy qua REST (quyền xem không đổi):

| Sự kiện | Gửi cho | Khi |
| --- | --- | --- |
| `message.created` `{conversationId, messageId, senderId}` | mọi thành viên (cả người gửi, để đồng bộ các tab) | gửi tin |
| `message.updated` / `message.deleted` `{conversationId, messageId}` | mọi thành viên | sửa / thu hồi |
| `conversation.read` `{conversationId, userId, messageId}` | mọi thành viên | đánh dấu đã đọc |
| `typing` `{conversationId, userId}` | thành viên khác | trình duyệt gửi `{"type":"typing","conversationId"}` (tối đa 1 lần / 2 giây, phải là thành viên) |
| `notification.created` `{notificationId}` | người nhận | có thông báo mới |

3. Sự kiện được phát bằng Postgres `pg_notify` **trong** transaction của thay đổi: chỉ tới trình duyệt sau khi commit,
   rollback thì không phát. Mỗi instance social `LISTEN` kênh `social_realtime`, nên chạy nhiều instance vẫn đúng.
4. Server ping 30 giây/lần, đóng kết nối không trả lời. Mất kết nối thì web tự nối lại (1s, 2s, 4s… tối đa 30s)
   và quay về tải lại định kỳ như trước (tin nhắn 4s, danh sách 15s); đang kết nối thì chỉ tải lại thưa (60s / 120s) làm lưới an toàn.

## API Social: thông báo (`/api/notifications`)

Thông báo in-app khi có tương tác xã hội (tạo cùng transaction với like/bình luận/trả lời/theo dõi) và đơn hàng (nghe `commerce.order.paid` và `commerce.seller_order.shipped` qua RabbitMQ + inbox). Swagger: `http://localhost:3004/docs`.

| Method | Đường dẫn | Quyền | Ghi chú |
| --- | --- | --- | --- |
| GET | `/api/notifications?page&pageSize` | Đăng nhập | Danh sách mới nhất trước, kèm `actor` mới nhất từ `user_summaries` |
| GET | `/api/notifications/unread-count` | Đăng nhập | `{count}` số thông báo chưa đọc |
| PATCH | `/api/notifications/:id/read` | Đăng nhập | Đánh dấu 1 thông báo đã đọc → `{id, readAt, unreadCount}` |
| POST | `/api/notifications/read-all` | Đăng nhập | Đánh dấu tất cả đã đọc → `{updatedCount, unreadCount: 0}` |

- Loại thông báo (`type`): `social.reaction.created`, `social.comment.created`, `social.comment.replied`, `social.followed`, `order.paid` (cho người bán), `seller_order.shipped` (cho người mua).
- Tự tương tác không sinh thông báo. Tym và theo dõi có unique partial index `(user_id, type, actor_id, target_type, target_id)` nên lặp lại không sinh thông báo trùng.
- Seed (`npm run seed`) tạo 4 thông báo mẫu cho `lan.nguyen` và `minh.tran`.

## API Social: sự kiện (`/api/events`)

Sự kiện miễn phí do nghệ sĩ tổ chức (triển lãm, khai mạc, workshop, talk, online). Người xem đăng ký giữ chỗ; hết chỗ thì vào danh sách chờ và được đôn lên khi có người hủy. Bảng: `events`, `event_registrations`, `event_artworks` (migration `1764900000000-Events`).

| Method | Đường dẫn | Quyền | Ghi chú |
| --- | --- | --- | --- |
| GET | `/api/events?when=upcoming\|past&type&organizerId&q&page&pageSize` | Công khai | Chỉ sự kiện đã đăng + công khai. `upcoming`: chưa kết thúc, gần nhất trước |
| GET | `/api/events/:id` | Công khai | Chi tiết + `artworks` + `myRegistration` (nếu đăng nhập). Bản nháp: chỉ người tổ chức (khác: 404) |
| GET | `/api/events/registrations/me?when` | Đăng nhập | Sự kiện tôi đã đăng ký (gồm danh sách chờ, kèm `waitlistPosition`) |
| POST | `/api/events/:id/register` `{guestCount?}` | Đăng nhập | 1–4 người. Còn chỗ → `registered`, hết → `waitlisted`. Đã đăng ký → 409 |
| DELETE | `/api/events/:id/register` | Đăng nhập | Hủy (trước giờ bắt đầu). Nhả chỗ → đôn danh sách chờ |
| GET | `/api/events/mine?status` | Seller/Admin | Sự kiện tôi tổ chức + `counts` theo trạng thái |
| POST | `/api/events/upload-ticket` | Seller/Admin | Vé upload ảnh bìa lên Cloudinary (`<root>/events/<userId>/…`) |
| POST | `/api/events` | Seller/Admin | Tạo bản nháp. Body `SaveEventDto` (gửi đủ form) |
| PUT | `/api/events/:id` | Người tổ chức | Sửa (không sửa được khi đã hủy / đã kết thúc). `cover`: bỏ trống = giữ, `null` = gỡ |
| POST | `/api/events/:id/publish` | Người tổ chức | Nháp → đã đăng; báo người theo dõi (nếu công khai) |
| POST | `/api/events/:id/cancel` | Người tổ chức | Hủy; báo mọi người đã đăng ký / đang chờ |
| DELETE | `/api/events/:id` | Người tổ chức | Chỉ xóa được bản nháp |
| PUT | `/api/events/:id/artworks` `{items:[{artworkId,isFeatured}]}` | Người tổ chức | Thay danh sách tác phẩm trưng bày (≤ 24, chỉ tác phẩm công khai của mình) |
| GET | `/api/events/:id/registrations?status` | Người tổ chức | Danh sách đăng ký + `stats` |
| POST | `/api/events/:id/invites` `{recipients:[{email,name?}], message?}` | Người tổ chức | Mời qua email (sự kiện đã đăng, chưa kết thúc; ≤ 500 / lần, ≤ 2000 / sự kiện). Đã mời / chính mình → bỏ qua. Trả `{invited, skipped, failed}` |
| GET | `/api/events/:id/invites?rsvp&delivery&q&page&pageSize` | Người tổ chức | Đã mời: `user` (tài khoản Artium cùng email), `rsvp`, `delivery` + `stats` |
| GET | `/api/events/:id/invite-preview` | Người tổ chức | Xem trước email mời `{subject, html}` |
| POST / DELETE | `/api/events/:id/invites/:inviteId[/resend]` | Người tổ chức | Gửi lại (link mới, link cũ hết hiệu lực) / thu hồi |
| GET | `/api/events/invites/:token` | Công khai | Mở lời mời từ link email: sự kiện + lời mời + đăng ký hiện có |
| POST | `/api/events/invites/:token/rsvp` `{response: going\|maybe\|not_going, guestCount?}` | Công khai | `going` → đăng ký nguồn `invite` (theo số chỗ / danh sách chờ); đổi ý → hủy đăng ký, đôn danh sách chờ |

- `registered_count` = tổng `guest_count` của các đăng ký đang `registered`; CHECK `registered_count <= capacity`. Đăng ký / hủy / đổi số chỗ khóa dòng `events` (`FOR UPDATE`) nên bấm cùng lúc không vượt số chỗ.
- Đôn danh sách chờ: theo thứ tự đăng ký, ai vừa đủ chỗ thì vào (người cần nhiều chỗ chưa vừa không chặn người sau). Tăng số chỗ cũng đôn; giảm dưới số đã giữ → 400.
- Hủy rồi đăng ký lại: dùng lại dòng cũ (unique `event_id, user_id`), xếp cuối hàng chờ.
- Sự kiện online: `location.url` chỉ trả cho người tổ chức và người đã có chỗ; người khác nhận `url: null`.
- Thông báo: `event.registered`, `event.waitlisted`, `event.promoted`, `event.cancelled` (người tham dự); `organizer.event.registered` (người tổ chức); `followed_artist.event.published` (người theo dõi).
- Lời mời (`event_invites`): email theo mẫu Figma "Invite email" có nút "Phản hồi ngay" → `WEB_ORIGIN/events/rsvp/<token>` (DB chỉ lưu hash token). Khách chưa có tài khoản vẫn đăng ký được (lưu `guest_email` / `guest_name`). Chi tiết sự kiện có `guestStats {going, maybe, invited}`.
- Hủy sự kiện: email "… đã bị hủy" (mẫu Figma "Canceled event email") cho người được mời (trừ ai đã từ chối) và khách đăng ký bằng email. Mail gửi qua `SMTP_*` dùng chung (thư viện `libs/mail`).
- Chọn người nhận từ danh bạ CRM: FE gọi `POST /api/crm/audience/resolve` để đổi khách / nhóm / "tất cả khách" thành danh sách email rồi gửi vào `/invites`.

## CRM: danh bạ khách, email marketing, phòng xem riêng (`/api/crm/*`)

Service `crm` (cổng 3005, `crm_db`, migration `1765000000000-CrmTables`). Mọi API quản lý cần vai trò Seller/Admin
và chỉ thấy dữ liệu của chính mình (của người khác → 404).

### Danh bạ tự cập nhật

Consumer `crm.events` (một hàng đợi, idempotent qua `inbox`) nghe:

| Event | Kết quả |
| --- | --- |
| `identity.user.*`, `identity.seller_profile.upserted` | `user_summaries` (email, tên, slug nghệ sĩ) |
| `catalog.artwork.*` | `artwork_summaries` (để chọn tác phẩm cho phòng xem riêng) |
| `commerce.order.paid` | Mỗi nghệ sĩ trong đơn: thêm / cập nhật khách, +1 đơn, + tiền các dòng của nghệ sĩ đó |
| `commerce.invoice.paid` | Khách theo email / tên ghi trên hóa đơn (không cần tài khoản) |
| `social.event.registered` | Người đăng ký (kể cả danh sách chờ) → danh bạ người tổ chức, nguồn `event` |
| `social.inquiry.started` | Người dùng mở hội thoại mới với nghệ sĩ → danh bạ nghệ sĩ, nguồn `inquiry` |

Khớp khách theo tài khoản trước rồi theo email; giữ nguồn đầu tiên; khách đã hủy đăng ký vẫn giữ trạng thái; nghệ sĩ
không thành khách của chính mình. Hoàn tiền chưa trừ vào tổng chi. Dữ liệu có từ trước / event bị lỡ: `npm run sync:crm`.

### API

| Method | Đường dẫn | Ghi chú |
| --- | --- | --- |
| GET | `/api/crm/contacts?q&status&source&tag&segmentId&sort=recent\|spent\|last_order\|name&page&pageSize` | Kèm `stats` (tổng, đang nhận email, đã mua, doanh thu) |
| GET | `/api/crm/contacts/tags` | Mọi nhãn đang dùng |
| POST/GET/PATCH/DELETE | `/api/crm/contacts[/:id]` | Thêm tay (trùng email → 409). Không tự bật lại khách đã hủy đăng ký (409) |
| POST | `/api/crm/contacts/import` `{rows:[{email,fullName?,phone?,tags?}]}` | ≤ 1000 dòng; có rồi thì gộp nhãn, không đè tên / SĐT |
| POST | `/api/crm/contacts/bulk` `{ids, action: add_tag\|remove_tag\|delete, tag?}` | ≤ 500 khách |
| GET/POST/PUT/DELETE | `/api/crm/segments[/:id]` | `static` (thêm tay) hoặc `dynamic` (`rules`, AND) |
| POST | `/api/crm/segments/preview` `{rules}` | Đếm thử số khách khớp |
| POST / DELETE | `/api/crm/segments/:id/members[/:contactId]` | Chỉ nhóm tĩnh |
| GET | `/api/crm/campaigns?status` | Kèm `counts` theo trạng thái |
| GET | `/api/crm/campaigns/audience?segmentIds=a,b` | Số người sẽ nhận (khách `active`; không chọn nhóm = tất cả) |
| POST/GET/PUT/DELETE | `/api/crm/campaigns[/:id]` | `{name, subject, body, segmentIds}` — `body` chữ thường, server dựng HTML. Chỉ sửa bản nháp |
| POST | `/api/crm/campaigns/:id/send-test` | Gửi thử tới email tài khoản nghệ sĩ |
| POST | `/api/crm/campaigns/:id/schedule` `{scheduledAt?}` | Bỏ trống = gửi ngay |
| POST | `/api/crm/campaigns/:id/unschedule` · `/cancel` · `/duplicate` | |
| GET | `/api/crm/campaigns/:id/recipients?status` | Từng người: đã gửi / mở / click / lỗi |
| GET/POST/PUT/DELETE | `/api/crm/private-views[/:id]` | `{title, description?, artworks:[{artworkId,note?}], expiresAt?, maxViews?, showPrices?, allowPurchase?, password?}` |
| POST | `/api/crm/private-views/:id/rotate-link` · `/revoke` | Đổi link (link cũ hết hiệu lực) / thu hồi |
| GET / POST / DELETE | `/api/crm/private-views/:id/invitees[/:inviteeId]` | Mời `{contactIds?, emails?, addToContacts?, sendEmail?}` — gửi email mời, mỗi người 1 link `?i=` |
| POST | `/api/crm/audience/resolve` `{contactIds?, segmentIds?, allContacts?}` | Đổi lựa chọn trong modal mời thành `{recipients:[{contactId,email,name}], total}` (khách `active`, ≤ 2000) — dùng cho mời vào sự kiện |
| GET | `/api/crm/pv/:token?i=` | **Công khai.** Có mật khẩu → `{locked:true}`; hết hạn / hết lượt → 410 |
| POST | `/api/crm/pv/:token/unlock` `{password}` | **Công khai**, tối đa 10 lần / phút |
| GET · PUT | `/api/crm/site` | Nghệ sĩ: trang portfolio `{isPublished, template: classic\|gallery\|dark, accentColor: #rrggbb, headline?, about?, heroArtworkId?, featuredArtworkIds (≤ 12, tác phẩm của mình), showPrices, newsletterEnabled, newsletterTitle?, contactEmail?}` + `slug`, số người đăng ký bản tin. Xuất bản cần có hồ sơ nghệ sĩ |
| GET | `/api/crm/sites/:slug` | **Công khai** (web: `/site/:slug`). Chưa xuất bản / nghệ sĩ bị khóa → 404. Chỉ trả tác phẩm công khai; `showPrices=false` thì giá là `null` |
| POST | `/api/crm/sites/:slug/subscribe` `{email, fullName?}` | **Công khai**, tối đa 5 lần / phút. Vào danh bạ (nguồn `website`, nhãn "bản tin"); người đã hủy nhận thư đăng ký lại thì nhận lại. Luôn trả `{ok:true}` (không lộ email đã có). Ô ẩn `website` là bẫy bot |

### Gửi email chiến dịch

- Job chạy trong service crm mỗi 10 giây (`CAMPAIGN_WORKER_ENABLED`): chiến dịch đến giờ → chốt danh sách người nhận
  (tính lại nhóm động) → gửi từng lượt `CAMPAIGN_BATCH_SIZE` email (`FOR UPDATE SKIP LOCKED`, chạy nhiều instance không
  gửi trùng) → hết người chờ thì `sent`. Khách hủy đăng ký giữa chừng → người nhận đó `failed`.
- Mỗi email: link bọc qua `/api/crm/t/:id/click` (chỉ chuyển tới http/https), ảnh 1x1 theo dõi mở, chân trang + header
  `List-Unsubscribe` dẫn tới `/api/crm/unsubscribe/:contactId` (GET hiện trang xác nhận, POST mới hủy — tránh trình
  quét mail tự hủy). Mọi link ký HMAC bằng `CRM_LINK_SECRET`; `PUBLIC_API_ORIGIN` phải là địa chỉ gateway mà người nhận
  mở được.
- Dùng chung cấu hình `SMTP_*` với identity; để trống `SMTP_HOST` thì chỉ ghi log. Số "đã mở" chỉ là ước lượng (nhiều
  ứng dụng mail chặn ảnh hoặc tự tải trước).

## Quản trị (`/api/admin/*`, chỉ admin) + báo cáo vi phạm (`/api/reports`)

Trang `/admin` trên web: **Tổng quan**, **Người dùng**, **Xác minh nghệ sĩ**, **Kiểm duyệt**, Hoàn tiền, Chi trả nghệ sĩ, Mã giảm giá sàn. Mỗi service tự giữ phần quản trị của mình (gateway định tuyến theo prefix):

| Method | Path | Service | Mô tả |
| --- | --- | --- | --- |
| GET | `/api/admin/users?q&role&status&sort&page` | identity | Tìm theo tên / email / tên nghệ sĩ; lọc vai trò, bị khóa |
| GET | `/api/admin/users/stats?days=7..90` | identity | Tổng theo vai trò, đăng ký mới theo ngày, chờ xác minh |
| GET | `/api/admin/users/:id` | identity | Chi tiết + hồ sơ nghệ sĩ + lịch sử quản trị |
| PATCH | `/api/admin/users/:id/status` `{status, reason}` | identity | Khóa (bắt buộc lý do) / mở khóa. Khóa: thu hồi mọi refresh token, chặn đăng nhập, phát `identity.user.updated` + `identity.seller_profile.upserted` (`ownerActive=false`) => catalog ẩn tác phẩm, social ẩn sự kiện. Không tự khóa mình, không khóa admin |
| PATCH | `/api/admin/users/:id/role` `{role}` | identity | Đổi vai trò (seller cần có hồ sơ nghệ sĩ), buộc đăng nhập lại |
| GET | `/api/admin/sellers/verifications?status&q` | identity | Hàng chờ xác minh (yêu cầu cũ nhất trước) |
| PATCH | `/api/admin/sellers/:profileId/verification` `{status, note}` | identity | Duyệt / từ chối (bắt buộc lý do — nghệ sĩ thấy trong `GET /api/sellers/me` và gửi lại được) |
| GET | `/api/admin/audit-logs?targetId` | identity | Nhật ký thao tác (`admin_audit_logs`) |
| GET | `/api/admin/sales/stats?days` | commerce | GMV, đơn đã thanh toán, phí sàn, đã hoàn, theo ngày, nghệ sĩ bán chạy, việc cần xử lý (hoàn tiền, chi trả, đơn trễ gửi hàng) |
| GET | `/api/admin/artworks?q&status&moderation&sellerId` · `GET .../stats` · `GET .../:id` | catalog | Danh sách tác phẩm (kể cả nháp) để kiểm duyệt |
| PATCH | `/api/admin/artworks/:id/moderation` `{hidden, reason}` | catalog | Ẩn (bắt buộc lý do) / hiện lại. Ẩn => `catalog.artwork.archived` (`reason=moderated`), không mua được; người bán thấy lý do, không đăng lại được |
| POST | `/api/reports` `{targetType, targetId, reason, note?}` | social | Người dùng báo cáo tác phẩm / sự kiện / bình luận / tài khoản (không báo cáo của mình; trùng thì trả lại báo cáo cũ; ≤ 20 / ngày) |
| GET | `/api/admin/reports?status&targetType` · `GET .../stats` · `GET .../:type/:id` | social | Báo cáo gộp theo đối tượng (kèm xem trước nội dung, chủ nội dung) |
| POST | `/api/admin/reports/resolve` `{targetType, targetId, resolution, note}` | social | `content_hidden` (sự kiện bị ẩn / bình luận bị gỡ tại đây; tác phẩm thì ẩn ở catalog trước) · `user_suspended` (khóa ở identity trước) · `no_action`. Báo cho người báo cáo + chủ nội dung |
| PATCH | `/api/admin/content/events/:id` `{hidden, reason}` | social | Ẩn / hiện lại sự kiện |

Ghi chú:
- Access token của người bị khóa vẫn dùng được tới khi hết hạn (`JWT_ACCESS_TTL_SECONDS`, mặc định 15 phút); refresh bị chặn ngay.
- Kỳ thống kê = `days` ngày gần nhất theo giờ Việt Nam, tính cả hôm nay.
- Nghệ sĩ gửi yêu cầu xác minh ở trang **Hồ sơ** (`POST /api/sellers/me/verification-request`).

## Thống kê của nghệ sĩ (trang **Tổng quan** `/studio/summary`)

Mỗi khối lấy từ service sở hữu dữ liệu; kỳ `days` = 7..90 ngày gần nhất theo giờ Việt Nam, tính cả hôm nay.

| Method | Path | Service | Mô tả |
| --- | --- | --- | --- |
| GET | `/api/seller-stats/me?days` | commerce | Nghệ sĩ: doanh thu (giá bán, gồm đơn giỏ hàng đã trả + hóa đơn đã trả), thực nhận từ đơn, số đơn / hóa đơn, tác phẩm đã bán, khách mua, đơn chờ gửi, theo ngày, bán chạy + các số công khai bên dưới |
| GET | `/api/seller-stats/:sellerId` | commerce | Công khai (khối "Sales Statistics" trên trang nghệ sĩ): số lần bán tác phẩm, giá trung bình / trung vị, 5 lần bán gần nhất. Không lộ doanh thu |
| GET | `/api/artworks/mine/summary?days` | catalog | Nghệ sĩ: tác phẩm theo trạng thái, lượt xem theo ngày (`artwork_view_days`), tym / bình luận, xem nhiều nhất |
| GET | `/api/social-stats/me?days` | social | Nghệ sĩ: người theo dõi (tổng, mới theo ngày), lượt đăng ký sự kiện trong kỳ (tính cả khách đi kèm), sự kiện sắp tới |

Lượt xem: mỗi lần mở `GET /api/artworks/:id` (không phải chủ tác phẩm) cộng 1 vào `artworks.view_count` và `artwork_view_days`.
