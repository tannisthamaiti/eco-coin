FROM python:3.12-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg tzdata \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir --root-user-action=ignore -r requirements.txt

COPY worker.py stanzas.json ./

# The model is NOT baked in: it is mounted read-only at /models (see README.md).
ENV MODEL_PATH=/models/mms_fa_int8.pt \
    PYTHONUNBUFFERED=1
CMD ["python", "worker.py"]
