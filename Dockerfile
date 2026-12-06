FROM node:22-slim

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=10000

COPY server.mjs rules.mjs bus-words.mjs questions.json ./
COPY data ./data
COPY public ./public

EXPOSE 10000
CMD ["node", "server.mjs"]
