"""Train a small local YOLO model for E-Cycle AI 3.0.
Run in Google Colab or a GPU machine, not on the Render Free web service.
Required environment variables: ROBOFLOW_API_KEY, ROBOFLOW_WORKSPACE,
ROBOFLOW_PROJECT, ROBOFLOW_VERSION.
The hosted model ID e-waste-dataset-r0ojc/43 is not enough to identify the dataset.
"""
import os, shutil
from pathlib import Path
from roboflow import Roboflow
from ultralytics import YOLO

required = ["ROBOFLOW_API_KEY", "ROBOFLOW_WORKSPACE", "ROBOFLOW_PROJECT", "ROBOFLOW_VERSION"]
missing = [key for key in required if not os.getenv(key)]
if missing:
    raise SystemExit("Missing settings: " + ", ".join(missing) + ". Get dataset workspace/project/version from Roboflow.")

rf = Roboflow(api_key=os.environ["ROBOFLOW_API_KEY"])
project = rf.workspace(os.environ["ROBOFLOW_WORKSPACE"]).project(os.environ["ROBOFLOW_PROJECT"])
version = project.version(int(os.environ["ROBOFLOW_VERSION"]))
dataset = version.download("yolov8")
data_yaml = Path(dataset.location) / "data.yaml"
if not data_yaml.exists(): raise SystemExit(f"Missing dataset config: {data_yaml}")

model = YOLO("yolov8n.pt")
model.train(data=str(data_yaml), epochs=int(os.getenv("YOLO_EPOCHS", "80")),
            imgsz=int(os.getenv("YOLO_IMGSZ", "640")), batch=int(os.getenv("YOLO_BATCH", "8")),
            patience=15, project="runs/ecycle", name="yolov8n-ewaste", exist_ok=True)
best = Path("runs/ecycle/yolov8n-ewaste/weights/best.pt")
if not best.exists(): raise SystemExit("Training did not produce best.pt")
out = Path("models/ewaste_best.pt"); out.parent.mkdir(parents=True, exist_ok=True)
shutil.copy2(best, out)
print(f"SUCCESS: trained weights saved to {out.resolve()}")