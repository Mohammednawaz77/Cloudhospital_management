FROM node:20-bookworm

WORKDIR /app
COPY . .

RUN cd backend && npm ci && npm run build
RUN cd frontend && npm ci && npm run build

WORKDIR /app/backend
ENV NODE_ENV=production
EXPOSE 3000

CMD ["sh", "-c", "npx prisma db push --schema=../database/schema.prisma && node dist/src/main"]