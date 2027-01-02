import os, re, json, base64, sqlite3, tempfile, time, html, secrets, hashlib
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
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
app.config.update(SESSION_COOKIE_HTTPONLY=True,SESSION_COOKIE_SAMESITE="None",SESSION_COOKIE_SECURE=True,MAX_CONTENT_LENGTH=18*1024*1024)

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

# Additive schema migrations preserve existing account and scan records.
with app.app_context():
    columns={row["name"] for row in db().execute("PRAGMA table_info(users)").fetchall()}
    for name,definition in (("email","TEXT"),("oauth_provider","TEXT"),("oauth_subject","TEXT")):
        if name not in columns:
            db().execute(f"ALTER TABLE users ADD COLUMN {name} {definition}")
    db().execute("CREATE UNIQUE INDEX IF NOT EXISTS users_oauth_identity ON users(oauth_provider,oauth_subject) WHERE oauth_provider IS NOT NULL AND oauth_subject IS NOT NULL")
    db().commit()

from authlib.integrations.flask_client import OAuth
oauth=OAuth(app)
google_oauth=oauth.register(
    name="google",
    client_id=os.getenv("GOOGLE_CLIENT_ID"),
    client_secret=os.getenv("GOOGLE_CLIENT_SECRET"),
    server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
    client_kwargs={"scope":"openid email profile"}
)

def oauth_user_login(provider,subject,email,name):
    email=(email or "").strip().lower()
    display=(name or "").strip() or (email.split("@")[0] if email else provider.title()+" user")
    row=db().execute("SELECT id,username FROM users WHERE oauth_provider=? AND oauth_subject=?",(provider,subject)).fetchone()
    if not row and email:
        row=db().execute("SELECT id,username FROM users WHERE lower(email)=? AND oauth_provider IS NULL",(email,)).fetchone()
        if row:
            db().execute("UPDATE users SET oauth_provider=?,oauth_subject=?,email=? WHERE id=?",(provider,subject,email,row["id"]))
    if not row:
        base=re.sub(r"[^a-z0-9_-]+","-",display.lower()).strip("-_")[:22] or provider+"-user"
        username=base
        while db().execute("SELECT 1 FROM users WHERE username=?",(username,)).fetchone():
            username=base+"-"+secrets.token_hex(3)
        cur=db().execute("INSERT INTO users(username,password,email,oauth_provider,oauth_subject) VALUES(?,?,?,?,?)",
            (username,generate_password_hash(secrets.token_urlsafe(36)),email or None,provider,subject))
        user_id=cur.lastrowid
    else:
        user_id=row["id"]
        db().execute("UPDATE users SET email=COALESCE(email,?) WHERE id=?",(email or None,user_id))
    db().commit()
    session.clear()
    session["uid"]=user_id
    session["username"]=display
    session["email"]=email
    session["auth_provider"]=provider
    return user_id

def login_required(fn):
    @wraps(fn)
    def inner(*a,**kw):
        if not session.get("uid"): return redirect(url_for("login"))
        return fn(*a,**kw)
    return inner

@app.get("/health")
def health():
    model_file=Path(os.getenv("MODEL_PATH",str(BASE/"models"/"ewaste_best.pt")))
    groq_ready=bool((os.getenv("GROQ_API_KEY") or "").strip())
    gemini_ready=bool((os.getenv("GEMINI_API_KEY") or "").strip())
    roboflow_ready=bool((os.getenv("ROBOFLOW_API_KEY") or "").strip())
    return jsonify(ok=True,service="E-Cycle AI 3.0",chat=groq_ready or gemini_ready,
        ai_provider="groq" if groq_ready else ("gemini" if gemini_ready else None),
        groq=groq_ready,gemini=gemini_ready,roboflow=roboflow_ready,
        ewaste_models=["e-waste-dataset-r0ojc/43","balanced-e-waste-dataset/3","pcb-collect/1","e-waste-detection-model/5"],
        damage_detection=roboflow_ready,damage_models={
            "general_surface":os.getenv("DAMAGE_MODEL_ID","yolo-ykz5j/4"),
            "battery_specific":os.getenv("BATTERY_DAMAGE_MODEL_ID","ai-battery-project-13sip/1"),
            "battery_type":os.getenv("BATTERY_TYPE_MODEL_ID","battery-types/6"),
            "cable_specific":os.getenv("CABLE_DAMAGE_MODEL_ID","cable-damage-fgyc1/2"),
            "pcb_specific":os.getenv("PCB_DAMAGE_MODEL_ID","pcb-inspector-wwqtq/pcb-ryqxj-tsr64-6-yolo11n-t1"),
            "pcb_trace_defects":os.getenv("PCB_DEFECT_MODEL_ID","pcb-defects-detection-gxn7r/1")},
        local_model=model_file.exists(),live_tracking=roboflow_ready)

_TTS_HEALTH_CACHE={"at":0.0,"result":None}

@app.get("/health/tts")
def tts_health():
    """Low-volume Tamil cloud-TTS connectivity probe; returns metadata, never audio."""
    now=time.monotonic()
    if _TTS_HEALTH_CACHE["result"] and now-_TTS_HEALTH_CACHE["at"]<60:
        return jsonify(_TTS_HEALTH_CACHE["result"])
    try:
        from io import BytesIO
        from gtts import gTTS
        buffer=BytesIO()
        gTTS(text="வணக்கம். இது தமிழ் குரல் சோதனை.",lang="ta",slow=False).write_to_fp(buffer)
        size=len(buffer.getvalue())
        if size<100: raise RuntimeError("Audio stream was unexpectedly small")
        result={"ok":True,"engine":"Google HTTPS TTS","language":"Tamil","audio_bytes":size}
        _TTS_HEALTH_CACHE.update(at=now,result=result)
        return jsonify(result)
    except Exception as exc:
        result={"ok":False,"engine":"Google HTTPS TTS","language":"Tamil","error":type(exc).__name__}
        _TTS_HEALTH_CACHE.update(at=now,result=result)
        return jsonify(result),503

@app.get("/health/providers")
def provider_health():
    """On-demand provider-key check; deliberately not called by Render's frequent health probe."""
    import requests
    groq_key=(os.getenv("GROQ_API_KEY") or "").strip()
    result={"groq_configured":bool(groq_key),"groq_key_valid":False,"groq_model":os.getenv("GROQ_MODEL","qwen/qwen3.8-27b"),
            "groq_vision_model":os.getenv("GROQ_VISION_MODEL","qwen/qwen3.8-27b")}
    if groq_key:
        try:
            response=requests.get("https://api.groq.com/openai/v1/models",
                headers={"Authorization":"Bearer "+groq_key},timeout=(5,10))
            result["groq_key_valid"]=response.status_code==200
            result["groq_check"]="valid" if response.status_code==200 else ("rejected" if response.status_code in (401,403) else "temporarily_unavailable")
            if response.status_code==200:
                available={item.get("id") for item in response.json().get("data",[])}
                result["groq_text_model_available"]=result["groq_model"] in available
                result["groq_vision_model_available"]=result["groq_vision_model"] in available
        except requests.RequestException:
            result["groq_check"]="network_unavailable"
    return jsonify(result)

@app.get("/login")
def login():
    if session.get("uid"): return redirect(url_for("home"))
    return render_template("auth.html",mode="login",
        google_ready=bool(os.getenv("GOOGLE_CLIENT_ID") and os.getenv("GOOGLE_CLIENT_SECRET")),
        apple_ready=bool(os.getenv("APPLE_CLIENT_ID") and os.getenv("APPLE_TEAM_ID") and os.getenv("APPLE_KEY_ID") and os.getenv("APPLE_PRIVATE_KEY")),
        error=request.args.get("error",""))

@app.get("/register")
def register():
    if session.get("uid"): return redirect(url_for("home"))
    return render_template("auth.html",mode="register",
        google_ready=bool(os.getenv("GOOGLE_CLIENT_ID") and os.getenv("GOOGLE_CLIENT_SECRET")),
        apple_ready=bool(os.getenv("APPLE_CLIENT_ID") and os.getenv("APPLE_TEAM_ID") and os.getenv("APPLE_KEY_ID") and os.getenv("APPLE_PRIVATE_KEY")),
        error=request.args.get("error",""))

@app.get("/auth/google")
def google_login():
    if not (os.getenv("GOOGLE_CLIENT_ID") and os.getenv("GOOGLE_CLIENT_SECRET")):
        return redirect(url_for("login",error="Google sign-in is not connected yet. Configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the hosting environment."))
    nonce=secrets.token_urlsafe(24)
    session["google_nonce"]=nonce
    callback=(os.getenv("PUBLIC_BASE_URL","https://e-cycle-ai-3-0.onrender.com").rstrip("/")+"/auth/google/callback")
    return google_oauth.authorize_redirect(callback,nonce=nonce)

@app.get("/auth/google/callback")
def google_callback():
    try:
        token=google_oauth.authorize_access_token()
        nonce=session.pop("google_nonce",None)
        profile=google_oauth.parse_id_token(token,nonce=nonce)
        if not profile or not profile.get("sub") or not profile.get("email") or profile.get("email_verified") is not True:
            raise ValueError("Google did not return a verified email identity.")
        oauth_user_login("google",str(profile["sub"]),profile["email"],profile.get("name"))
        return redirect(url_for("home"))
    except Exception as exc:
        app.logger.warning("Google sign-in failed: %s",type(exc).__name__)
        return redirect(url_for("login",error="Google sign-in could not be completed. Please try again."))

def apple_client_secret():
    import jwt
    now=int(time.time())
    key=(os.getenv("APPLE_PRIVATE_KEY") or "").replace("\\n","\n")
    payload={"iss":os.getenv("APPLE_TEAM_ID"),"iat":now,"exp":now+300,
        "aud":"https://appleid.apple.com","sub":os.getenv("APPLE_CLIENT_ID")}
    return jwt.encode(payload,key,algorithm="ES256",headers={"kid":os.getenv("APPLE_KEY_ID")})

@app.get("/auth/apple")
def apple_login():
    required=("APPLE_CLIENT_ID","APPLE_TEAM_ID","APPLE_KEY_ID","APPLE_PRIVATE_KEY")
    if not all(os.getenv(key) for key in required):
        return redirect(url_for("login",error="Apple sign-in is not connected yet. Configure the Apple Service ID, Team ID, Key ID and private key."))
    from urllib.parse import urlencode
    state=secrets.token_urlsafe(24)
    nonce=secrets.token_urlsafe(24)
    session["apple_state"]=state
    session["apple_nonce"]=nonce
    query=urlencode({"client_id":os.getenv("APPLE_CLIENT_ID"),"redirect_uri":os.getenv("PUBLIC_BASE_URL","https://e-cycle-ai-3-0.onrender.com").rstrip("/")+"/auth/apple/callback",
        "response_type":"code","response_mode":"form_post","scope":"name email","state":state,"nonce":nonce})
    return redirect("https://appleid.apple.com/auth/authorize?"+query)

@app.route("/auth/apple/callback",methods=["GET","POST"])
def apple_callback():
    try:
        import requests, jwt
        state=request.values.get("state","")
        saved_state=session.pop("apple_state","")
        if not state or not saved_state or not secrets.compare_digest(state,saved_state):
            raise ValueError("Apple OAuth state did not match.")
        code=request.values.get("code","")
        if not code: raise ValueError("Apple did not return an authorization code.")
        response=requests.post("https://appleid.apple.com/auth/token",data={
            "client_id":os.getenv("APPLE_CLIENT_ID"),"client_secret":apple_client_secret(),
            "code":code,"grant_type":"authorization_code",
            "redirect_uri":os.getenv("PUBLIC_BASE_URL","https://e-cycle-ai-3-0.onrender.com").rstrip("/")+"/auth/apple/callback"},timeout=(5,15))
        response.raise_for_status()
        identity=response.json().get("id_token")
        if not identity: raise ValueError("Apple did not return an identity token.")
        key=jwt.PyJWKClient("https://appleid.apple.com/auth/keys").get_signing_key_from_jwt(identity).key
        claims=jwt.decode(identity,key,algorithms=["RS256"],audience=os.getenv("APPLE_CLIENT_ID"),issuer="https://appleid.apple.com")
        expected=session.pop("apple_nonce","")
        if not expected or not secrets.compare_digest(str(claims.get("nonce","")),expected):
            raise ValueError("Apple nonce validation failed.")
        email=claims.get("email","")
        if not email or claims.get("email_verified") not in (True,"true","1"):
            raise ValueError("Apple did not return a verified email.")
        display=email.split("@")[0]
        raw_user=request.values.get("user","")
        if raw_user:
            try:
                user_data=json.loads(raw_user)
                person=user_data.get("name") or {}
                display=" ".join(x for x in (person.get("firstName",""),person.get("lastName","")) if x).strip() or display
            except (ValueError,AttributeError,TypeError):
                pass
        oauth_user_login("apple",str(claims["sub"]),email,display)
        return redirect(url_for("home"))
    except Exception as exc:
        app.logger.warning("Apple sign-in failed: %s",type(exc).__name__)
        return redirect(url_for("login",error="Apple sign-in could not be completed. Please try again."))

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
    return redirect("/dashboard")
@app.get("/logout")
def logout(): session.clear(); return redirect("/")

@app.get("/")
def entry():
    return render_template("intro.html",signed_in=bool(session.get("uid")))

@app.get("/dashboard")
@login_required
def home():
    return render_template("index.html",username=session.get("username",""),email=session.get("email",""))

@app.post("/api/speak")
@login_required
def speak_audio():
    data=request.get_json(silent=True) or {}
    text=str(data.get("text","")).strip()[:1800]
    language=str(data.get("language","English")).strip()
    speech_codes={"English":"en","தமிழ்":"ta","हिन्दी":"hi","తెలుగు":"te","ಕನ್ನಡ":"kn","മലയാളം":"ml","বাংলা":"bn","मराठी":"mr","Español":"es","Français":"fr","العربية":"ar","中文":"zh-CN","日本語":"ja"}
    speech_code=speech_codes.get(language,"en")
    text=re.sub(r"!\[([^\]]*)\]\([^)]+\)",r"\1",text)
    text=re.sub(r"\[([^\]]+)\]\([^)]+\)",r"\1",text)
    text=re.sub(r"https?://\S+"," ",text)
    text=re.sub(r"(?m)^\s{0,3}#{1,6}\s*|^\s*>\s?","",text)
    text=re.sub(r"\*\*|__|~~|[*_]|[{}\[\]<>|#]"," ",text)
    text=re.sub(r"\s+"," ",text).strip()
    if not text: return jsonify(error="No speech text."),400
    try:
        from io import BytesIO
        from gtts import gTTS
        audio_buffer=BytesIO()
        gTTS(text=text,lang=speech_code,slow=False).write_to_fp(audio_buffer)
        audio=audio_buffer.getvalue()
        if not audio: raise RuntimeError("Empty English voice stream.")
        return Response(audio,mimetype="audio/mpeg",headers={"Cache-Control":"no-store","X-Speech-Language":language,"X-Speech-Engine":"gTTS"})
    except Exception as exc:
        app.logger.warning("Speech synthesis failed: %s",type(exc).__name__)
        return jsonify(error="Voice synthesis is temporarily unavailable.",fallback="browser"),503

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

def gemini_generate(contents, system_instruction, max_output_tokens=1100):
    """Resilient Gemini adapter. Uses only configured Google API access; never calls OpenAI."""
    key=(os.getenv("GEMINI_API_KEY") or "").strip()
    if not key:
        raise RuntimeError("Gemini API key is not configured.")
    import requests
    primary=os.getenv("GEMINI_MODEL","gemini-3.8-flash").strip()
    models=list(dict.fromkeys([primary,"gemini-3.5-flash-lite"]))
    body={"system_instruction":{"parts":[{"text":system_instruction}]},
          "contents":contents,"generationConfig":{"temperature":0.45,"maxOutputTokens":max_output_tokens}}
    last_error="temporarily unavailable"
    for model in models:
        url="https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent"
        for attempt in range(1):
            try:
                response=requests.post(url,headers={"x-goog-api-key":key,"Content-Type":"application/json"},json=body,timeout=(12,38))
            except requests.RequestException as exc:
                last_error=type(exc).__name__
                if attempt<2:
                    time.sleep(0.8*(attempt+1))
                    continue
                break
            if response.status_code in (429,500,502,503,504):
                last_error="HTTP "+str(response.status_code)
                app.logger.warning("Gemini temporary failure: model=%s status=%s attempt=%s",model,response.status_code,attempt+1)
                if attempt<2:
                    time.sleep(0.8*(attempt+1))
                    continue
                break
            if response.status_code>=400:
                try: detail=response.json().get("error",{}).get("message","")
                except (ValueError,AttributeError): detail=response.text[:160]
                app.logger.warning("Gemini API failed: model=%s status=%s detail=%s",model,response.status_code,str(detail)[:180])
                if response.status_code in (401,403):
                    raise RuntimeError("Gemini rejected the API key or project access.")
                if response.status_code==404:
                    last_error="model "+model+" is unavailable"
                    break
                raise RuntimeError("Gemini request failed (HTTP %s)." % response.status_code)
            try:
                payload=response.json()
            except ValueError:
                last_error="invalid JSON response"
                app.logger.warning("Gemini returned invalid JSON: model=%s",model)
                break
            parts=(payload.get("candidates") or [{}])[0].get("content",{}).get("parts",[])
            answer="\n".join(item.get("text","") for item in parts if isinstance(item,dict) and item.get("text")).strip()
            if answer:
                if model!=primary: app.logger.info("Gemini fallback model succeeded: %s",model)
                return answer,model
            last_error="empty or blocked model response"
            break
    raise RuntimeError("AI is temporarily busy. Automatic retries and backup models were tried; please retry shortly. ("+last_error+")")

def groq_generate(contents, system_instruction, max_output_tokens=700):
    """Optional independent text+vision provider. Requires GROQ_API_KEY."""
    key=(os.getenv("GROQ_API_KEY") or "").strip()
    if not key: raise RuntimeError("GROQ_API_KEY is not configured.")
    import requests
    messages=[{"role":"system","content":system_instruction}]
    for item in contents:
        role="assistant" if item.get("role")=="model" else "user"
        parts=[]
        for part in item.get("parts",[]):
            if isinstance(part.get("text"),str): parts.append({"type":"text","text":part["text"]})
            inline=part.get("inline_data") or part.get("inlineData")
            if isinstance(inline,dict) and inline.get("data"):
                mime=inline.get("mime_type") or inline.get("mimeType") or "image/jpeg"
                parts.append({"type":"image_url","image_url":{"url":"data:"+mime+";base64,"+inline["data"]}})
        content=parts if len(parts)>1 or (parts and parts[0].get("type")=="image_url") else (parts[0]["text"] if parts else "")
        messages.append({"role":role,"content":content})
    has_image=any(bool(part.get("inline_data") or part.get("inlineData")) for item in contents for part in item.get("parts",[]))
    configured_model=os.getenv("GROQ_VISION_MODEL" if has_image else "GROQ_MODEL","qwen/qwen3.8-27b").strip()
    models=list(dict.fromkeys([configured_model,"qwen/qwen3.8-27b"]))
    response=None; model=configured_model; succeeded=False
    for candidate in models:
        model=candidate
        for attempt in range(2 if has_image else 1):
            response=requests.post("https://api.groq.com/openai/v1/chat/completions",
                headers={"Authorization":"Bearer "+key,"Content-Type":"application/json"},
                json={"model":model,"messages":messages,"temperature":0.25,
                      "max_completion_tokens":max_output_tokens,"reasoning_effort":"none"},
                timeout=(12,55))
            if response.status_code<400:
                succeeded=True
                break
            body=response.text[:500]
            app.logger.warning("Groq completion rejected: model=%s status=%s body=%s",model,response.status_code,body)
            if response.status_code==429 and has_image and attempt==0:
                wait=0.0
                try: wait=float(response.headers.get("Retry-After","0"))
                except (TypeError,ValueError): wait=0.0
                if wait<=0:
                    match=re.search(r"try again in ([0-9.]+)s",response.text,re.I)
                    wait=float(match.group(1)) if match else 2.5
                time.sleep(min(4.5,max(1.0,wait+0.2)))
                continue
            if response.status_code in (400,404,422,429) and candidate!=models[-1]:
                break
            raise RuntimeError("Backup AI request failed (HTTP %s)." % response.status_code)
        if succeeded: break
    if not succeeded:
        raise RuntimeError("No configured Groq model accepted the request.")
    payload=response.json()
    answer=((payload.get("choices") or [{}])[0].get("message") or {}).get("content","")
    if not isinstance(answer,str) or not answer.strip(): raise RuntimeError("Backup AI returned an empty response.")
    return answer.strip(),model

def local_chat_fallback(message, camera_context=""):
    """Small deterministic e-waste helper used only when the hosted LLM quota is unavailable."""
    q=(message or "").lower()
    if re.search(r"\b(hi|hello|hey|good morning|good evening)\b",q):
        return "Hello! I am E BOT. I can help with e-waste identification, safe handling, reuse and recycling guidance. Live AI conversation may be temporarily limited; please try again shortly."
    if any(x in q for x in ("what can you do","your features","help me","what do you do")):
        return ("I can help identify visible e-waste candidates through the camera, track detected objects, show indicative INR replacement/resale/scrap ranges, explain safe recycling routes and answer e-waste questions. "
                "When the external AI quota is unavailable, camera detections and category estimates can continue, but open-ended answers and image-specific damage inspection may be limited.")
    if any(x in q for x in ("battery","swollen","leaking")):
        return ("Battery safety: do not puncture, crush, heat, charge or open a damaged battery. Keep it away from metal objects and heat; if it is hot, smoking or actively leaking, move away and contact local emergency/safety personnel. "
                "Give used batteries to an authorised e-waste or battery collection point. A camera cannot certify that a battery is electrically safe.")
    if any(x in q for x in ("recycl","dispose","throw","scrap","e-waste")):
        return ("Do not put e-waste in ordinary household waste or burn it. Keep batteries separate, avoid dismantling unknown parts, and use an authorised e-waste collection centre or registered recycler. "
                "Reuse is appropriate only after functional and safety checks; recycling is for items that can be safely processed.")
    if any(x in q for x in ("reusable","recoverable","condition","damage","repair")):
        return ("REUSABLE: only when the item passes functional and electrical-safety checks. RECYCLABLE: when it has failed but its materials can be safely recovered by an authorised recycler. NOT RECOVERABLE: use this label only after qualified inspection confirms no safe recovery route. "
                "Visible cracks or burns can be flagged, but a camera cannot verify hidden faults or electrical safety.")
    if camera_context and any(x in q for x in ("value","price","worth","detected","object","item","camera")):
        return ("Latest camera context (model predictions, not confirmed identity): "+str(camera_context)[:1800]+"\nTreat all rupee values as broad category estimates, not live quotes. Exact model, weight, condition and buyer rates must be checked.")
    return ("The AI service is temporarily busy. I can still provide built-in e-waste safety and recycling guidance, and the camera can continue using YOLO detections with clearly labelled category estimates. "
            "I cannot honestly provide a full research-backed or general-purpose AI answer until an AI provider is available again.")

@app.post("/api/chat")
@login_required
def chat():
    data=request.get_json(silent=True) or {}
    message=str(data.get("message","")).strip()
    if not message and str(data.get("image_data","")).startswith("data:image/"):
        message="Please inspect the attached image and describe what is visible."
    if not message: return jsonify(error="Write a message first."),400
    if len(message)>7000: return jsonify(error="Message is too long."),413
    response_language=str(data.get("language","Auto")).strip()
    if re.search(r"who.*(created|built|made|owner|creator|boss)",message,re.I):
        return jsonify(reply="Sharvesh created me.",model="identity",provider="local",language=response_language)
    instructions=("You are E BOT, Ewaste Based Object Technology, a capable, friendly multilingual assistant. "
        + ("Reply in "+response_language+" throughout this conversation. " if response_language not in ("","Auto") else "Automatically identify the language of the user's latest message and reply naturally in that same language. If the user mixes Tamil and English or another language mix, use natural code-switching. ")
        + "Do not force English when the user is communicating in another language. "
        "Respond naturally to general questions, coding, study, science and e-waste. Never claim an image proves hidden damage, exact weight, working status or material purity. "
        "For e-waste identify wires, cables, PCBs, chips/ICs, batteries, chargers, adapters, connectors and small components by visible shape when reasonably supported; "
        "do not call an ordinary visible electronic component unidentified merely because it is small. Use 'uncertain' only when the image genuinely cannot support a name. "
        "Separate original retail value from current resale value and material recovery value. Give approximate INR ranges only with an explicit 'indicative estimate' label, "
        "and explain assumptions; do not claim a live market quote unless a dated buyer quote is supplied. Never invent a current market listing. "
        "If directly asked who created you, answer exactly 'Sharvesh created me.' Do not volunteer creator details.")
    context=data.get("camera_context","")
    if context: instructions+="\nLatest camera context (treat as model evidence, not certainty): "+str(context)[:1000]
    contents=[]
    for item in data.get("history",[])[-6:]:
        if isinstance(item,dict) and item.get("role") in ("user","assistant") and isinstance(item.get("content"),str):
            contents.append({"role":"user" if item["role"]=="user" else "model","parts":[{"text":item["content"][:1200]}]})
    parts=[{"text":message}]
    image_data=data.get("image_data")
    if isinstance(image_data,str) and image_data.startswith("data:image/") and "," in image_data:
        header,encoded=image_data.split(",",1)
        mime=header[5:].split(";")[0]
        if mime in ("image/jpeg","image/png","image/webp"):
            parts.append({"inline_data":{"mime_type":mime,"data":encoded}})
    contents.append({"role":"user","parts":parts})
    try:
        if (os.getenv("GROQ_API_KEY") or "").strip():
            try:
                reply,model=groq_generate(contents,instructions,600)
                return jsonify(reply=reply,model=model,provider="groq",language=response_language)
            except Exception as groq_exc:
                app.logger.warning("Groq chat unavailable: %s",type(groq_exc).__name__)
        reply,model=gemini_generate(contents,instructions,900)
        return jsonify(reply=reply,model=model,provider="gemini",language=response_language)
    except Exception as exc:
        app.logger.warning("Hosted chat AI unavailable; serving local guidance: %s",type(exc).__name__)
        return jsonify(reply=local_chat_fallback(message,context),model="local-fallback",provider="local",language=response_language,
            notice="Hosted AI is temporarily unavailable.")

_ROBOFLOW_CLIENT=None
_TRACKERS={}
_VISUAL_REVIEW_STATE={}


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

def canonical_ewaste_label(label):
    """Map public e-waste model taxonomies to useful component names; reject generic objects and people."""
    s=re.sub(r"[_\-]+"," ",str(label or "").lower()).strip()
    rules=[
        (r"\b(charger|charging|adapter|laptopadapter|power supply|battery charger|cable charger|phone charger)\b","Charger / adapter"),
        (r"\b(wire|wires|cable|cables|cord|cords|jumper|patch cord|internet cable)\b","Wire / cable"),
        (r"\b(plug|socket|connector|charging port|port board|extension|power strip|extension board)\b","Plug / connector"),
        (r"\b(battery|batteries|cell battery|button cell|coin cell|dry cell|cylindrical battery|lithium|lead acid|alkaline|phone battery|laptop battery|9v|aa battery|aaa battery|power bank|battery pack)\b","Battery"),
        (r"\b(pcb|printed circuit|motherboard|circuit board|charging port board|development board)\b","PCB / circuit board"),
        (r"\b(ic|chip|processor|cpu|transistor|semiconductor|microcontroller)\b","IC / chip / processor"),
        (r"\b(ram|memory|memory card|sd card)\b","RAM / memory"),
        (r"\b(hdd|hard disk|ssd|storage|flash drive|pendrive|usb drive)\b","Storage / drive"),
        (r"\b(capacitor|capacitors|capacitator|resistor|resistors|diode|inductor|relay|fuse|led|transistor|component|switch|circuit breaker|voltage regulator|heatsink|heat sink|jumper wire)\b","Electronic component"),
        (r"\b(keyboard|mouse|monitor|screen|display|laptop|notebook|desktop|computer|smart phone|smartphone|cellphone|mobile|phone|feature phone|iphone|nokia|samsung|tablet|router|network switch|printer|scanner|television|tv|camera|speaker|headphone|earphone|headset|remote control|remote|microphone|webcam|mic|bulb|lamp|cfl|fluorescent|light bulb|microwave|refrigerator|fridge|washing machine|air conditioner|fan|motor|iron|kettle|toaster|blender|ups|inverter|transformer|power backup|hair dryer|blow dry machine|water heater|radio|dvd player|gaming device|blood pressure monitor|boiler|ceiling fan|coffee machine|dishwasher|electric bicycle|electric guitar|exhaust fan|freezer|glucose meter|music player|neon sign|photovoltaic panel|projector|server|smart watch|smoke detector|soldering iron|stove|vacuum cleaner|tumble dryer|telephone set|appliance|electronic waste|e waste)\b","Electronic device / appliance"),
    ]
    for pattern,canonical in rules:
        if re.search(pattern,s):
            if canonical=="Electronic device / appliance":
                exact={
                    "keyboard":"Keyboard","computer keyboard":"Keyboard","mouse":"Computer mouse","computer mouse":"Computer mouse","monitor":"Monitor","flat panel monitor":"Monitor","crt monitor":"CRT monitor","screen":"Screen / display",
                    "display":"Screen / display","laptop":"Laptop","notebook":"Laptop","desktop":"Desktop computer",
                    "computer":"Computer","desktop pc":"Desktop computer","desktop":"Desktop computer","smart phone":"Smartphone","smartphone":"Smartphone","mobile":"Mobile phone",
                    "phone":"Mobile phone","tablet":"Tablet","router":"Router","network switch":"Network switch",
                    "printer":"Printer","scanner":"Scanner","television":"Television","tv":"Television","flat panel tv":"Television","crt tv":"CRT television",
                    "camera":"Camera","speaker":"Speaker","headphone":"Headphones","earphone":"Earphones",
                    "remote control":"Remote control","microphone":"Microphone","webcam":"Webcam","mic":"Microphone","headset":"Headset","blood pressure monitor":"Blood pressure monitor","boiler":"Boiler","ceiling fan":"Ceiling fan","coffee machine":"Coffee machine","dishwasher":"Dishwasher","electric bicycle":"Electric bicycle","electric guitar":"Electric guitar","exhaust fan":"Exhaust fan","freezer":"Freezer","glucose meter":"Glucose meter","music player":"Music player","neon sign":"Neon sign","photovoltaic panel":"Photovoltaic panel","projector":"Projector","server":"Server","smart watch":"Smart watch","smoke detector":"Smoke detector","soldering iron":"Soldering iron","stove":"Electric stove","vacuum cleaner":"Vacuum cleaner","tumble dryer":"Tumble dryer","telephone set":"Telephone set","bulb":"Bulb / lamp","lamp":"Bulb / lamp","cfl":"CFL bulb","fluorescent":"Fluorescent lamp","light bulb":"Bulb / lamp","ups":"UPS","inverter":"Inverter","transformer":"Transformer","power backup":"Power backup","microwave":"Microwave","refrigerator":"Refrigerator",
                    "fridge":"Refrigerator","washing machine":"Washing machine","air conditioner":"Air conditioner",
                    "fan":"Fan","motor":"Motor","iron":"Electric iron","kettle":"Electric kettle",
                    "toaster":"Toaster","blender":"Blender","appliance":"Electronic appliance",
                    "electronic waste":"Electronic waste item","e waste":"Electronic waste item"
                }
                return exact.get(s,canonical)
            return canonical
    return None

def roboflow_ensemble(image_path):
    """Union specialist e-waste models so each model adds its own classes; never merge general COCO people into e-waste."""
    primary=os.getenv("ROBOFLOW_MODEL_ID","e-waste-dataset-r0ojc/43").strip()
    configured=os.getenv("ROBOFLOW_MODEL_IDS","").strip()
    model_ids=[primary]+([x.strip() for x in configured.split(",") if x.strip()] if configured else [])
    # Broad coverage includes appliance/accessory labels, while the component model adds small PCB parts.
    model_ids += ["balanced-e-waste-dataset/3","pcb-collect/1","e-waste-detection-model/5"]
    model_ids=list(dict.fromkeys(x for x in model_ids if x))[:4]
    global _ROBOFLOW_CLIENT
    key=(os.getenv("ROBOFLOW_API_KEY") or "").strip()
    if not key: raise RuntimeError("ROBOFLOW_API_KEY is not configured.")
    if _ROBOFLOW_CLIENT is None:
        from inference_sdk import InferenceHTTPClient
        _ROBOFLOW_CLIENT=InferenceHTTPClient(api_url="https://serverless.roboflow.com",api_key=key)
    outputs=[]
    def infer_one(model_id):
        try:
            from inference_sdk import InferenceHTTPClient
            client=InferenceHTTPClient(api_url="https://serverless.roboflow.com",api_key=key)
            raw=client.infer(image_path,model_id=model_id)
            items=[]
            for item in roboflow_predictions(raw):
                canonical=canonical_ewaste_label(item["name"])
                if not canonical or item["confidence"]<float(os.getenv("EWASTE_MIN_CONF","0.22")):
                    continue
                item["raw_label"]=item["name"]
                item["name"]=canonical
                item["source_model"]=model_id
                items.append(item)
            return model_id,items,None
        except Exception as model_exc:
            return model_id,[],model_exc
    from concurrent.futures import ThreadPoolExecutor, as_completed
    with ThreadPoolExecutor(max_workers=min(4,len(model_ids))) as pool:
        futures=[pool.submit(infer_one,model_id) for model_id in model_ids]
        for future in as_completed(futures):
            model_id,items,error=future.result()
            if error:
                app.logger.warning("E-waste detector unavailable (%s): %s",model_id,type(error).__name__)
            outputs.extend(items)
    # Merge overlapping duplicate detections, preserving all independent model evidence.
    def iou(a,b):
        x1=max(a[0],b[0]); y1=max(a[1],b[1]); x2=min(a[2],b[2]); y2=min(a[3],b[3])
        inter=max(0,x2-x1)*max(0,y2-y1)
        aa=max(0,a[2]-a[0])*max(0,a[3]-a[1]); bb=max(0,b[2]-b[0])*max(0,b[3]-b[1])
        return inter/max(1e-9,aa+bb-inter)
    merged=[]
    for item in sorted(outputs,key=lambda x:x["confidence"],reverse=True):
        match=next((m for m in merged if m["name"]==item["name"] and iou(m["box"],item["box"])>=0.40),None)
        if match is None:
            out=item.copy();out["source_models"]=[item["source_model"]]
            merged.append(out)
        else:
            match["source_models"]=sorted(set(match["source_models"]+[item["source_model"]]))
            match["confidence"]=max(match["confidence"],item["confidence"])
            match["box"]=[round((match["box"][i]+item["box"][i])/2,2) for i in range(4)]
    for item in merged:
        item["verified"]=len(item["source_models"])>1
        item["category"]="e-waste component candidate"
        item["candidate_labels"]=[item["raw_label"]]
        item["verification_source"]="e-waste specialist model(s): "+", ".join(item["source_models"])
    return {"predictions":merged},len(model_ids)>1

def roboflow_predictions(raw):
    items=[]
    for p in raw.get("predictions",[]):
        x=float(p.get("x",0)); y=float(p.get("y",0)); w=float(p.get("width",0)); h=float(p.get("height",0))
        items.append({"name":str(p.get("class","unknown")),"confidence":round(float(p.get("confidence",0)),3),
                      "box":[round(x-w/2,2),round(y-h/2,2),round(x+w/2,2),round(y+h/2,2)]})
    return items

def roboflow_damage_review(image_path, predictions):
    """Run defect YOLO on each detected e-waste crop; PCB crops also get a PCB-specific model."""
    if not predictions:
        return []
    key=(os.getenv("ROBOFLOW_API_KEY") or "").strip()
    if not key:
        return [{"object":p.get("name","Electronic item"),"track_id":p.get("track_id"),
                 "model_status":"not configured","summary":"Damage YOLO is not configured; visual AI review only.",
                 "location":"Not model-localised"} for p in predictions[:20]]
    try:
        import cv2
        frame=cv2.imread(image_path)
        if frame is None:
            raise RuntimeError("image decode failed")
        height,width=frame.shape[:2]
        global _ROBOFLOW_CLIENT
        if _ROBOFLOW_CLIENT is None:
            from inference_sdk import InferenceHTTPClient
            _ROBOFLOW_CLIENT=InferenceHTTPClient(api_url="https://serverless.roboflow.com",api_key=key)
    except Exception as exc:
        app.logger.warning("Damage YOLO setup failed: %s",type(exc).__name__)
        return [{"object":p.get("name","Electronic item"),"track_id":p.get("track_id"),
                 "model_status":"unavailable","summary":"Damage YOLO could not start; visual AI review remains available.",
                 "location":"Not model-localised"} for p in predictions[:20]]
    generic_model=os.getenv("DAMAGE_MODEL_ID","yolo-ykz5j/4").strip()
    pcb_model=os.getenv("PCB_DAMAGE_MODEL_ID","pcb-inspector-wwqtq/pcb-ryqxj-tsr64-6-yolo11n-t1").strip()
    pcb_defect_model=os.getenv("PCB_DEFECT_MODEL_ID","pcb-defects-detection-gxn7r/1").strip()
    battery_damage_model=os.getenv("BATTERY_DAMAGE_MODEL_ID","ai-battery-project-13sip/1").strip()
    battery_type_model=os.getenv("BATTERY_TYPE_MODEL_ID","battery-types/6").strip()
    cable_damage_model=os.getenv("CABLE_DAMAGE_MODEL_ID","cable-damage-fgyc1/2").strip()
    evidence=[]
    for item in predictions[:20]:
        category=str(item.get("category","")).lower()
        if category and not ("e-waste" in category or "electronic" in category):
            evidence.append({"object":item.get("name","Object"),"track_id":item.get("track_id"),
                "model_status":"skipped · not confirmed e-waste",
                "summary":"This detection was not confirmed as e-waste, so the component damage models were not applied.",
                "location":"Not applicable"})
            continue
        box=item.get("box")
        if not isinstance(box,(list,tuple)) or len(box)<4:
            evidence.append({"object":item.get("name","Electronic item"),"track_id":item.get("track_id"),
                "model_status":"no component box","summary":"The detector supplied no component bounding box, so a component-specific damage crop could not be made.",
                "location":"Not model-localised"})
            continue
        try:
            x1,y1,x2,y2=[float(v) for v in box[:4]]
            if max(abs(x1),abs(y1),abs(x2),abs(y2))<=1.5:
                x1*=width; x2*=width; y1*=height; y2*=height
            x1,y1,x2,y2=int(max(0,x1)),int(max(0,y1)),int(min(width,x2)),int(min(height,y2))
            if x2<=x1 or y2<=y1:
                raise ValueError("invalid component box")
            pad=max(8,int(max(x2-x1,y2-y1)*0.14))
            left,top=max(0,x1-pad),max(0,y1-pad)
            right,bottom=min(width,x2+pad),min(height,y2+pad)
            crop=frame[top:bottom,left:right]
            if crop.size==0:
                raise ValueError("empty crop")
            with tempfile.NamedTemporaryFile(suffix=".jpg",delete=False) as f:
                crop_path=f.name
            cv2.imwrite(crop_path,crop)
            crop_h,crop_w=crop.shape[:2]
            item_name=str(item.get("name","")).lower()
            is_pcb=any(k in item_name for k in ("pcb","circuit","motherboard","board"))
            is_battery=any(k in item_name for k in ("battery","cell"))
            is_cable=any(k in item_name for k in ("wire","cable","cord"))
            model_jobs=[("general surface-damage YOLO",generic_model,True)]
            battery_type=None
            battery_type_confidence=None
            if is_battery:
                model_jobs.append(("battery swelling and damage YOLO",battery_damage_model,False))
            if is_cable:
                model_jobs.append(("cable-break damage YOLO",cable_damage_model,False))
            if is_pcb:
                model_jobs.append(("PCB-specific defect YOLO",pcb_model,False))
                model_jobs.append(("PCB trace and open-circuit defect YOLO",pcb_defect_model,False))
            findings=[]
            model_errors=[]
            for model_label,model_id,filter_generic in model_jobs:
                try:
                    raw=_ROBOFLOW_CLIENT.infer(crop_path,model_id=model_id)
                    for det in roboflow_predictions(raw):
                        label=str(det.get("name","damage")).replace("_"," ").strip()
                        if filter_generic and not re.search(r"crack|damage|hole|corrosion|burn|scratch|scrach|spall|peel|erosion|spot|surface",label,re.I):
                            continue
                        bx=det.get("box",[0,0,0,0])
                        cx=((bx[0]+bx[2])/2)/max(1,crop_w)
                        cy=((bx[1]+bx[3])/2)/max(1,crop_h)
                        horiz="left" if cx<0.34 else ("right" if cx>0.66 else "centre")
                        vert="upper" if cy<0.34 else ("lower" if cy>0.66 else "middle")
                        findings.append({"label":label,"confidence":round(float(det.get("confidence",0))*100,1),
                            "model":model_label,"location":vert+"-"+horiz+" part of component",
                            "box":[round(bx[0]+left,1),round(bx[1]+top,1),round(bx[2]+left,1),round(bx[3]+top,1)]})
                except Exception as model_exc:
                    model_errors.append(model_label+" unavailable")
                    app.logger.warning("Damage model inference failed (%s): %s",model_label,type(model_exc).__name__)
            if is_battery:
                try:
                    type_raw=_ROBOFLOW_CLIENT.infer(crop_path,model_id=battery_type_model)
                    type_items=roboflow_predictions(type_raw)
                    if type_items:
                        best_type=max(type_items,key=lambda x:x.get("confidence",0))
                        battery_type=str(best_type.get("name","")).replace("_"," ").strip()
                        battery_type_confidence=round(float(best_type.get("confidence",0))*100,1)
                except Exception as type_exc:
                    app.logger.warning("Battery type YOLO unavailable: %s",type(type_exc).__name__)
            try:
                os.unlink(crop_path)
            except OSError:
                pass
            if findings:
                summary="; ".join(f"{f['label']} ({f['confidence']}%) at {f['location']}" for f in findings[:12])
                locations="; ".join(dict.fromkeys(f["location"] for f in findings))
                status="experimental YOLO detections"
            else:
                summary="No target defect class detected by the damage YOLO models; this does NOT prove the component is undamaged."
                locations="No damage box returned by the model."
                status="models ran; no target defect detected" if not model_errors else "partial model availability"
            if model_errors:
                summary+=". "+"; ".join(model_errors)+"."
            evidence.append({"object":item.get("name","Electronic item"),"track_id":item.get("track_id"),
                "model_status":status,"summary":summary,"location":locations,
                "findings":findings,"battery_type":battery_type,"battery_type_confidence":battery_type_confidence,
                "models":[x[0]+" ("+x[1]+")" for x in model_jobs]+(["battery type YOLO ("+battery_type_model+")"] if is_battery else [])})
        except Exception as exc:
            evidence.append({"object":item.get("name","Electronic item"),"track_id":item.get("track_id"),
                "model_status":"crop unavailable","summary":"A per-component damage crop could not be processed; visual AI review remains available.",
                "location":"Not model-localised"})
            app.logger.warning("Damage crop failed: %s",type(exc).__name__)
    return evidence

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
            out["candidate_labels"]=[item["name"]]
            out["verified"]=False
            out["category"]="e-waste specialist candidate"
            out["verification_source"]="specialist model label; no matching COCO class (small components and wires may not exist in COCO)"
            merged.append(out)
    for idx,item in enumerate(general):
        if idx in used: continue
        out=item.copy(); out["verified"]=False
        out["category"]="general object"
        out["verification_source"]="general YOLO model prediction"
        merged.append(out)
    return merged

_LIVE_SCAN_STATE={}

def maybe_save_live_scan(predictions):
    """Record a new live-camera item set once, not every two-second frame."""
    user_id=session.get("uid")
    if not user_id: return
    now=time.monotonic()
    if not predictions:
        state=_LIVE_SCAN_STATE.setdefault(str(user_id),{})
        state["empty_since"]=state.get("empty_since") or now
        return
    stable=[]
    for item in predictions:
        stable.append((str(item.get("name","")).lower(),str(item.get("track_id") or "")))
    signature=tuple(sorted(stable))
    key=str(user_id)
    state=_LIVE_SCAN_STATE.get(key,{})
    same=state.get("signature")==signature
    disappeared_for=now-float(state.get("empty_since") or state.get("last_seen") or 0)
    new_appearance=not same or (state.get("empty_since") and disappeared_for>=10)
    if new_appearance:
        save_scan("live-yolo",predictions,[],"Live camera YOLO scan; one history record per newly detected item set.")
        _LIVE_SCAN_STATE[key]={"signature":signature,"last_seen":now,"empty_since":None}
    else:
        state["last_seen"]=now
        state["empty_since"]=None
        _LIVE_SCAN_STATE[key]=state

@app.post("/api/track")
@login_required
def track():
    if "image" not in request.files: return jsonify(error="No camera frame received."),400
    with tempfile.NamedTemporaryFile(suffix=".jpg",delete=False) as f: request.files["image"].save(f.name); path=f.name
    try:
        raw,ensemble_used=roboflow_ensemble(path)
        specialist=assign_track_ids(raw.get("predictions",[]))
        general=[]
        general_status="General-object model unavailable; specialist e-waste results remain active."
        try:
            general_raw=roboflow_general_infer(path)
            general=roboflow_predictions(general_raw)
            general=[p for p in general if float(p.get("confidence",0))>=float(os.getenv("GENERAL_OBJECT_MIN_CONF","0.28"))]
            general_status="General YOLO checked common objects and people; non-electronic items are never priced."
        except Exception as general_exc:
            app.logger.warning("General-object YOLO unavailable (%s)",type(general_exc).__name__)
        combined=fuse_specialist_and_general(specialist,general) if general else specialist
        ewaste=[p for p in combined if canonical_ewaste_label(p.get("name"))]
        other=[p for p in combined if not canonical_ewaste_label(p.get("name"))]
        ewaste=assign_track_ids(enrich_predictions(ewaste))
        maybe_save_live_scan(ewaste)
        app.logger.info("Live YOLO frame: %d e-waste and %d general-object detections; ensemble=%s",len(ewaste),len(other),ensemble_used)
        return jsonify(provider="roboflow-ewaste-plus-general-yolo",predictions=ewaste,general_predictions=other,tracking=True,
                       specialist_models=["e-waste-dataset-r0ojc/43","balanced-e-waste-dataset/3","pcb-collect/1","e-waste-detection-model/5"],
                       general_model=os.getenv("GENERAL_OBJECT_MODEL_ID","yolov8n-640"),
                       ensemble=ensemble_used,tracking_method="IoU association for e-waste specialist detections",
                       verification=general_status)
    except Exception as exc:
        app.logger.exception("Dual-model live inference failed (%s)",type(exc).__name__)
        return jsonify(error="Live YOLO inference failed. Check Roboflow API access and model availability."),502
    finally:
        try: os.unlink(path)
        except OSError: pass

MATERIAL_PROFILES=[
    (("wire","cable","cord"),"Wires & cables","Copper conductor; PVC or rubber insulation (category estimate)",0.15,20,180),
    (("pcb","circuit","motherboard","board"),"PCBs & circuit boards","Copper traces; glass-fibre/epoxy laminate; solder and electronic parts",0.28,30,320),
    (("battery","cell"),"Batteries","Battery casing and electrode materials; chemistry not verified by a normal camera",0.30,10,220),
    (("charger","adapter","power supply"),"Chargers & adapters","Copper; plastic casing; steel parts; small circuit board",0.22,8,90),
    (("ram","memory"),"Memory modules","PCB laminate; copper contacts; silicon memory chips",0.04,20,180),
    (("chip","ic","processor","cpu"),"ICs & chips","Silicon die; copper or gold-plated contacts; resin package",0.015,10,300),
    (("phone","mobile"),"Phones & handheld devices","Glass; aluminium or plastic; copper; PCB; battery (mixed)",0.20,40,350),
    (("laptop","notebook"),"Computers & laptops","Aluminium/plastic; copper; PCB; glass; battery (mixed)",1.80,120,1200),
    (("screen","monitor","display"),"Screens & displays","Glass; aluminium/plastic frame; copper; circuit boards",2.50,70,700),
    (("connector","plug","socket"),"Plugs & connectors","Copper/brass contacts; plastic insulation",0.06,5,45),
    (("keyboard","mouse"),"Input devices","ABS plastic; copper; small PCB and metal contacts",0.35,10,80),
    (("router","network switch","modem"),"Network equipment","Plastic/steel casing; copper; PCB; silicon components",0.45,20,180),
    (("printer","scanner"),"Printers & scanners","Steel; plastic; copper; motors; circuit boards",4.0,80,600),
    (("speaker","headphone","earphone","headset"),"Audio equipment","Plastic/metal; copper wire; magnet; circuit board",0.20,8,110),
    (("fan","motor"),"Motors & fans","Copper windings; steel; aluminium; plastic",1.6,50,450),
    (("ups","inverter"),"UPS & inverters","Steel; copper; power electronics; battery (if included)",6.0,120,1000),
    (("bulb","lamp","cfl"),"Lamps & bulbs","Glass/plastic; aluminium; small circuit/electrical parts",0.08,2,35),
    (("tv","television"),"Televisions","Glass; plastics; steel; copper; circuit boards",8.0,150,1200),
    (("refrigerator","fridge"),"Large appliances","Steel; aluminium; copper; plastics; insulation",35.0,350,2600),
    (("capacitor","resistor","component"),"Electronic components","Copper/metal leads; ceramic or resin body; silicon varies by part",0.02,2,80)
]

def material_profile(name):
    label=str(name or "").lower()
    match=next((p for p in MATERIAL_PROFILES if any(k in label for k in p[0])),None)
    if not match:
        return {"product_group":"Other e-waste","material_type":"Mixed electronic materials; exact composition not visually verified",
            "estimated_weight_kg":0.25,"estimated_weight_kg_range":[0.1,0.5],
            "estimated_recovery_value_inr_range":[5,100],"material_method":"YOLO-category estimate"}
    _,group,materials,weight,low,high=match
    retail_ranges={"Wires & cables":[100,800],"PCBs & circuit boards":[500,12000],"Batteries":[300,8000],"Chargers & adapters":[300,3000],"Memory modules":[500,8000],"ICs & chips":[100,30000],"Phones & handheld devices":[4000,100000],"Computers & laptops":[20000,200000],"Screens & displays":[1000,30000],"Plugs & connectors":[20,800],"Input devices":[200,5000],"Network equipment":[500,10000],"Printers & scanners":[2000,40000],"Audio equipment":[200,15000],"Motors & fans":[300,8000],"UPS & inverters":[2000,30000],"Lamps & bulbs":[50,1000],"Televisions":[5000,100000],"Large appliances":[10000,80000],"Electronic components":[1,500]}
    return {"product_group":group,"material_type":materials,
        "estimated_weight_kg":weight,"estimated_weight_kg_range":[round(weight*.65,3),round(weight*1.35,3)],
        "estimated_original_value_inr_range":retail_ranges.get(group,[100,10000]),
        "estimated_recovery_value_inr_range":[low,high],"material_method":"YOLO-category estimate; not laboratory verified"}

def enrich_predictions(predictions):
    enriched=[]
    for item in (predictions or [])[:20]:
        if not isinstance(item,dict): continue
        row=dict(item)
        row.update(material_profile(row.get("name") or row.get("raw_label")))
        row.setdefault("recovery_decision","RECYCLABLE · pending physical and safety checks")
        row.setdefault("recommended_action","Keep dry and separate; route to an authorised e-waste recycler after safe handling checks.")
        enriched.append(row)
    return enriched

def attach_damage_metadata(predictions,evidence):
    evidence=evidence if isinstance(evidence,list) else []
    for index,item in enumerate(predictions):
        ev=evidence[index] if index<len(evidence) and isinstance(evidence[index],dict) else {}
        summary=str(ev.get("summary") or "No visible damage was confirmed; this is not proof of an undamaged item.")
        item["visible_damage"]=summary
        item["damage_location"]=str(ev.get("location") or "No damaged region was localised in this image.")
        labels=" ".join(str(x.get("label","")) for x in ev.get("findings",[]) if isinstance(x,dict)).lower()
        severe=bool(re.search(r"completely destroyed|fully destroyed|burnt through|melted through|shattered beyond repair",summary.lower()+" "+labels))
        item["recovery_decision"]="NOT RECOVERABLE · visible destruction requires confirmation" if severe else "RECYCLABLE · pending physical and safety checks"
        item["recommended_action"]=("Isolate safely; do not power on. Arrange specialist hazardous-waste assessment." if "battery" in str(item.get("name","")).lower()
            else "Keep dry; do not dismantle. Route to an authorised e-waste recycler for material recovery.")
        item["damage_severity"]="severe visible damage" if severe else ("defect detected" if ev.get("findings") else "no target defect confirmed")
        factor=condition_factor(ev)
        base_range=item.get("estimated_recovery_value_inr_range",[5,100])
        if isinstance(base_range,(list,tuple)) and len(base_range)>=2:
            low=max(0,int(round(float(base_range[0])*factor/10)*10))
            high=max(low,int(round(float(base_range[1])*factor/10)*10))
            item["estimated_recovery_value_inr_range_before_damage"]=list(base_range[:2])
            item["estimated_recovery_value_inr_range"]=[low,high]
    return predictions

def condition_factor(evidence):
    if not isinstance(evidence,dict): return 0.62
    text=(str(evidence.get("summary",""))+" "+" ".join(str(x.get("label","")) for x in evidence.get("findings",[]) if isinstance(x,dict))).lower()
    if re.search(r"completely destroyed|fully destroyed|burnt through|melted through|shattered beyond repair",text): return 0.08
    if re.search(r"burn|swollen|open circuit|broken|crack|cracked|corrosion|corroded|missing|short spur|mouse bite",text): return 0.35
    if evidence.get("findings"): return 0.55
    status=str(evidence.get("model_status","")).lower()
    if "models ran" in status: return 0.88
    if any(word in status for word in ("not configured","unavailable","crop unavailable")): return 0.72
    return 0.75

def adjust_rupee_range(value,factor):
    nums=[int(x.replace(",","")) for x in re.findall(r"\d[\d,]*",str(value))]
    if len(nums)<2: return value
    lo=max(0,int(round(nums[0]*factor/10)*10))
    hi=max(lo,int(round(nums[1]*factor/10)*10))
    return "₹"+format(lo,",")+"–₹"+format(hi,",")

def insert_material_fields(report,predictions):
    blocks=re.split(r"(?=^\s*\d+\.\s*(?:MOST LIKELY OBJECT|OBJECT|CATEGORY))",str(report or ""),flags=re.I|re.M)
    out=[]
    for index,block in enumerate(blocks):
        if not block.strip(): continue
        if index<len(predictions) and "MATERIAL INTELLIGENCE:" not in block.upper():
            item=predictions[index]
            addition="MATERIAL INTELLIGENCE: "+str(item.get("material_type","Mixed electronic materials; composition not verified"))
            desc=re.search(r"(?im)^\s*DESCRIPTION\s*[:—-][^\n]*",block)
            if desc: block=block[:desc.end()]+"\n"+addition+block[desc.end():]
            else: block=block.rstrip()+"\n"+addition
        out.append(block.strip())
    return "\n\n".join(out) if out else str(report or "")

def local_scan_time(value):
    try:
        parsed=datetime.strptime(str(value),"%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
        return parsed.astimezone(ZoneInfo("Asia/Kolkata"))
    except Exception:
        return datetime.now(ZoneInfo("Asia/Kolkata"))


def fallback_component_report(predictions, damage_evidence=None):
    """Transparent estimate-only report when multimodal visual AI is unavailable."""
    if not predictions:
        return "NO E-WASTE DETECTED: No electronic item is visible in this frame."
    groups=[
        (("wire","cable","cord"),"Wire / cable","₹100–₹800","₹10–₹250"),
        (("pcb","circuit","motherboard"),"PCB / circuit board","₹300–₹12,000","₹20–₹1,500"),
        (("chip","ic","processor","cpu"),"IC / chip / processor","₹100–₹30,000","₹0–₹3,000"),
        (("ram","memory"),"RAM module","₹500–₹8,000","₹50–₹2,500"),
        (("battery","cell"),"Battery / cell","₹100–₹5,000","₹0–₹500"),
        (("charger","adapter","power supply"),"Charger / adapter","₹300–₹3,000","₹20–₹600"),
        (("phone","mobile"),"Mobile phone","₹4,000–₹1,00,000","₹100–₹20,000"),
        (("laptop","notebook"),"Laptop","₹20,000–₹2,00,000","₹300–₹35,000"),
        (("screen","monitor","display"),"Screen / display","₹1,000–₹30,000","₹0–₹4,000"),
        (("fan","motor"),"Motor / fan","₹300–₹8,000","₹20–₹1,500"),
        (("connector","plug","socket"),"Connector / plug","₹20–₹800","₹0–₹100"),
        (("keyboard","mouse"),"Keyboard / mouse","₹200–₹5,000","₹10–₹500"),
        (("router","network switch","modem"),"Router / network switch","₹500–₹10,000","₹20–₹1,000"),
        (("printer","scanner"),"Printer / scanner","₹2,000–₹40,000","₹50–₹3,000"),
        (("speaker","headphone","earphone","headset"),"Speaker / headphones","₹200–₹15,000","₹10–₹1,500"),
        (("camera","webcam"),"Camera","₹1,000–₹50,000","₹50–₹5,000"),
        (("remote",),"Remote control","₹100–₹2,000","₹10–₹200"),
        (("ups","inverter"),"UPS / inverter","₹2,000–₹30,000","₹100–₹5,000"),
        (("bulb","lamp","cfl"),"Bulb / lamp","₹50–₹1,000","₹0–₹100"),
        (("tv","television"),"Television","₹5,000–₹1,00,000","₹200–₹8,000"),
        (("refrigerator","fridge"),"Refrigerator","₹10,000–₹80,000","₹500–₹8,000"),
        (("capacitor","resistor","component"),"Electronic component","₹1–₹500","₹0–₹50")]
    reports=[]
    for n,item in enumerate(predictions[:20],1):
        name=str(item.get("name","Electronic item")).lower()
        match=next((g for g in groups if any(k in name for k in g[0])),None)
        label,before,after=(match[1],match[2],match[3]) if match else (str(item.get("name","Electronic item")).title(),"₹100–₹10,000","₹0–₹2,000")
        confidence=round(float(item.get("confidence",0) or 0)*100)
        evidence=(damage_evidence[n-1] if isinstance(damage_evidence,list) and len(damage_evidence)>=n else {})
        after=adjust_rupee_range(after,condition_factor(evidence))
        item.update(material_profile(item.get("name","")))
        before_range=item.get("estimated_original_value_inr_range",[100,10000])
        recovery_range=item.get("estimated_recovery_value_inr_range",[5,100])
        factor=condition_factor(evidence)
        after_range=[max(0,int(round(float(recovery_range[0])*factor/10)*10)),max(0,int(round(float(recovery_range[1])*factor/10)*10))]
        after_range[1]=max(after_range[0],after_range[1])
        item["estimated_original_value_inr_range"]=before_range
        item["estimated_recovery_value_inr_range_before_damage"]=recovery_range
        item["estimated_recovery_value_inr_range"]=after_range
        before="₹"+format(int(before_range[0]),",")+"–₹"+format(int(before_range[1]),",")
        after="₹"+format(after_range[0],",")+"–₹"+format(after_range[1],",")
        materials=item.get("material_type","Mixed electronic materials; exact composition not visually verified")
        weight=item.get("estimated_weight_kg_range",[0.1,0.5])
        damage_summary=evidence.get("summary","No visible damage confirmed in this image; close-up inspection is recommended. This does not prove the item is undamaged.")
        damage_location=evidence.get("location","No damaged pixel region was identified in this frame.")
        reports.append(
            f"{n}. OBJECT: {label} (detector confidence {confidence}%).\n"
            "DESCRIPTION: E-waste category identified by specialist YOLO.\n"
            f"MATERIAL INTELLIGENCE: {materials} (YOLO-category estimate; not laboratory verified).\n"
            f"ESTIMATED WEIGHT: {weight[0]}–{weight[1]} kg (category-average estimate).\n"
            f"VISIBLE DAMAGE: {damage_summary}\n"
            f"DAMAGE LOCATION: {damage_location}\n"
            "VISUAL CONDITION: Not function-tested.\n"
            f"RECOVERY DECISION: {item.get('recovery_decision','RECYCLABLE pending physical and safety checks')}\n"
            f"RECOMMENDED ACTION: {item.get('recommended_action','Keep dry; use an authorised e-waste recycler after safety checks.')}\n"
            f"BEFORE DAMAGE VALUE: {before} (indicative intact-category estimate).\n"
            f"AFTER DAMAGE VALUE: {after} (indicative condition-adjusted estimate; assumes visible damage/unknown function).")
    return "\n\n".join(reports)


def sanitize_ewaste_review(review):
    """Remove any AI-generated non-electronic item reports before the UI can show prices."""
    value=str(review or "").strip()
    if not value:
        return "NO E-WASTE DETECTED: No electronic item is visible in this frame."
    if value.upper().startswith("NO E-WASTE DETECTED"):
        return value
    blocks=re.split(r"(?=\n?\s*\d+\.\s*(?:MOST LIKELY OBJECT|OBJECT|CATEGORY))",value,flags=re.I)
    kept=[]
    for block in blocks:
        if not block.strip():
            continue
        match=re.search(r"(?:MOST LIKELY OBJECT(?:\s*/\s*CATEGORY)?|OBJECT|CATEGORY)\s*[:—-]\s*([^\n]+)",block,re.I)
        if match:
            object_label=match.group(1).split(";")[0].split("|")[0].strip()
            if not re.search(r"\b(person|people|human|man|woman|child|worker|face|hand|dog|cat|bird|chair|table|bottle|cup)\b",object_label,re.I) and canonical_ewaste_label(object_label):
                kept.append(block.strip())
        elif not re.search(r"\b(person|people|human|man|woman|child|worker|face|hand|dog|cat|bird|chair|table|bottle|cup)\b",block[:100],re.I) and canonical_ewaste_label(block[:100]):
            kept.append(block.strip())
    if kept:
        return "\n\n".join(kept)
    return "NO E-WASTE DETECTED: No electronic item was confidently identified. No non-electronic item was priced."

def public_translate_text(text, code, source="auto"):
    """Try Google Translate's public endpoint, then MyMemory's free translation endpoint."""
    import requests
    value=str(text or "").strip()
    if not value:
        return value
    errors=[]
    try:
        response=requests.get("https://translate.googleapis.com/translate_a/single",
            params={"client":"gtx","sl":source,"tl":code,"dt":"t","q":value[:4500]},
            headers={"User-Agent":"Mozilla/5.0 E-Cycle-AI/3.0"},timeout=(4,10))
        response.raise_for_status()
        translated="".join(part[0] for part in response.json()[0] if part and part[0]).strip()
        if translated:
            return translated
    except Exception as exc:
        errors.append(type(exc).__name__)
    try:
        source_code="en" if source=="auto" else source
        pieces=[]
        remaining=value
        while remaining:
            if len(remaining)<=430:
                piece,remaining=remaining,""
            else:
                cut=remaining.rfind(" ",0,430)
                if cut<180: cut=430
                piece,remaining=remaining[:cut],remaining[cut:].lstrip()
            response=requests.get("https://api.mymemory.translated.net/get",
                params={"q":piece,"langpair":source_code+"|"+code},timeout=(4,10))
            response.raise_for_status()
            payload=response.json()
            translated=str((payload.get("responseData") or {}).get("translatedText") or "").strip()
            if not translated or payload.get("responseStatus",200)!=200:
                raise RuntimeError("MyMemory returned no translation")
            pieces.append(html.unescape(translated))
        if pieces:
            return " ".join(pieces)
    except Exception as exc:
        errors.append(type(exc).__name__)
    app.logger.warning("Public translation providers unavailable: %s",",".join(errors) or "empty result")
    return ""


def translate_report_values(report, language):
    """Translate each displayed value independently; preserve field keys and all currency/number tokens."""
    codes={"English":"en","தமிழ்":"ta","हिन्दी":"hi","తెలుగు":"te","ಕನ್ನಡ":"kn","മലയാളം":"ml","বাংলা":"bn","मराठी":"mr",
           "Español":"es","Français":"fr","العربية":"ar","中文":"zh-CN","日本語":"ja"}
    code=codes.get(str(language or "English"))
    if not code or not report or language=="English":
        return report
    lines=str(report).splitlines()
    translatable={"MOST LIKELY OBJECT / CATEGORY","MOST LIKELY OBJECT","OBJECT","CATEGORY","DESCRIPTION",
        "VISIBLE DAMAGE","DAMAGE LOCATION","VISUAL CONDITION","RECOVERY DECISION","WHAT TO CHECK NEXT",
        "CONFIDENCE","BATTERY TYPE","MATERIAL INTELLIGENCE","ESTIMATED WEIGHT","RECOVERY DECISION","RECOMMENDED ACTION","BEFORE DAMAGE VALUE","AFTER DAMAGE VALUE"}
    translated_any=False
    amount_pattern=re.compile(r"₹\s*[\d,]+(?:\s*[–—-]\s*₹?\s*[\d,]+)?|\b\d+(?:\.\d+)?%")
    for i,line in enumerate(lines):
        match=re.match(r"^(\s*(?:\d+\.\s*)?)([A-Z][A-Z /()_-]+):\s*(.*)$",line)
        if not match or match.group(2).strip() not in translatable or not match.group(3).strip():
            continue
        value=match.group(3).strip()
        protected=[]
        def hold(token):
            protected.append(token)
            return "Q"+str(len(protected)-1)+"Q"
        safe=amount_pattern.sub(lambda m:hold(m.group(0)),value)
        translated=public_translate_text(safe,code,"auto")
        if translated:
            for n,token in enumerate(protected):
                translated=translated.replace("Q"+str(n)+"Q",token)
            lines[i]=match.group(1)+match.group(2)+": "+translated
            translated_any=True
    if not any(re.match(r"^\s*(?:\d+\.\s*)?(?:OBJECT|CATEGORY|DESCRIPTION|VISIBLE DAMAGE|DAMAGE LOCATION):",x) for x in lines):
        prefix=""
        source=str(report).strip()
        if source.upper().startswith("NO E-WASTE DETECTED:"):
            prefix="NO E-WASTE DETECTED: "
            source=source.split(":",1)[1].strip()
        translated=public_translate_text(source,code,"auto")
        return prefix+translated if translated else report
    return "\n".join(lines) if translated_any else report


def component_review(image_path, predictions, damage_evidence=None, language="English"):
    """Multimodal Gemini visual review; no OpenAI calls."""
    if not (os.getenv("GEMINI_API_KEY") or os.getenv("GROQ_API_KEY") or "").strip(): return None
    with open(image_path,"rb") as f: encoded=base64.b64encode(f.read()).decode("ascii")
    language=str(language or "English")
    if language=="Auto": language="English"
    prompt=("You are an e-waste-only inspector. Keep every field label AND the object category name in English for the interface parser; write descriptions, damage, condition and recommendations in "+language+". "
    "Ignore people, faces, hands, clothing, furniture, pets, scenery and every non-electronic background object. NEVER assign rupee values to a person or non-electronic object. "
    "Report ONLY visible electronic waste, electrical/electronic components, cables, wires, plugs, sockets, chargers, adapters, batteries of all visible types, PCBs, chips, RAM, connectors, appliances and electronic devices. "
    "If no electronic waste is visible, output exactly: NO E-WASTE DETECTED: No electronic item is visible in this frame. Do not give any prices. "
    "For each electronic item, use a short, clean key-value report with one short line per field. "
    "Recognise electronic waste and parts including insulated wires/cables, copper wire, PCBs/circuit boards, IC chips, processors, RAM, "
    "capacitors, resistors, connectors, plugs, chargers, adapters, batteries, motors, fans, screens, phones, laptops and appliances. "
    "Do not force these into generic 'unidentified object' if a common component name is visually supported. "
    "Detector predictions (clues, not truth): "+json.dumps(predictions[:10])[:900]+". "
    "Analyse each visible object separately. The YOLO predictions are clues, not truth; inspect the pixels independently and correct likely mislabels when visual evidence supports it. "
    "Recognise electronic waste and parts including insulated wires/cables, copper wire, PCBs/circuit boards, IC chips, processors, RAM, capacitors, resistors, connectors, plugs, chargers, adapters, batteries, motors, fans, screens, phones, laptops and appliances. "
    "Do not call a common visible component unidentified just because it is small. If YOLO found nothing, inspect the image independently; only report it if electronic waste is visually supported. "
    "For EACH electronic item, output a separate numbered report with: MOST LIKELY OBJECT / CATEGORY; DESCRIPTION (max 12 words); VISIBLE DAMAGE (max 12 words); DAMAGE LOCATION (max 8 words); VISUAL CONDITION (max 8 words); "
    "BEFORE DAMAGE VALUE: give one indicative INR range for the item in intact condition; AFTER DAMAGE VALUE: give one indicative INR range for its current visible condition and likely recovery/resale; "
    "RECOVERY DECISION (likely REUSABLE, RECYCLABLE, or NOT RECOVERABLE only with clearly visible total destruction; otherwise recyclable pending inspection); RECOMMENDED ACTION (max 14 words); "
    "Do not provide a third competing price. Use only BEFORE DAMAGE VALUE and AFTER DAMAGE VALUE; after-damage value should reflect likely recoverable/resale value. "
    "CONFIDENCE and WHAT TO CHECK NEXT (max 8 words). "
    "Never omit the two rupee estimates because exact model, weight, brand or material grade is unknown. Use a wider low-confidence category-average range instead. For tiny components use small-part category estimates. Never provide prices for non-electronic objects or people. "
    "Estimate every detected instance independently. For two phones or two laptops, do not copy one item's before/after values onto the other: assess each object's visible damage, completeness, apparent size and condition separately, and let the after-damage recovery range respond to that item's own evidence. Similar values are acceptable only when the visible evidence is genuinely similar; never invent brand, model or age. "
    "Do not invent exact weight, purity, working status, hidden damage, exact brand/model or live buyer quotes. All values are probability-based indicative estimates, not live verified prices. State assumptions and that physical testing, actual weight, grade and current local Chennai/Tamil Nadu recycler rates may change them. If several objects are visible, do not combine their values into one total unless you also show each object's separate estimate.\n")
    if damage_evidence:
        prompt+="\nComponent YOLO evidence (experimental): "+json.dumps(damage_evidence)[:2800]+". Report battery_type separately as BATTERY TYPE, not as damage. Include only actual defect labels and their region in VISIBLE DAMAGE / DAMAGE LOCATION. A no-detection result does not prove undamaged.\n"
    contents=[{"role":"user","parts":[{"text":prompt},{"inline_data":{"mime_type":"image/jpeg","data":encoded}}]}]
    try:
        if (os.getenv("GROQ_API_KEY") or "").strip():
            try:
                answer,model=groq_generate(contents,"You are E BOT's fast e-waste visual inspection specialist. Return concise labelled key-value fields.",650)
                clean=sanitize_ewaste_review(answer)
                clean=insert_material_fields(clean,enrich_predictions(predictions))
                blocks=re.split(r"(?=^\s*\d+\.\s*(?:MOST LIKELY OBJECT|OBJECT|CATEGORY))",clean,flags=re.I|re.M)
                for idx,block in enumerate(blocks):
                    if idx>=len(predictions) or not block.strip(): continue
                    match=re.search(r"(?im)^\s*AFTER DAMAGE VALUE\s*[:—-]\s*(.+)$",block)
                    if match:
                        ev=damage_evidence[idx] if isinstance(damage_evidence,list) and idx<len(damage_evidence) else {}
                        adjusted=adjust_rupee_range(match.group(1),condition_factor(ev))
                        clean=clean.replace(match.group(0),"AFTER DAMAGE VALUE: "+adjusted,1)
                return translate_report_values(clean,language)
            except Exception as groq_exc:
                app.logger.warning("Fast backup visual AI unavailable: %s",type(groq_exc).__name__)
        answer,model=gemini_generate(contents,"You are E BOT's careful e-waste visual inspection specialist. Return concise labelled key-value fields.",650)
        clean=sanitize_ewaste_review(answer)
        clean=insert_material_fields(clean,enrich_predictions(predictions))
        blocks=re.split(r"(?=^\s*\d+\.\s*(?:MOST LIKELY OBJECT|OBJECT|CATEGORY))",clean,flags=re.I|re.M)
        for idx,block in enumerate(blocks):
            if idx>=len(predictions) or not block.strip(): continue
            match=re.search(r"(?im)^\s*AFTER DAMAGE VALUE\s*[:—-]\s*(.+)$",block)
            if match:
                ev=damage_evidence[idx] if isinstance(damage_evidence,list) and idx<len(damage_evidence) else {}
                adjusted=adjust_rupee_range(match.group(1),condition_factor(ev))
                clean=clean.replace(match.group(0),"AFTER DAMAGE VALUE: "+adjusted,1)
        return translate_report_values(clean,language)
    except Exception as exc:
        app.logger.warning("Visual AI providers unavailable; using YOLO category fallback: %s",type(exc).__name__)
        return translate_report_values(fallback_component_report(predictions,damage_evidence),language)


@app.post("/api/translate-report")
@login_required
def translate_report_api():
    data=request.get_json(silent=True) or {}
    report=str(data.get("report",""))[:12000]
    language=str(data.get("language","English"))
    if not report.strip():
        return jsonify(error="No inspection report is available to translate."),400
    translated=translate_report_values(report,language)
    object_names=data.get("object_names",[])
    translated_names=[]
    if isinstance(object_names,list) and object_names and language not in ("English","Auto"):
        codes={"தமிழ்":"ta","हिन्दी":"hi","తెలుగు":"te","ಕನ್ನಡ":"kn","മലയാളം":"ml","বাংলা":"bn","मराठी":"mr","Español":"es","Français":"fr","العربية":"ar","中文":"zh-CN","日本語":"ja"}
        try:
            import requests
            joined="\n".join(str(x)[:100] for x in object_names[:12])
            translated_names=[public_translate_text(str(name)[:100],codes.get(language,"en"),"auto") for name in object_names[:12]]
            if any(not name for name in translated_names): translated_names=[]
        except Exception as exc:
            app.logger.warning("General-object label translation unavailable: %s",type(exc).__name__)
    elif isinstance(object_names,list):
        translated_names=[str(x) for x in object_names[:12]]
    if language not in ("English","Auto") and translated==report and report.strip():
        return jsonify(error="Translation is temporarily unavailable. The original report has been kept.",translated=False,report=report),503
    return jsonify(report=translated,object_names=translated_names,translated=(translated!=report or language=="English"),language=language)


def update_latest_live_scan(predictions):
    """Attach confirmed per-item live damage results to the matching recent history row."""
    user_id=session.get("uid")
    if not user_id or not predictions: return
    row=db().execute("SELECT id,predictions FROM scans WHERE user_id=? AND provider='live-yolo' ORDER BY id DESC LIMIT 1",(user_id,)).fetchone()
    if not row: return
    try:
        saved=json.loads(row["predictions"] or "[]")
    except (ValueError,TypeError):
        return
    def signature(items):
        return sorted((str(x.get("name","")).lower(),str(x.get("track_id") or "")) for x in items if isinstance(x,dict))
    if signature(saved)!=signature(predictions): return
    db().execute("UPDATE scans SET predictions=? WHERE id=? AND user_id=?",(json.dumps(predictions),row["id"],user_id))
    db().commit()

@app.post("/api/live-review")
@login_required
def live_review():
    if "image" not in request.files: return jsonify(error="No live frame received."),400
    try:
        predictions=json.loads(request.form.get("predictions","[]"))
        if not isinstance(predictions,list): predictions=[]
    except Exception:
        predictions=[]
    ewaste_predictions=enrich_predictions([p for p in predictions[:20] if canonical_ewaste_label(p.get("name") or p.get("raw_label"))])
    language=request.form.get("language","English")
    user_key=str(session.get("uid","anonymous"))
    state=_VISUAL_REVIEW_STATE.get(user_key,{})
    signature="|".join(sorted(str(p.get("name",""))+":"+str(p.get("track_id","")) for p in ewaste_predictions))+"|"+str(language)
    now=time.monotonic()
    elapsed=now-float(state.get("at",0))
    changed=signature!=state.get("signature")
    if state and ((not changed and elapsed<30) or (changed and elapsed<20)):
        if not changed and state.get("response"):
            cached=dict(state["response"])
            old_predictions=state["response"].get("predictions",[])
            old_evidence=state["response"].get("damage_evidence",[])
            evidence_by_track={str(p.get("track_id")):e for p,e in zip(old_predictions,old_evidence)}
            cached["predictions"]=ewaste_predictions
            cached["damage_evidence"]=[evidence_by_track.get(str(p.get("track_id")),{"model_status":"cached evidence; refresh due shortly","summary":"No visible crack, burn, swelling or corrosion was confirmed in the latest stored image; this is not proof of an undamaged item.","location":"No damaged region was localised in the latest stored image; inspect edges and connectors closely."}) for p in ewaste_predictions]
            attach_damage_metadata(cached["predictions"],cached["damage_evidence"])
            update_latest_live_scan(cached["predictions"])
            cached["throttled"]=True
            return jsonify(cached)
        quick=translate_report_values(fallback_component_report(ewaste_predictions,[]),language) if ewaste_predictions else translate_report_values("NO E-WASTE DETECTED: No electronic item is visible in this frame.",language)
        return jsonify(review=quick,damage_evidence=[],predictions=ewaste_predictions,throttled=True,
            review_type="Fast e-waste YOLO estimate; detailed vision/damage refresh is rate-limited")
    with tempfile.NamedTemporaryFile(suffix=".jpg",delete=False) as f:
        request.files["image"].save(f.name); path=f.name
    try:
        damage_evidence=roboflow_damage_review(path,ewaste_predictions)
        attach_damage_metadata(ewaste_predictions,damage_evidence)
        update_latest_live_scan(ewaste_predictions)
        ai_elapsed=now-float(state.get("ai_at",0))
        ai_changed=signature!=state.get("ai_signature")
        run_visual_ai=(not state.get("ai_review")) or ai_elapsed>=120 or (ai_changed and ai_elapsed>=60)
        if run_visual_ai:
            review=component_review(path,ewaste_predictions,damage_evidence,language)
            if not review:
                review=translate_report_values(fallback_component_report(ewaste_predictions,damage_evidence),language) if ewaste_predictions else translate_report_values("NO E-WASTE DETECTED: No electronic item is visible in this frame.",language)
            ai_review=review
            ai_at=now
            ai_signature=signature
        else:
            ai_review=state.get("ai_review") or ""
            ai_at=float(state.get("ai_at",0))
            ai_signature=state.get("ai_signature",signature)
            if ai_changed:
                review=translate_report_values(fallback_component_report(ewaste_predictions,damage_evidence),language) if ewaste_predictions else translate_report_values("NO E-WASTE DETECTED: No electronic item is visible in this frame.",language)
            else:
                review=ai_review or (translate_report_values(fallback_component_report(ewaste_predictions,damage_evidence),language) if ewaste_predictions else translate_report_values("NO E-WASTE DETECTED: No electronic item is visible in this frame.",language))
        result={"review":review,"damage_evidence":damage_evidence,"predictions":ewaste_predictions,
            "review_type":"E-waste YOLO + per-component damage checks; hosted visual AI refreshes less often to protect provider quotas; indicative INR estimates"}
        _VISUAL_REVIEW_STATE[user_key]={"at":now,"signature":signature,"response":result,
            "ai_at":ai_at,"ai_signature":ai_signature,"ai_review":ai_review}
        return jsonify(result)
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
                    cls=int(box.cls[0]); label=model.names.get(cls,str(cls)); canonical=canonical_ewaste_label(label)
                    if canonical:
                        predictions.append({"name":canonical,"raw_label":label,"confidence":round(float(box.conf[0]),3),"box":[round(float(x),3) for x in box.xyxy[0].tolist()],"category":"e-waste component candidate"})
            notice="E-waste-only model output. Non-electronic classes are excluded."
            predictions=enrich_predictions(predictions)
            damage_evidence=roboflow_damage_review(path,predictions)
            attach_damage_metadata(predictions,damage_evidence)
            save_scan("local-yolo",predictions,quality,notice)
            components=component_review(path,predictions,damage_evidence,request.form.get("language","English"))
            if not components: components=translate_report_values(fallback_component_report(predictions,damage_evidence),request.form.get("language","English"))
            return jsonify(provider="local-yolo",predictions=predictions,quality_warnings=quality,notice=notice,component_insights=components,damage_evidence=damage_evidence,recovery_value=None)
        key=os.getenv("ROBOFLOW_API_KEY")
        if not key: return jsonify(error="No detection model is connected. Add MODEL_PATH with trained YOLO weights or ROBOFLOW_API_KEY."),503
        raw,ensemble_used=roboflow_ensemble(path)
        preds=raw.get("predictions",[])
        notice="E-waste-only specialist model predictions; people and general objects are excluded."
        preds=enrich_predictions(preds)
        damage_evidence=roboflow_damage_review(path,preds)
        attach_damage_metadata(preds,damage_evidence)
        save_scan("roboflow",preds,quality,notice)
        components=component_review(path,preds,damage_evidence,request.form.get("language","English"))
        if not components: components=translate_report_values(fallback_component_report(preds,damage_evidence),request.form.get("language","English"))
        return jsonify(provider="roboflow",predictions=preds,quality_warnings=quality,notice=notice,component_insights=components,damage_evidence=damage_evidence,recovery_value=None)
    except Exception:
        return jsonify(error="Image analysis failed. Try a clearer, well-lit image."),500
    finally:
        try: os.unlink(path)
        except OSError: pass


@app.get("/api/history")
@login_required
def history_api():
    rows=db().execute("SELECT id,provider,predictions,quality_warnings,notice,created_at FROM scans WHERE user_id=? ORDER BY id DESC LIMIT 200",(session["uid"],)).fetchall()
    today=datetime.now(ZoneInfo("Asia/Kolkata")).date()
    items=[]
    for row in rows:
        local_time=local_scan_time(row["created_at"])
        if local_time.date()!=today: continue
        predictions=json.loads(row["predictions"] or "[]")
        for prediction in predictions:
            if isinstance(prediction,dict):
                prediction.setdefault("recommended_action","Keep dry and route to an authorised e-waste recycler.")
        items.append({"id":row["id"],"provider":row["provider"],"predictions":predictions,
            "quality_warnings":json.loads(row["quality_warnings"] or "[]"),"notice":row["notice"],
            "created_at":local_time.strftime("%d %b %Y, %I:%M:%S %p"),"time":local_time.strftime("%I:%M %p")})
    return jsonify(items=items,day=today.isoformat(),timezone="Asia/Kolkata")

@app.get("/api/analytics")
@login_required
def analytics_api():
    rows=db().execute("SELECT predictions,created_at FROM scans WHERE user_id=? ORDER BY id DESC LIMIT 2000",(session["uid"],)).fetchall()
    today=datetime.now(ZoneInfo("Asia/Kolkata")).date()
    today_rows=[row for row in rows if local_scan_time(row["created_at"]).date()==today]
    items=[]
    for row in today_rows:
        at=local_scan_time(row["created_at"])
        for item in json.loads(row["predictions"] or "[]"):
            if isinstance(item,dict):
                profile=material_profile(item.get("name",""))
                item.setdefault("product_group",profile["product_group"])
                item.setdefault("material_type",profile["material_type"])
                item.setdefault("estimated_weight_kg_range",profile["estimated_weight_kg_range"])
                item.setdefault("estimated_recovery_value_inr_range",profile["estimated_recovery_value_inr_range"])
                item.setdefault("recovery_decision","RECYCLABLE · pending physical and safety checks")
                items.append((item,at))
    product_counts={}
    material_counts={}
    recyclable=0
    not_recoverable=0
    weight_low=weight_high=value_low=value_high=0.0
    for item,_ in items:
        group=str(item.get("product_group","Other e-waste"))
        product_counts[group]=product_counts.get(group,0)+1
        mat=str(item.get("material_type","Mixed electronic materials"))
        material_counts[mat]=material_counts.get(mat,0)+1
        decision=str(item.get("recovery_decision","RECYCLABLE")).upper()
        if "NOT RECOVERABLE" in decision: not_recoverable+=1
        else: recyclable+=1
        wr=item.get("estimated_weight_kg_range",[0.1,0.5])
        vr=item.get("estimated_recovery_value_inr_range",[5,100])
        try: weight_low+=float(wr[0]); weight_high+=float(wr[1])
        except Exception: pass
        try: value_low+=float(vr[0]); value_high+=float(vr[1])
        except Exception: pass
    ranked=sorted(product_counts.items(),key=lambda x:(-x[1],x[0]))[:4]
    defaults=["Batteries","Wires & cables","PCBs & circuit boards","Devices & appliances"]
    bars=[{"name":name,"count":count} for name,count in ranked]
    used={x["name"] for x in bars}
    for name in defaults:
        if len(bars)>=4: break
        if name not in used: bars.append({"name":name,"count":0}); used.add(name)
    other_count=max(0,len(items)-sum(x["count"] for x in bars))
    bars.append({"name":"Others","count":other_count})
    return jsonify(day=today.isoformat(),timezone="Asia/Kolkata",scans=len(today_rows),detections=len(items),
        total_scans=len(today_rows),total_products=len(items),weight_kg_range=[round(weight_low,2),round(weight_high,2)],
        rupees_saved_range=[round(value_low),round(value_high)],recyclable=recyclable,not_recoverable=not_recoverable,
        product_bars=bars,materials=[{"name":name,"count":count} for name,count in sorted(material_counts.items(),key=lambda x:-x[1])[:8]],
        classes=[{"name":name,"count":count} for name,count in sorted(product_counts.items(),key=lambda x:-x[1])],
        last_scan=local_scan_time(today_rows[0]["created_at"]).strftime("%I:%M %p") if today_rows else None)

if __name__=="__main__": app.run(host="0.0.0.0",port=int(os.getenv("PORT",5000)))
