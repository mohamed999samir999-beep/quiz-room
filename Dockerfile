FROM node:22-slim

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=10000

COPY server.mjs rules.mjs questions.json ./
COPY public ./public

EXPOSE 10000
CMD ["node", "server.mjs"]
