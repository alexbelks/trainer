FROM python:3.12-slim

RUN pip install --no-cache-dir "piper-tts[http]"
RUN mkdir -p /data \
  && cd /data \
  && python3 -m piper_tts.download_voices en_US-lessac-medium

EXPOSE 5000

CMD ["python3", "-m", "piper_tts.http_server", "-m", "en_US-lessac-medium", "--data-dir", "/data", "--host", "0.0.0.0", "--port", "5000"]
