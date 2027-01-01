# E-Cycle AI 3.0

A separate, new E-Cycle AI web application. Flask backend, responsive dark UI, account sign-in, conversational AI, camera capture, video recording, and model-backed still-image analysis.

## Deploy on Render
- Root directory: `next`
- Runtime: Python
- Build: `pip install -r requirements.txt`
- Start: `gunicorn app:app`
- Health check: `/health`

## Required environment variables
- `ECYCLE_SECRET_KEY`: strong random session secret.
- `GROQ_API_KEY`: enables conversational AI.
- `GROQ_MODEL`: optional; defaults to `llama-3.3-70b-versatile`.
- `ROBOFLOW_API_KEY`: optional hosted still-image inference.
- `ROBOFLOW_MODEL_ID`: optional; defaults to `e-waste-dataset-r0ojc/43`.
- `MODEL_PATH`: optional filesystem path to a trained Ultralytics YOLO .pt file.
- `DATABASE_PATH`: optional persistent SQLite path.

## Honest capability notes
The camera preview, still capture, upload, and browser recording are implemented. Real object detections require a configured model. Actual persistent YOLO tracking requires the trained model weights; the current dataset/model identifier is not a .pt artifact. The live camera is not falsely labelled as tracking when weights are absent. Browser speech features depend on installed voices and recognition support. Google OAuth is not configured; username/password authentication is provided.

For durable accounts and history, attach persistent storage or a managed database before production use. The default SQLite file on a free ephemeral instance is not guaranteed to persist across redeploys.
