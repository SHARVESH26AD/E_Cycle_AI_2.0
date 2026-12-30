# E-Cycle AI — Universal rebuild

Responsive e-waste inspection prototype for desktop, tablet and mobile.

## Detection
- Uses Ultralytics YOLO + ByteTrack.
- If `models/ewaste_best.pt` (or `EWASTE_MODEL_PATH`) exists, it loads that specialist model.
- Otherwise it automatically downloads and runs the free pretrained YOLOv8n COCO model. This can detect some ordinary visible objects such as laptops, cell phones, TVs, keyboards and mice. It is a useful baseline, **not** an e-waste-trained model.
- Component-level and damage detection (PCB, battery, swollen battery, cracked display, copper wire, etc.) requires a labelled specialist dataset and trained weights. The app must not claim these are detected unless the model contains those classes.
- API routes: `/api/health`, `/api/inspect`, `/api/inspect-frame`, `/api/model`.

## Free prototype features
- Dashboard, live inspection, AI conversation, history, analytics and settings.
- Camera sampling every two seconds, with non-overlapping inference requests.
- Local IndexedDB memory for images, inspections and chat threads.
- Browser speech recognition and speech synthesis.
- Text translation through Google's public web translation endpoint when available; it may be rate-limited or unavailable. Voice quality and language depend on device-installed voices.
- Indicative INR reference bands only; not live scrap-market quotations.

## Run locally
Python 3.12 recommended:
```bash
cd universal
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python app.py
``

## Model training
To identify e-waste components and visible damage, train a YOLO model on labelled images with train/validation/test splits, multiple camera angles, lighting conditions, backgrounds and object scales. Include separate labels for every component/condition. Place the resulting Ultralytics `.pt` file at `universal/models/ewaste_best.pt` or set `EWASTE_MODEL_PATH`.

## Hosting constraints
Render Free is suitable for a prototype, but CPU inference can be slow and memory-limited. Files uploaded to an ephemeral filesystem may disappear after restart. Two-second sampling is not a guarantee that every fast-moving conveyor item will be captured. For reliable conveyor operation, use an edge computer near the camera and a validated specialist model.
