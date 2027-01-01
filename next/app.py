import os, re, json, base64, sqlite3, tempfile, time
from pathlib import Path
from functools import wraps
from flask import Flask, render_template, request, jsonify, session, redirect, url_for, g, Response
from werkzeug.security import generate_password_hash, check_password_hash

BASE=Path(__file__).resolve().parent
DB=Path(os.getenv("DATABASE_PATH", str(BASE/"ecycle.db")))
app=Flask(__name__)
secret_key=os.getenv("ECYCLE_SECRET_KEY")
if not secret_key: raise RuntimeError("ECYCLE_SECRET_KEY must be configured in the deployment environment.")
app.secret_key=secret_key
app.config.update(SESSION_COOKIE_HTTPONLY=True,SESSION_COOKIE_SAMESITE="Lax",SESSION_COOKIE_SECURE=True,MAX_CONTENT_LENGTH=18*1024*1024)

def db():
    if "db" not in g:
        DB.parent.mkdir(parents=True,exist_ok=True)
        g.db=sqlite3.connect(DB)
        g.db.row_factory=sqlite3.Row
    return g.db

@app.teardown_appcontext
def close_db(_):
    conn=g.pop("db",None)
    if conn: conn.close()

def init_db():
    with app.app_context():
        db().execute("CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP)")
        db().execute("CREATE TABLE IF NOT EXISTS scans(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, provider TEXT, predictions TEXT NOT NULL, quality_warnings TEXT, notice TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES users(id))")
        db().commit()
init_db()

def login_required(fn):
    @wraps(fn)
    def inner(*a,**kw):
        if not session.get("uid"): return redirect(url_for("login"))
        return fn(*a,**kw)
    return inner

@app.get("/health")
def health():
    model_file=Path(os.getenv("MODEL_PATH",str(BASE/"models"/"ewaste_best.pt")))
    return jsonify(ok=True,service="E-Cycle AI 3.0",chat=bool(os.getenv("OPENAI_API_KEY")),ai_provider="openai" if os.getenv("OPENAI_API_KEY") else None,roboflow=bool(os.getenv("ROBOFLOW_API_KEY")),local_model=model_file.exists(),live_tracking=bool(os.getenv("ROBOFLOW_API_KEY")))

@app.get("/login")
def login(): return render_template("auth.html",mode="login")
@app.get("/register")
def register(): return render_template("auth.html",mode="register")
@app.post("/auth")
def auth():
    mode=request.form.get("mode","login")
    username=request.form.get("username","").strip()
    password=request.form.get("password","")
    if len(username)<3 or len(password)<8: return render_template("auth.html",mode=mode,error="Use a username (3+ characters) and password (8+ characters)."),400
    conn=db()
    if mode=="register":
        try:
            cur=conn.execute("INSERT INTO users(username,password) VALUES(?,?)",(username,generate_password_hash(password)))
            conn.commit(); session["uid"]=cur.lastrowid; session["username"]=username
        except sqlite3.IntegrityError:
            return render_template("auth.html",mode=mode,error="That username is already registered."),409
    else:
        row=conn.execute("SELECT * FROM users WHERE username=?",(username,)).fetchone()
        if not row or not check_password_hash(row["password"],password):
            return render_template("auth.html",mode=mode,error="Username or password is incorrect."),401
        session["uid"]=row["id"]; session["username"]=username
    return redirect("/")
@app.get("/logout")
def logout(): session.clear(); return redirect("/login")

@app.get("/")
@login_required
def home(): return render_template("index.html",username=session.get("username",""))

@app.post("/api/speak")
@login_required
def speak_audio():
    data=request.get_json(silent=True) or {}
    text=str(data.get("text","")).strip()[:1800]
    lang=str(data.get("language","Auto"))
    if not text: return jsonify(error="No speech text."),400
    voices={"English":"en-IN-NeerjaNeural","தமிழ்":"ta-IN-PallaviNeural","हिन्दी":"hi-IN-SwaraNeural","తెలుగు":"te-IN-ShrutiNeural","ಕನ್ನಡ":"kn-IN-SapnaNeural","മലയാളം":"ml-IN-SobhanaNeural","বাংলা":"bn-IN-TanishaaNeural","मराठी":"mr-IN-AarohiNeural","Español":"es-ES-ElviraNeural","Français":"fr-FR-DeniseNeural","العربية":"ar-SA-ZariyahNeural","中文":"zh-CN-XiaoxiaoNeural","日本語":"ja-JP-NanamiNeural"}
    if lang=="Auto":
        if re.search(r"[\u0B80-\u0BFF]",text): lang="தமிழ்"
        elif re.search(r"[\u0900-\u097F]",text): lang="हिन्दी"
        elif re.search(r"[\u0C00-\u0C7F]",text): lang="తెలుగు"
        elif re.search(r"[\u0C80-\u0CFF]",text): lang="ಕನ್ನಡ"
        elif re.search(r"[\u0D00-\u0D7F]",text): lang="മലയാളം"
        elif re.search(r"[\u0980-\u09FF]",text): lang="বাংলা"
        elif re.search(r"[\u0600-\u06FF]",text): lang="العربية"
        elif re.search(r"[\u4E00-\u9FFF]",text): lang="中文"
        elif re.search(r"[\u3040-\u30FF]",text): lang="日本語"
        else: lang="English"
    try:
        import asyncio, edge_tts
        async def synth():
            chunks=[]
            async for part in edge_tts.Communicate(text,voices.get(lang,"en-IN-NeerjaNeural")).stream():
                if part.get("type")=="audio": chunks.append(part["data"])
            return b"".join(chunks)
        audio=asyncio.run(synth())
        if not audio: raise RuntimeError("No audio returned")
        return Response(audio,mimetype="audio/mpeg",headers={"Cache-Control":"no-store"})
    except Exception as exc:
        app.logger.warning("Edge TTS failed: %s",type(exc).__name__)
        return jsonify(error="Cloud speech service is unavailable; the browser voice fallback will be used.",fallback="browser"),503

def response_output_text(payload):
    if isinstance(payload,dict) and isinstance(payload.get("output_text"),str):
        return payload["output_text"].strip()
    parts=[]
    for item in (payload.get("output",[]) if isinstance(payload,dict) else []):
        if item.get("type")=="message":
            for part in item.get("content",[]):
                if part.get("type")=="output_text" and isinstance(part.get("text"),str):
                    parts.append(part["text"])
    return "\n".join(parts).strip()

@app.post("/api/chat")
@login_required
def chat():
    data=request.get_json(silent=True) or {}
    message=str(data.get("message","")).strip()
    if not message: return jsonify(error="Write a message first."),400
    if len(message)>7000: return jsonify(error="Message is too long."),413
    if re.search(r"\b(who\s+(created|built|made|owns?|is\s+your\s+(boss|creator|owner))|who\s+is\s+(your\s+)?(boss|creator|owner)|your\s+(creator|owner|boss))\b",message,re.I):
        return jsonify(reply="Sharvesh created me.",model="identity")
    key=(os.getenv("OPENAI_API_KEY") or "").strip()
    if not key: return jsonify(error="ChatGPT-powered AI is not connected yet. Add OPENAI_API_KEY to the Render environment."),503
    language=data.get("language","Auto")
    history=data.get("history",[])[:16]
    context=data.get("camera_context","")
    instructions=("You are E-Cycle AI 3.0, a natural, highly capable conversational assistant powered by OpenAI. Converse like a polished general AI assistant: "
    "understand context and follow-ups, give useful complete answers, reason carefully, explain clearly, and do not sound like a scripted FAQ. "
    "Help with science, studies, coding, everyday questions and e-waste. Be natural, context-aware, helpful, concise when appropriate and detailed when needed. Ask a clarifying question only when essential. Do not mention or volunteer the creator name, ownership, or identity unless the user directly asks who created, built, made, owns you, or who your boss is. Be honest about uncertainty. Never invent camera detections, confidence values, material composition, recovery prices, or facts. "
    "If directly asked who created/built/owns you or who your boss is, say exactly: Sharvesh created me. Otherwise never volunteer this information. "
    f"Reply in the user's selected language ({language}); if Auto, match the user's language. "
    "For e-waste, explain visible components individually when an image supports it; distinguish direct visual observations from likely-but-unverified component identification. Never infer hidden composition, exact weight, guaranteed purity, working condition, or recovery value from an image alone. State what measurement, teardown, assay, and buyer quote are needed.")
    if context: instructions+=" Latest live camera information (only use what is actually supplied): "+str(context)[:2500]
    inputs=[]
    for item in history:
        if isinstance(item,dict) and item.get("role") in ("user","assistant") and isinstance(item.get("content"),str):
            inputs.append({"role":item["role"],"content":item["content"][:3000]})
    content=[{"type":"input_text","text":message}]
    image_data=data.get("image_data")
    model=os.getenv("OPENAI_MODEL","gpt-6-luna")
    if image_data and isinstance(image_data,str) and image_data.startswith("data:image/"):
        content.append({"type":"input_image","image_url":image_data})
        model=os.getenv("OPENAI_VISION_MODEL","gpt-6.1-terra")
    inputs.append({"role":"user","content":content})
    import requests
    try:
        r=requests.post("https://api.openai.com/v1/responses",
            headers={"Authorization":"Bearer "+key,"Content-Type":"application/json"},
            json={"model":model,"instructions":instructions,"input":inputs,"max_output_tokens":1000},timeout=45)
        if r.status_code>=400:
            try:
                err=r.json().get("error",{})
            except Exception:
                err={}
            code=str(err.get("code") or err.get("type") or "unknown")
            request_id=r.headers.get("x-request-id","not-provided")
            app.logger.warning("OpenAI Responses API failed: status=%s code=%s request_id=%s",r.status_code,code,request_id)
            if r.status_code==429 and code in ("insufficient_quota","credit_balance_exhausted","billing_hard_limit_reached","organization_spend_limit_exceeded","project_spend_limit_exceeded","api_key_spend_limit_exceeded","organization_usage_limit_exceeded"):
                message="OpenAI API credits or a spending limit are exhausted. Check the API project's Billing and Limits; a ChatGPT subscription does not fund API usage."
            elif r.status_code==429:
                message="OpenAI is rate-limiting this project. Wait briefly and retry; check API usage limits if it continues."
            elif r.status_code==401:
                message="OpenAI rejected the API key. Check that OPENAI_API_KEY is valid for this API project."
            elif r.status_code==403:
                message="This API project does not have permission to use the selected model."
            elif r.status_code==404:
                message="The selected OpenAI model is unavailable to this API project. Check OPENAI_MODEL / OPENAI_VISION_MODEL."
            else:
                message="OpenAI request failed (HTTP %s, %s). Check the API project and model access."%(r.status_code,code)
            return jsonify(error=message,provider_status=r.status_code,error_code=code,request_id=request_id),502
        reply=response_output_text(r.json())
        if not reply:
            app.logger.warning("OpenAI chat returned HTTP 200 but empty output; model=%s",model)
            return jsonify(error="The AI returned an empty response. Please try again."),502
        app.logger.warning("OpenAI chat succeeded; model=%s",model)
        return jsonify(reply=reply,model=model,provider="openai")
    except requests.Timeout: return jsonify(error="The AI took too long. Please try again."),504
    except Exception:
        app.logger.exception("OpenAI chat request failed")
        return jsonify(error="AI service temporarily unavailable."),502


_TRACKERS={}
_ROBOFLOW_CLIENT=None

def roboflow_infer(image_path):
    global _ROBOFLOW_CLIENT
    key=(os.getenv("ROBOFLOW_API_KEY") or "").strip()
    if not key: raise RuntimeError("ROBOFLOW_API_KEY is not configured on Render.")
    if _ROBOFLOW_CLIENT is None:
        # inference-sdk 1.2.6 does not support api_key_transport on
        # InferenceConfiguration; use its supported client authentication.
        from inference_sdk import InferenceHTTPClient
        _ROBOFLOW_CLIENT=InferenceHTTPClient(
            api_url="https://serverless.roboflow.com",
            api_key=key
        )
    return _ROBOFLOW_CLIENT.infer(image_path,model_id=os.getenv("ROBOFLOW_MODEL_ID","e-waste-dataset-r0ojc/43"))

def roboflow_ensemble(image_path):
    """Optional multi-model consensus. Configure comma-separated Roboflow model IDs with matching class taxonomies."""
    primary=os.getenv("ROBOFLOW_MODEL_ID","e-waste-dataset-r0ojc/43").strip()
    model_ids=[x.strip() for x in os.getenv("ROBOFLOW_MODEL_IDS",primary).split(",") if x.strip()]
    model_ids=list(dict.fromkeys(model_ids))
    if len(model_ids)<=1:
        return roboflow_infer(image_path),False
    global _ROBOFLOW_CLIENT
    key=(os.getenv("ROBOFLOW_API_KEY") or "").strip()
    if not key: raise RuntimeError("ROBOFLOW_API_KEY is not configured.")
    if _ROBOFLOW_CLIENT is None:
        from inference_sdk import InferenceHTTPClient
        _ROBOFLOW_CLIENT=InferenceHTTPClient(api_url="https://serverless.roboflow.com",api_key=key)
    outputs=[]
    for model_id in model_ids[:4]:
        raw=_ROBOFLOW_CLIENT.infer(image_path,model_id=model_id)
        for item in roboflow_predictions(raw):
            item["source_model"]=model_id
            outputs.append(item)
    # A detection is trusted only when at least two independent models agree
    # on the class and substantially overlapping location.
    def iou(a,b):
        x1=max(a[0],b[0]); y1=max(a[1],b[1]); x2=min(a[2],b[2]); y2=min(a[3],b[3])
        inter=max(0,x2-x1)*max(0,y2-y1)
        aa=max(0,a[2]-a[0])*max(0,a[3]-a[1]); bb=max(0,b[2]-b[0])*max(0,b[3]-b[1])
        return inter/max(1e-9,aa+bb-inter)
    groups=[]
    for item in sorted(outputs,key=lambda x:x["confidence"],reverse=True):
        match=None
        for group in groups:
            if group[0]["name"]==item["name"] and iou(group[0]["box"],item["box"])>=0.35 and all(x["source_model"]!=item["source_model"] for x in group):
                match=group; break
        if match is None: groups.append([item])
        else: match.append(item)
    result=[]
    for group in groups:
        votes=len({x["source_model"] for x in group})
        best=max(group,key=lambda x:x["confidence"]).copy()
        if votes<2:
            best["name"]="Unverified object"
            best["verified"]=False
            best["candidate_labels"]=sorted({x["name"] for x in group})
        else:
            best["verified"]=True
            best["model_votes"]=votes
            best["box"]=[round(sum(x["box"][i] for x in group)/len(group),2) for i in range(4)]
        result.append(best)
    return {"predictions":result},True

def roboflow_predictions(raw):
    items=[]
    for p in raw.get("predictions",[]):
        x=float(p.get("x",0)); y=float(p.get("y",0)); w=float(p.get("width",0)); h=float(p.get("height",0))
        items.append({"name":str(p.get("class","unknown")),"confidence":round(float(p.get("confidence",0)),3),
                      "box":[round(x-w/2,2),round(y-h/2,2),round(x+w/2,2),round(y+h/2,2)]})
    return items

def assign_track_ids(items):
    # Keep tracking state isolated per signed-in account.
    uid=str(session.get("uid","anonymous"))
    state=_TRACKERS.setdefault(uid,{"previous":[],"next_id":1})
    previous=state["previous"]
    def iou(a,b):
        x1=max(a[0],b[0]); y1=max(a[1],b[1]); x2=min(a[2],b[2]); y2=min(a[3],b[3])
        inter=max(0,x2-x1)*max(0,y2-y1)
        aa=max(0,a[2]-a[0])*max(0,a[3]-a[1]); bb=max(0,b[2]-b[0])*max(0,b[3]-b[1])
        return inter/max(1e-9,aa+bb-inter)
    used=set()
    for item in items:
        best=None; score=0.0
        for j,old in enumerate(previous):
            if j in used or old["name"]!=item["name"]: continue
            candidate=iou(item["box"],old["box"])
            if candidate>score: best=j; score=candidate
        if best is not None and score>=0.25:
            item["track_id"]=previous[best]["track_id"]; used.add(best)
        else:
            item["track_id"]=state["next_id"]; state["next_id"]+=1
    state["previous"]=[{"name":p["name"],"box":p["box"],"track_id":p["track_id"]} for p in items]
    return items

_ROBOFLOW_GENERAL_CLIENT=None

def roboflow_general_infer(image_path):
    """General COCO-trained YOLO model used as a second opinion for non-e-waste objects."""
    global _ROBOFLOW_GENERAL_CLIENT
    key=(os.getenv("ROBOFLOW_API_KEY") or "").strip()
    if _ROBOFLOW_GENERAL_CLIENT is None:
        from inference_sdk import InferenceHTTPClient
        _ROBOFLOW_GENERAL_CLIENT=InferenceHTTPClient(
            api_url="https://serverless.roboflow.com",
            api_key=key or None
        )
    model_id=os.getenv("GENERAL_OBJECT_MODEL_ID","yolov8n-640").strip()
    return _ROBOFLOW_GENERAL_CLIENT.infer(image_path,model_id=model_id)

def fuse_specialist_and_general(specialist,general):
    """Prefer general-object evidence when the e-waste model conflicts; never force an unknown item into an e-waste class."""
    def iou(a,b):
        x1=max(a[0],b[0]); y1=max(a[1],b[1]); x2=min(a[2],b[2]); y2=min(a[3],b[3])
        inter=max(0,x2-x1)*max(0,y2-y1)
        aa=max(0,a[2]-a[0])*max(0,a[3]-a[1]); bb=max(0,b[2]-b[0])*max(0,b[3]-b[1])
        return inter/max(1e-9,aa+bb-inter)
    aliases={"fridge":"refrigerator","mobile":"cell phone","mobile phone":"cell phone","tv":"tv","television":"tv","pc":"laptop"}
    used=set(); merged=[]
    for item in specialist:
        best_idx=None; best_score=0
        for idx,g in enumerate(general):
            if idx in used: continue
            score=iou(item["box"],g["box"])
            if score>best_score: best_idx=idx; best_score=score
        if best_idx is not None and best_score>=0.25:
            g=general[best_idx]
            a=aliases.get(item["name"].lower(),item["name"].lower())
            b=aliases.get(g["name"].lower(),g["name"].lower())
            if a==b:
                out=item.copy(); out["verified"]=True
                out["verification_source"]="e-waste specialist + general YOLO agreement"
                out["category"]="matching electronic/appliance candidate"
                used.add(best_idx)
                merged.append(out)
            else:
                out=g.copy(); out["verified"]=False
                out["category"]="general object; specialist disagreement"
                out["specialist_candidate"]=item["name"]
                out["candidate_labels"]=[g["name"],item["name"]]
                out["verification_source"]="general-object model overruled conflicting e-waste label"
                used.add(best_idx)
                merged.append(out)
        else:
            out=item.copy()
            out["name"]="Unverified object"
            out["candidate_labels"]=[item["name"]]
            out["verified"]=False
            out["category"]="unverified specialist candidate"
            out["verification_source"]="no matching general-object detection; do not treat candidate label as confirmed"
            merged.append(out)
    for idx,item in enumerate(general):
        if idx in used: continue
        out=item.copy(); out["verified"]=False
        out["category"]="general object"
        out["verification_source"]="general YOLO model prediction"
        merged.append(out)
    return merged

@app.post("/api/track")
@login_required
def track():
    if "image" not in request.files: return jsonify(error="No camera frame received."),400
    with tempfile.NamedTemporaryFile(suffix=".jpg",delete=False) as f: request.files["image"].save(f.name); path=f.name
    try:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=2) as pool:
            specialist_future=pool.submit(roboflow_ensemble,path)
            general_future=pool.submit(roboflow_general_infer,path)
            raw,ensemble_used=specialist_future.result(timeout=35)
            general_available=True
            try:
                general_raw=general_future.result(timeout=35)
                general_items=roboflow_predictions(general_raw)
            except Exception as general_exc:
                general_available=False; general_items=[]
                app.logger.warning("General YOLO cross-check unavailable: %s",type(general_exc).__name__)
        specialist_items=roboflow_predictions(raw)
        items=fuse_specialist_and_general(specialist_items,general_items) if general_available else [
            {**p,"name":"Unverified object","candidate_labels":[p["name"]],"verified":False,
             "category":"unverified specialist candidate","verification_source":"general-object model unavailable"}
            for p in specialist_items
        ]
        items=assign_track_ids(items)
        app.logger.warning("Live YOLO frame: specialist=%d general=%d merged=%d ensemble=%s",
                           len(specialist_items),len(general_items),len(items),ensemble_used)
        return jsonify(provider="roboflow-dual-yolo",predictions=items,tracking=True,
                       specialist_model=os.getenv("ROBOFLOW_MODEL_ID","e-waste-dataset-r0ojc/43"),
                       general_model=os.getenv("GENERAL_OBJECT_MODEL_ID","yolov8n-640") if general_available else None,
                       ensemble=ensemble_used,
                       tracking_method="IoU association across successive dual-model frames",
                       verification="Specialist and general YOLO agreement; conflicting specialist labels are replaced by general-object predictions. Unmatched specialist labels are marked unverified.")
    except Exception as exc:
        app.logger.exception("Dual-model live inference failed (%s)",type(exc).__name__)
        return jsonify(error="Live YOLO inference failed. Check Roboflow API access and model availability."),502
    finally:
        try: os.unlink(path)
        except OSError: pass

def component_review(image_path, predictions):
    """Evidence-led vision review for object identity, visible damage and cautious value reporting."""
    key=(os.getenv("OPENAI_API_KEY") or "").strip()
    if not key: return None
    try:
        import requests
        with open(image_path,"rb") as f: encoded=base64.b64encode(f.read()).decode("ascii")
        prompt=("Review this camera image as an independent visual verifier, not as a blind follower of the detector. "
        "First identify the whole visible object. Explicitly distinguish e-waste, an electronic product that may or may not be discarded, "
        "a non-electronic everyday object, a person, and an uncertain object. If the detector says refrigerator but the image looks like a wardrobe, "
        "do NOT repeat the detector label: say the model label conflicts with the image and mark the object uncertain. "
        "Use these detector candidates only as clues: "+json.dumps(predictions)[:1800]+". "
        "Return clearly labelled sections: "
        "1) OBJECT IDENTIFICATION: best-supported everyday name and category (e-waste / electronic product / non-electronic / person / uncertain); "
        "2) BRAND AND MODEL: only if visibly readable, otherwise unknown; "
        "3) VISIBLE COMPONENTS: only components actually visible; "
        "4) VISIBLE DAMAGE: list only visible cracks, dents, broken parts, corrosion, burn marks, swelling, missing parts or say none clearly visible; "
        "5) CONDITION: visual appearance only; never claim the device works or fails without a functional test; "
        "6) ORIGINAL RETAIL VALUE (INR): give an approximate India retail range only if the exact product/model is confidently identifiable; otherwise say not verifiable from this image; "
        "7) CURRENT CONDITION VALUE (INR): give a cautious used-value range only when the exact model, age, working condition AND current market-price evidence are available; otherwise say not verifiable and list the missing facts; never present training-data guesses as current market prices; "
        "8) CONFIDENCE AND NEXT STEP. "
        "Never invent a brand, model, purchase price, current market quote, age, weight, internal damage, working status or material composition. "
        "A photo cannot establish hidden damage or whether an item is functioning. Separate visible facts from estimates. "
        "If the object is a wardrobe, mouse, person or other non-e-waste item, identify it as such when supported and explicitly say it is not confirmed e-waste. "
        "Do not force every object into an e-waste class.")
        r=requests.post("https://api.openai.com/v1/responses",
            headers={"Authorization":"Bearer "+key,"Content-Type":"application/json"},
            json={"model":os.getenv("OPENAI_VISION_MODEL","gpt-6.1-terra"),
                  "instructions":"Be a strict visual auditor. Accuracy and abstention are more important than filling every field. Never fabricate prices or damage.",
                  "input":[{"role":"user","content":[{"type":"input_text","text":prompt},
                    {"type":"input_image","image_url":"data:image/jpeg;base64,"+encoded}]}],
                  "max_output_tokens":900},timeout=35)
        if r.status_code>=400:
            try: code=r.json().get("error",{}).get("code","unknown")
            except Exception: code="unknown"
            app.logger.warning("OpenAI live visual review failed: status=%s code=%s",r.status_code,code)
            return None
        return response_output_text(r.json()) or None
    except Exception:
        app.logger.exception("OpenAI live visual review failed")
        return None

@app.post("/api/live-review")
@login_required
def live_review():
    if "image" not in request.files: return jsonify(error="No live frame received."),400
    try:
        predictions=json.loads(request.form.get("predictions","[]"))
        if not isinstance(predictions,list): predictions=[]
    except Exception:
        predictions=[]
    with tempfile.NamedTemporaryFile(suffix=".jpg",delete=False) as f:
        request.files["image"].save(f.name); path=f.name
    try:
        review=component_review(path,predictions[:20])
        if not review:
            return jsonify(error="AI visual review is unavailable. Check OpenAI API credits, limits and model access."),503
        return jsonify(review=review,review_type="vision-assisted; values are estimates only")
    finally:
        try: os.unlink(path)
        except OSError: pass

def save_scan(provider,predictions,quality_warnings,notice):
    if not session.get("uid"): return
    db().execute("INSERT INTO scans(user_id,provider,predictions,quality_warnings,notice) VALUES(?,?,?,?,?)",
        (session["uid"],provider,json.dumps(predictions),json.dumps(quality_warnings),notice))
    db().commit()

@app.post("/api/analyze")
@login_required
def analyze():
    if "image" not in request.files: return jsonify(error="Choose an image or capture a frame."),400
    image=request.files["image"]
    if not image.filename: return jsonify(error="No image selected."),400
    suffix=Path(image.filename).suffix or ".jpg"
    with tempfile.NamedTemporaryFile(suffix=suffix,delete=False) as f: image.save(f.name); path=f.name
    try:
        quality=[]
        try:
            import cv2
            frame=cv2.imread(path)
            if frame is not None:
                gray=cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY)
                if float(gray.mean())<48: quality.append("Image is dark; improve lighting for a more reliable result.")
                if float(cv2.Laplacian(gray,cv2.CV_64F).var())<55: quality.append("Image may be blurry; hold the camera steady and refocus.")
                if min(frame.shape[:2])<300: quality.append("Image resolution is low; move closer or upload a higher-resolution image.")
        except Exception: pass
        model_path=os.getenv("MODEL_PATH",str(BASE/"models"/"ewaste_best.pt"))
        if model_path and Path(model_path).exists():
            from ultralytics import YOLO
            model=YOLO(model_path)
            results=model(path,conf=float(os.getenv("YOLO_CONF","0.25")),imgsz=int(os.getenv("YOLO_IMGSZ","640")),verbose=False)
            predictions=[]
            for result in results:
                for box in result.boxes:
                    cls=int(box.cls[0]); predictions.append({"name":model.names.get(cls,str(cls)),"confidence":round(float(box.conf[0]),3),"box":[round(float(x),3) for x in box.xyxy[0].tolist()]})
            notice="Visible-object model output only. Material and safety claims require verified evidence."
            save_scan("local-yolo",predictions,quality,notice)
            components=component_review(path,predictions)
            return jsonify(provider="local-yolo",predictions=predictions,quality_warnings=quality,notice=notice,component_insights=components,recovery_value=None)
        key=os.getenv("ROBOFLOW_API_KEY")
        if not key: return jsonify(error="No detection model is connected. Add MODEL_PATH with trained YOLO weights or ROBOFLOW_API_KEY."),503
        raw=roboflow_infer(path)
        preds=roboflow_predictions(raw)
        notice="Model predictions are not proof of material composition or safety."
        save_scan("roboflow",preds,quality,notice)
        components=component_review(path,preds)
        return jsonify(provider="roboflow",predictions=preds,quality_warnings=quality,notice=notice,component_insights=components,recovery_value=None)
    except Exception:
        return jsonify(error="Image analysis failed. Try a clearer, well-lit image."),500
    finally:
        try: os.unlink(path)
        except OSError: pass


@app.get("/api/history")
@login_required
def history_api():
    rows=db().execute("SELECT id,provider,predictions,quality_warnings,notice,created_at FROM scans WHERE user_id=? ORDER BY id DESC LIMIT 100",(session["uid"],)).fetchall()
    return jsonify(items=[{"id":r["id"],"provider":r["provider"],"predictions":json.loads(r["predictions"] or "[]"),"quality_warnings":json.loads(r["quality_warnings"] or "[]"),"notice":r["notice"],"created_at":r["created_at"]} for r in rows])

@app.get("/api/analytics")
@login_required
def analytics_api():
    rows=db().execute("SELECT predictions FROM scans WHERE user_id=?",(session["uid"],)).fetchall()
    counts={}
    total=0
    for row in rows:
        for item in json.loads(row["predictions"] or "[]"):
            name=str(item.get("name","Unknown"))
            counts[name]=counts.get(name,0)+1
            total+=1
    return jsonify(scans=len(rows),detections=total,classes=[{"name":k,"count":v} for k,v in sorted(counts.items(),key=lambda x:-x[1])],last_scan=db().execute("SELECT created_at FROM scans WHERE user_id=? ORDER BY id DESC LIMIT 1",(session["uid"],)).fetchone()["created_at"] if rows else None)

if __name__=="__main__": app.run(host="0.0.0.0",port=int(os.getenv("PORT",5000)))
