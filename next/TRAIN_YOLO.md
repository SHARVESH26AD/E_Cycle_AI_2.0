# Train the E-Cycle AI YOLO model

The app already contains Ultralytics YOLO tracking code. The 2-second live detection loop activates only after a trained `.pt` model is installed.

## Important distinction
`e-waste-dataset-r0ojc/43` is the hosted Roboflow inference model identifier. It is not by itself a dataset download address or local `.pt` weights file. Training requires the dataset workspace, project slug, and version.

## Train using Google Colab with a GPU
1. Open Google Colab and create a new notebook.
2. Choose Runtime → Change runtime type → T4 GPU, if available.
3. Upload `train_yolo.py` from this folder.
4. Install: `pip install ultralytics roboflow`.
5. Set these environment variables privately in the notebook: `ROBOFLOW_API_KEY`, `ROBOFLOW_WORKSPACE`, `ROBOFLOW_PROJECT`, `ROBOFLOW_VERSION`.
6. Run `python train_yolo.py`. It creates `models/ewaste_best.pt`.

## Install on Render
Put the trained weights at a persistent file location accessible to the service and set `MODEL_PATH` to its exact absolute path in Render → Environment. Do not put a large weights file in GitHub unless it is below GitHub file-size limits. Render Free memory/CPU may be too limited for fast inference; measure real latency.

## What the 2-second loop does
When `/health` reports `local_model: true`, the browser calls `/api/track` every 2 seconds while the camera is active. YOLO `.track(..., persist=True)` returns actual detections, confidence and tracking IDs. Without trained weights, real live detections are not possible.