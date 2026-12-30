# Multi-stage Dockerfile for double-generator (Frontend SPA + Node.js MCP Bridge Server)
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .
RUN npm run build && npm run build:server

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV MCP_ENABLED=true
ENV MCP_SESSION_TTL_MINUTES=15
ENV MCP_MAX_PAYLOAD_MB=50

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server-dist ./server-dist

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -qO- http://127.0.0.1:8080/api/mcp/info >/dev/null || exit 1

CMD ["node", "server-dist/index.mjs"]
