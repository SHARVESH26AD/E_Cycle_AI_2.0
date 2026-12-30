# E-Cycle AI — Universal rebuild

A responsive multi-page E-Waste intelligence prototype for desktop monitors, laptops, tablets and phones.

## Included
- Separate Dashboard, Live Inspection, AI Conversation, Memory & History, Analytics and Settings pages.
- Responsive desktop/tablet/mobile navigation.
- Adult-style Eco companion with idle motion, blinking, speech-mouth animation and page-aware gestures.
- Camera preview and two-second frame sampling.
- Ultralytics YOLO inference endpoint using `model.track(..., tracker="bytetrack.yaml", persist=True)`.
- Browser-local IndexedDB storage for inspection images, detection summaries, chat threads and attached chat images.
- INR reference ranges for a limited list of recognised classes.
- Browser speech input/output using installed device voices.

## Important model requirement
No trained E-Waste model weights are included. Upload a compatible Ultralytics `.pt` model in Settings. The model must be trained on your own labelled e-waste dataset. A generic COCO YOLO model is not an e-waste classifier.

For deeper identification, include separate classes such as:
- Device: laptop, mobile_phone, monitor, printer, router, charger, battery_pack
- Components: pcb, motherboard, ram, ssd, hdd, display_panel, copper_wire, aluminium_heatsink, fan, connector, speaker, camera_module
- Visible condition: cracked_screen, swollen_battery, corroded_board, burnt_component, broken_connector, missing_component

Only classes actually present in the uploaded model can be reported. Hidden/internal components cannot be inferred from a distant exterior image. Damage classes need close-up training examples and validation. Treat any battery hazard as a reason for trained human review, not as an automated safety clearance.

## Run locally (no paid AI API required)
Use Python 3.12 and a computer with enough RAM for PyTorch and your chosen YOLO model.

```bash
cd universal
python -m venv .venv
# Windows:
.venv\\Scripts\\activate
# macOS/Linux:
source .venv/bin/activate
pip install -r requirements.txt
python app.py
```

Open `http://127.0.0.1:5000`. Upload your trained `.pt` file from Settings. For production, set `EWASTE_MODEL_PATH` to the model file path and `YOLO_CONF` to a validated confidence threshold.

## Free hosting limitations
The Render Free service is suitable for the responsive interface and light testing. PyTorch/YOLO inference can exceed free-instance RAM/CPU limits, and uploaded model files on an ephemeral filesystem may disappear after a restart. For reliable always-on conveyor inference, run the model on a local edge computer near the camera or use a suitable persistent compute host. The browser's two-second sampling does not guarantee every fast-moving object is captured.

## Memory and language
Chat/image memory is stored in the current browser's IndexedDB. It does not sync between a phone and laptop or survive clearing that browser's site data. Voice recognition and speech use browser/device language packs; the selector is not a promise of full translation in every language.

## Value estimates
The built-in INR values are broad indicative reference bands for a few labels, not live market prices, resale quotes or guaranteed scrap value. Actual recovery value depends on mass, material grade, purity, damage, location and buyer.
