FROM node:24-bookworm-slim

WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

COPY backend/src ./src
COPY backend/scripts ./scripts
COPY backend/database ./database
COPY frontend /app/frontend

EXPOSE 3000
CMD ["node", "src/server.js"]
