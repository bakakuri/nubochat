FROM node:22-alpine
WORKDIR /app
COPY server ./server
COPY public ./public
RUN mkdir /data && chown node:node /data
USER node
ENV DATA_DIR=/data PORT=3000
CMD ["node", "--disable-warning=ExperimentalWarning", "server/server.js"]
