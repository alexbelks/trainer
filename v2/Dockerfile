FROM node:20-bookworm-slim AS dependencies

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json ./
RUN npm install --omit=dev

FROM node:20-bookworm-slim

WORKDIR /app

COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json server.js ./
COPY client ./client

RUN mkdir -p /data

ENV TRAINER_V2_HOST=0.0.0.0 \
    TRAINER_V2_PORT=8082 \
    TRAINER_V2_DATABASE=/data/trainer-v2.db \
    TRAINER_V2_BLOB_ROOT=/data/blobs

VOLUME ["/data"]
EXPOSE 8082

CMD ["node", "server.js"]
