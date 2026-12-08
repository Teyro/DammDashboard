FROM node:22-alpine
ENV NODE_ENV=production PORT=8080 DATEN=/daten
WORKDIR /app
COPY package.json server.mjs LICENSE ./
COPY lib ./lib
COPY public ./public
RUN mkdir -p /daten && chown node:node /daten
USER node
VOLUME /daten
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
CMD ["node", "server.mjs"]
