FROM python:3.12-alpine

WORKDIR /app
COPY server.py index.html styles.css srs.js app.js sync.js words.json word-frequency-index.json irregular-verbs.json manifest.webmanifest icon.svg DATA_SOURCES.md ./

RUN adduser -D trainer && mkdir -p /data && chown -R trainer:trainer /app /data
USER trainer

ENV TRAINER_HOST=0.0.0.0 \
    TRAINER_PORT=8080 \
    TRAINER_DATABASE=/data/trainer.db \
    TRAINER_COOKIE_SECURE=1

VOLUME ["/data"]
EXPOSE 8080
CMD ["python", "server.py"]
