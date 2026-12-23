FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY prisma ./prisma

ENV NODE_ENV=production
ENV PORT=5000
ENV HOST=0.0.0.0
ENV SERVE_FRONTEND=false

EXPOSE 5000

CMD ["npm", "start"]
