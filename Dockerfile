FROM node:22-slim

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

# prisma generate не підключається до БД, тому достатньо фіктивного рядка підключення
RUN DATABASE_URL="postgresql://build:build@localhost:5432/build" npx prisma generate

EXPOSE 3000

# міграції -> початкові дані (лише якщо БД порожня) -> запуск API
CMD ["sh", "-c", "npx prisma migrate deploy && npx tsx prisma/seed.ts && npx tsx src/index.ts"]
