# Model weights
Place the trained Ultralytics model at `next/models/ewaste_best.pt` to enable local YOLO inference and persistent tracking. The application auto-detects this path. Alternatively set the Render environment variable `MODEL_PATH` to the absolute path of the uploaded model file. A Roboflow model ID or dataset ZIP is not a `.pt` weights file.
