# Một image cho mọi app; chọn app khi chạy bằng biến APP (identity | catalog | commerce | social | crm | gateway).
#   deps       : cài đủ dependency (cả dev) — dùng chung cho các stage sau
#   tools      : mã nguồn + ts-node, để chạy script một lần (seed, sync, migrate) — xem docker-compose.prod.yml
#   builder    : build dist rồi bỏ devDependencies
#   production : image chạy app, user node, không có mã nguồn TypeScript
FROM node:22-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci

FROM deps AS tools
COPY . .
CMD ["npm", "run", "seed"]

FROM tools AS builder
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS production
ENV NODE_ENV=production
WORKDIR /app
COPY --from=builder --chown=node:node /app/package*.json ./
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/scripts ./scripts
USER node
EXPOSE 3000-3005
# Kiểm tra sống: GET /api/health trên cổng của app (gateway dùng GATEWAY_PORT).
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD node -e "const p=process.env.APP==='gateway'?(process.env.GATEWAY_PORT||3000):process.env.PORT;fetch('http://127.0.0.1:'+p+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "scripts/start-prod.js"]
