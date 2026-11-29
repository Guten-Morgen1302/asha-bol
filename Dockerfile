FROM node:20-alpine
WORKDIR /app
# No dependencies to install: the app uses only Node built-ins.
COPY package.json ./
COPY server.js ./
COPY shared ./shared
COPY src ./src
COPY public ./public
COPY data ./data
COPY scripts ./scripts
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data
RUN mkdir -p /data && chown -R node:node /data /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=5 CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server.js"]
