from flask import Flask, jsonify, request, render_template
from pathlib import Path
from datetime import datetime, timezone
import os
app=Flask(__name__); app.config["MAX_CONTENT_LENGTH"]=320*1024*1024
CUSTOM_MODEL=Path(os.getenv("EWASTE_MODEL_PATH","models/ewaste_best.pt")); FALLBACK_MODEL="yolov8n.pt"; MODEL=CUSTOM_MODEL; detector=None; battery_detector=None; model_error=""; detector_source="not_loaded"
PRICE={"laptop":(250,1800),"mobile phone":(80,900),"smartphone":(80,900),"circuit board":(120,900),"pcb":(120,900),"motherboard":(150,1200),"battery":(0,180),"lithium battery":(0,250),"copper wire":(80,450),"cable":(20,180),"charger":(10,100),"adapter":(15,120),"monitor":(100,700),"keyboard":(10,90),"mouse":(5,50),"hard drive":(30,300),"ssd":(20,250),"ram":(40,350),"printer":(50,500),"router":(20,180)}
def load():
 global detector,battery_detector,model_error,detector_source
 if detector:return detector
 try:
  from ultralytics import YOLO
  if CUSTOM_MODEL.is_file():
   detector=YOLO(str(CUSTOM_MODEL));detector_source="custom_e_waste";model_error=""
  else:
   detector=YOLO(FALLBACK_MODEL);detector_source="general_coco_fallback";model_error="General pretrained detector active. Upload a specialist e-waste model for component-level classes."
  try:
   from huggingface_hub import hf_hub_download
   battery_path=hf_hub_download(repo_id="Aun3223/e-waste-battery-anomaly-detection-yolov8n",filename="best.pt")
   battery_detector=YOLO(battery_path)
  except Exception:
   battery_detector=None
  return detector
 except Exception as e:model_error=f"{type(e).__name__}: {e}";return None
@app.get("/")
def home():return render_template("index.html")
@app.get("/api/health")
def health():return jsonify({"status":"ok","model_ready":bool(detector is not None or CUSTOM_MODEL.is_file()),"specialist_model_ready":CUSTOM_MODEL.is_file(),"fallback_available":True,"model_loaded":detector is not None,"detector":"YOLO + ByteTrack","model_source":detector_source,"model_error":model_error or ("General COCO fallback will be used until specialist weights are uploaded." if not CUSTOM_MODEL.is_file() else ("Models load automatically on the first inspection." if detector is None else ""))})
@app.post("/api/model")
def upload_model():
 global detector,battery_detector,model_error,detector_source
 f=request.files.get("model")
 if not f or not f.filename.lower().endswith(".pt"):return jsonify({"error":"Upload a trained Ultralytics YOLO .pt weights file."}),400
 MODEL.parent.mkdir(parents=True,exist_ok=True);tmp=MODEL.with_suffix(".uploading");f.save(tmp);tmp.replace(MODEL);detector=None;battery_detector=None;detector_source="custom_e_waste"
 if not load():return jsonify({"error":model_error}),422
 return jsonify({"status":"loaded","model_ready":True})
@app.post("/api/inspect")
@app.post("/api/inspect-frame")
def inspect():
 f=request.files.get("image")
 if not f or not f.mimetype or not f.mimetype.startswith("image/"):return jsonify({"error":"A valid image is required."}),400
 y=load()
 if not y:return jsonify({"error":model_error or "Trained model unavailable."}),503
 try:
  import numpy as np,io
  from PIL import Image
  frame=np.array(Image.open(io.BytesIO(f.read())).convert("RGB"))
  results=y.track(source=frame,persist=True,tracker="bytetrack.yaml",conf=float(os.getenv("YOLO_CONF","0.15")),imgsz=int(os.getenv("YOLO_IMGSZ","416")),max_det=60,verbose=False)
  out=[]
  for r in results:
   for b in (r.boxes or []):
    cls=int(b.cls[0].item());label=str(r.names.get(cls,cls));conf=float(b.conf[0].item());tid=int(b.id[0].item()) if b.id is not None else None
    p=PRICE.get(label.lower())
    out.append({"label":label,"confidence":conf,"track_id":tid,"bbox":[round(float(x),1) for x in b.xyxy[0].tolist()],"value_inr":{"low":p[0],"high":p[1]} if p else None})
  if battery_detector:
   try:
    br=battery_detector.predict(source=frame,conf=0.18,imgsz=int(os.getenv("YOLO_IMGSZ","416")),max_det=30,verbose=False)
    for r in br:
     for b in (r.boxes or []):
      cls=int(b.cls[0].item());label=str(r.names.get(cls,cls));conf=float(b.conf[0].item())
      p=PRICE.get(label.lower())
      out.append({"label":label,"confidence":conf,"track_id":None,"bbox":[round(float(x),1) for x in b.xyxy[0].tolist()],"value_inr":{"low":p[0],"high":p[1]} if p else None,"model":"battery-specialist"})
   except Exception:pass
  return jsonify({"status":"ok","detections":out,"detector":"YOLO + ByteTrack","model_source":detector_source,"battery_specialist":bool(battery_detector),"timestamp":datetime.now(timezone.utc).isoformat()})
 except Exception as e:return jsonify({"error":f"Inference failed: {type(e).__name__}: {e}"}),500
@app.errorhandler(413)
def too_large(_):return jsonify({"error":"Upload exceeds 320 MB."}),413
if __name__=="__main__":app.run(host="0.0.0.0",port=int(os.getenv("PORT",5000)))
