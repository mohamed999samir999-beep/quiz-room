FROM node:22-slim

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=7860

COPY server.mjs rules.mjs questions.json ./
COPY public ./public

EXPOSE 7860
CMD ["node", "server.mjs"]
