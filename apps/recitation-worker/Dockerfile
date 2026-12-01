FROM python:3.12-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg tzdata libegl1 libgles2 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir --root-user-action=ignore -r requirements.txt

# Face model for the gaze check (gaze.py), 3.7 MB.
ADD https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task /app/face_landmarker.task

COPY worker.py gaze.py audioprint.py tree.py stanzas.json tree_system.md tree_prompt.md ./

# The model is NOT baked in: it is mounted read-only at /models (see README.md).
ENV MODEL_PATH=/models/mms_fa_int8.pt \
    PYTHONUNBUFFERED=1
CMD ["python", "worker.py"]
