from flask import Flask, jsonify, request, send_from_directory
from pathlib import Path
import os

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 12 * 1024 * 1024
MODEL_PATH = Path(os.getenv("EWASTE_MODEL_PATH", "models/e_waste.pt"))

@app.get("/")
def home():
    return send_from_directory("fresh", "index.html")

@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "model_configured": MODEL_PATH.is_file()})

@app.post("/api/inspect-frame")
def inspect_frame():
    frame = request.files.get("frame")
    if frame is None or not frame.mimetype.startswith("image/"):
        return jsonify({"status": "invalid_input", "detections": []}), 400
    if not MODEL_PATH.is_file():
        return jsonify({"status": "model_unavailable", "detections": [],
                        "message": "No trained e-waste model installed; no predictions generated."})
    return jsonify({"status": "model_adapter_required", "detections": [],
                    "message": "A validated inference adapter and class map are required."}), 501

@app.errorhandler(413)
def too_large(_):
    return jsonify({"status": "error", "message": "Image exceeds 12 MB"}), 413

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)))
