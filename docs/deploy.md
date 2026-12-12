# Triển khai Artium bằng Docker Compose

Toàn bộ hệ thống chạy trên **một máy chủ Linux** bằng `docker-compose.prod.yml`:

```
Internet ──HTTPS──► reverse proxy (Caddy / Nginx / Cloudflare Tunnel)
                        │  http://127.0.0.1:${FRONTEND_PORT}
                        ▼
                 frontend (nginx) ── web tĩnh (SPA)
                        │  /api/*
                        ▼
                 gateway :3000 ──► identity :3001 · catalog :3002 · commerce :3003 · social :3004 · crm :3005
                                        │                          │
                                  postgres (5 database)      rabbitmq (event giữa các service)
```

- Chỉ container `frontend` mở cổng ra máy chủ. Postgres, RabbitMQ, gateway và các service chỉ nằm trong mạng docker.
- Một image backend dùng chung (`be/Dockerfile`), mỗi container chọn app bằng biến `APP`.
- Mỗi service **tự chạy migration** của database mình khi khởi động (`DB_MIGRATIONS_RUN=true`).
- Ảnh tác phẩm lưu trên Cloudinary (trình duyệt tải thẳng lên), máy chủ không cần ổ đĩa cho ảnh.

## 1. Chuẩn bị máy chủ

- Linux (Ubuntu 22.04+), **2 vCPU / 4 GB RAM** trở lên (6 tiến trình Node + Postgres + RabbitMQ), 20 GB đĩa.
- Docker Engine + Docker Compose v2: <https://docs.docker.com/engine/install/>.
- Một tên miền trỏ (bản ghi A) về IP máy chủ, ví dụ `artium.example.com`.
- Tài khoản dịch vụ ngoài:
  - **Cloudinary** (bắt buộc để đăng ảnh tác phẩm).
  - **VNPay** — cổng thanh toán chính. Sandbox đăng ký miễn phí tại <https://sandbox.vnpayment.vn/devreg/>.
  - **SMTP** để gửi email (Gmail + mật khẩu ứng dụng, Brevo, Mailgun…).
  - Google OAuth client (tùy chọn, cho nút đăng nhập Google).

## 2. Lấy mã nguồn và tạo cấu hình

```bash
git clone https://github.com/PhamNam342/cnweb_artium.git
cd cnweb_artium
cp production.env.example production.env
```

Sửa `production.env` (mọi biến đều có chú thích trong file). Các biến **bắt buộc**:

| Biến | Giá trị |
| --- | --- |
| `WEB_ORIGIN`, `PUBLIC_API_ORIGIN` | `https://<tên miền của bạn>` (không có `/` cuối) |
| `POSTGRES_PASSWORD`, `RABBITMQ_PASSWORD` | chuỗi ngẫu nhiên |
| `JWT_ACCESS_SECRET`, `CRM_LINK_SECRET` | hai chuỗi ngẫu nhiên khác nhau, ≥ 32 ký tự |
| `CLOUDINARY_*` | lấy ở Cloudinary Console → API Keys |
| `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` | email VNPay gửi khi đăng ký sandbox |
| `SMTP_*`, `MAIL_FROM` | thông tin máy chủ gửi mail |

Tạo chuỗi ngẫu nhiên:

```bash
openssl rand -hex 32
```

`production.env` chứa bí mật và đã nằm trong `.gitignore` — **không commit file này**.

## 3. Build và chạy

```bash
docker compose -f docker-compose.prod.yml --env-file production.env up -d --build
```

Lần đầu mất vài phút (build backend + frontend). Thứ tự khởi động được compose lo: Postgres và RabbitMQ khỏe →
5 service chạy migration rồi khỏe → gateway → frontend.

Kiểm tra:

```bash
docker compose -f docker-compose.prod.yml --env-file production.env ps
curl http://127.0.0.1:8080/api/health
```

Mọi container phải ở trạng thái `healthy`; `/api/health` trả trạng thái từng service.

Mở `http://<IP máy chủ>:8080` để thử nhanh (cần đặt `FRONTEND_BIND=0.0.0.0`; mặc định cổng 8080 chỉ mở cho chính máy đó). Khi thử bằng `http://` (chưa có HTTPS), đặt tạm `COOKIE_SECURE=false`
và `WEB_ORIGIN=http://<IP>:8080`, nếu không trình duyệt sẽ không giữ phiên đăng nhập.

### Dữ liệu mẫu (tùy chọn, chỉ cho bản demo)

```bash
docker compose -f docker-compose.prod.yml --env-file production.env --profile tools run --rm seed
```

Lệnh tạo các tài khoản mẫu (mật khẩu `Artium123`, ví dụ `admin@artium.vn`). **Đổi mật khẩu admin ngay sau khi đăng
nhập**, hoặc không chạy seed nếu đây là bản dùng thật.

## 4. HTTPS bằng reverse proxy

Cách đơn giản nhất là **Caddy** (tự xin và gia hạn chứng chỉ Let's Encrypt). Cài Caddy trên máy chủ rồi đặt
`/etc/caddy/Caddyfile`:

```
artium.example.com {
    encode gzip
    reverse_proxy 127.0.0.1:8080
}
```

```bash
sudo systemctl reload caddy
```

Caddy tự chuyển WebSocket (tin nhắn thời gian thực ở `/api/realtime`). Nếu dùng Nginx riêng làm reverse proxy,
thêm `proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade";` và `proxy_read_timeout 1h;`
cho `location /api/realtime` (giống `FE/nginx.conf`).

Mở cổng 80 và 443 trên tường lửa; **không** mở 8080 ra Internet.

Không có IP công khai (máy ở nhà / phòng lab)? Dùng **Cloudflare Tunnel** (`cloudflared tunnel --url http://localhost:8080`)
và đặt `WEB_ORIGIN` theo tên miền của tunnel.

## 5. Cấu hình dịch vụ ngoài theo tên miền

- **VNPay**: trên trang quản lý merchant, khai **IPN URL** `https://<tên miền>/api/webhooks/vnpay`. URL người mua quay
  về (`https://<tên miền>/payments/vnpay/return`) được backend tự gửi theo `WEB_ORIGIN`. Khi chuyển sang bản thật, đổi
  `VNPAY_PAYMENT_URL`, `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` sang thông tin production VNPay cấp, và giữ
  `PAYMENT_MOCK_ENABLED=false`.
  Sandbox không trừ tiền thật — **đừng quét mã QR sandbox bằng app ngân hàng thật**; dùng thẻ test NCB trên trang demo
  của VNPay.
- **Google đăng nhập**: thêm `https://<tên miền>` vào *Authorized JavaScript origins* của OAuth client.
  `GOOGLE_CLIENT_ID` được nhúng vào web lúc build, nên đổi biến này thì phải build lại frontend
  (`up -d --build frontend`).
- **Email marketing**: link mở thư / hủy nhận thư dùng `PUBLIC_API_ORIGIN`; nên đặt bản ghi SPF/DKIM cho tên miền
  gửi thư để tránh vào thư rác.

## 6. Vận hành

Đặt alias cho gọn:

```bash
alias dc='docker compose -f docker-compose.prod.yml --env-file production.env'
```

| Việc | Lệnh |
| --- | --- |
| Xem log một service | `dc logs -f --tail=200 commerce` |
| Khởi động lại một service | `dc restart crm` |
| Cập nhật phiên bản mới | `git pull` rồi `dc up -d --build` (migration mới tự chạy) |
| Dừng tất cả (giữ dữ liệu) | `dc down` |
| Vào Postgres | `dc exec postgres psql -U artium -d commerce_db` |
| Giao diện RabbitMQ | `dc exec rabbitmq rabbitmq-diagnostics status` (giao diện web không mở ra ngoài) |

Log mỗi container được giới hạn 5 file × 10 MB.

### Sao lưu và khôi phục

Sao lưu cả 5 database (nên đặt cron hằng ngày và chép file ra nơi khác):

```bash
mkdir -p backups
for db in identity_db catalog_db commerce_db social_db crm_db; do
  dc exec -T postgres pg_dump -U artium -Fc "$db" > "backups/$db-$(date +%F).dump"
done
```

Khôi phục một database (service đó phải dừng trước):

```bash
dc stop commerce
dc exec -T postgres pg_restore -U artium -d commerce_db --clean --if-exists < backups/commerce_db-2026-12-12.dump
dc start commerce
```

`dc down -v` **xóa luôn volume dữ liệu** — chỉ dùng khi muốn làm lại từ đầu.

## 7. Lỗi hay gặp

| Hiện tượng | Nguyên nhân / cách sửa |
| --- | --- |
| `required variable POSTGRES_PASSWORD is missing` | Chưa điền trong `production.env` hoặc quên `--env-file production.env` |
| Service khởi động lại liên tục, log `"JWT_ACCESS_SECRET" length must be at least 32` | Bí mật quá ngắn — tạo lại bằng `openssl rand -hex 32` |
| Log crm: `CRM_LINK_SECRET` không hợp lệ | Production bắt buộc đặt chuỗi riêng (≥ 32 ký tự), không dùng giá trị mặc định của dev |
| Đăng nhập xong bị đăng xuất ngay | Đang chạy `http://` mà `COOKIE_SECURE=true`, hoặc `WEB_ORIGIN` khác địa chỉ đang mở |
| Thanh toán báo "Chưa cấu hình cổng thanh toán" | Thiếu `VNPAY_TMN_CODE` / `VNPAY_HASH_SECRET` (và `PAYMENT_MOCK_ENABLED=false`) |
| Đăng ảnh tác phẩm lỗi | Sai `CLOUDINARY_*` |
| Tin nhắn không tự hiện, phải tải lại trang | Reverse proxy chặn WebSocket — xem mục 4; kiểm tra tab Network → WS `/api/realtime` |
| Không nhận được email | `SMTP_HOST` trống (mail chỉ in ra log) hoặc sai thông tin SMTP — xem `dc logs identity` |
| Database bị tạo thiếu sau khi đổi `POSTGRES_USER` | Script tạo database chỉ chạy lần đầu khởi tạo volume; dùng lại user cũ hoặc `dc down -v` (mất dữ liệu) |
