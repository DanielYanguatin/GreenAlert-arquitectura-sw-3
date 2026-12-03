# Microservicio Asistente IA (Node.js 24). Sin dependencias de terceros: no requiere npm ci.
# Imagen mínima, versión fijada y ejecución como usuario sin privilegios.
FROM node:24.11.1-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src
USER node
EXPOSE 8090
CMD ["node", "src/server.js"]
