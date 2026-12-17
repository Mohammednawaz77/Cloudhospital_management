FROM node:24-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev || npm install

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3001
ENV DB_PATH=/app/data/cloudhospital.db

EXPOSE 3001

CMD ["node", "--experimental-sqlite", "server/index.js"]