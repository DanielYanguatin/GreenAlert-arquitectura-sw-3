# Microservicio de Notificaciones (Node.js 24). Multietapa: dependencias de producción desde el
# lockfile y una imagen final ejecutada como usuario sin privilegios.
FROM node:24.11.1-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:24.11.1-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src
USER node
EXPOSE 8091
CMD ["node", "src/server.js"]
