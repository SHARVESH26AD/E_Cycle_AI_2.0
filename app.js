const $ = (id) => document.getElementById(id);
const video = $("cameraVideo");
let cameraStream = null;
let latestResult = null;
let speechUtterance = null;
let mouthTimer = null;

function toast(message) {
  const node = $("toast");
  node.textContent = message;
  node.classList.add("show");
  setTimeout(() => node.classList.remove("show"), 2600);
}
function setAssistant(text, title = "E-Cycle AI") {
  $("assistantTitle").textContent = title;
  $("assistantLine").textContent = text;
}
function setScanning(active, label = "ANALYSING") {
  $("cameraFrame").classList.toggle("scanning", active);
  $("scanState").innerHTML = `<i></i> ${active ? label : "READY"}`;
  $("progressBar").style.width = active ? "65%" : "0%";
  $("progressText").textContent = active ? "Inspecting visible details…" : "Waiting for an item";
}
function mouthShape() {
  const mouth = $("robotMouth");
  const shapes = ["speak-1", "speak-2", "speak-3", "speak-4"];
  mouth.classList.remove(...shapes);
  mouth.classList.add(shapes[Math.floor(Math.random() * shapes.length)]);
}
function resetMouth() {
  clearInterval(mouthTimer);
  $("robotMouth").classList.remove("speak-1", "speak-2", "speak-3", "speak-4");
}
function speak(text) {
  if (!("speechSynthesis" in window)) {
    toast("Speech is not supported in this browser.");
    return;
  }
  speechSynthesis.cancel();
  resetMouth();
  speechUtterance = new SpeechSynthesisUtterance(text);
  speechUtterance.rate = 0.96;
  speechUtterance.pitch = 1.08;
  speechUtterance.onstart = () => {
    $("robot").classList.add("is-speaking");
    mouthShape();
    // The mouth changes shape at varied intervals, rather than looping one fixed movement.
    const animateMouth = () => {
      if (speechSynthesis.speaking) {
        mouthShape();
        mouthTimer = setTimeout(animateMouth, 95 + Math.random() * 125);
      }
    };
    animateMouth();
  };
  speechUtterance.onend = () => {
    $("robot").classList.remove("is-speaking");
    resetMouth();
  };
  speechUtterance.onerror = () => {
    $("robot").classList.remove("is-speaking");
    resetMouth();
  };
  speechSynthesis.speak(speechUtterance);
}
$("speakBtn").addEventListener("click", () => speak($("assistantLine").textContent));
$("stopSpeakBtn").addEventListener("click", () => {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  resetMouth();
  $("robot").classList.remove("is-speaking");
});

function addMessage(text, who = "assistant") {
  const wrap = document.createElement("div");
  wrap.className = `message ${who === "user" ? "user-message" : "assistant-message"}`;
  if (who !== "user") {
    const icon = document.createElement("span");
    icon.className = "mini-bot";
    icon.textContent = "✦";
    wrap.appendChild(icon);
  }
  const body = document.createElement("div");
  const p = document.createElement("p");
  p.textContent = text;
  const time = document.createElement("small");
  time.textContent = "Just now";
  body.append(p, time);
  wrap.appendChild(body);
  $("chatMessages").appendChild(wrap);
  $("chatMessages").scrollTop = $("chatMessages").scrollHeight;
}
async function chat(message) {
  addMessage(message, "user");
  try {
    const response = await fetch("/api/chat", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({message})
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Chat unavailable.");
    addMessage(data.reply);
    setAssistant(data.reply, "Here to help 🌿");
    speak(data.reply);
  } catch (error) {
    addMessage(error.message);
  }
}
$("chatForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("chatInput");
  const message = input.value.trim();
  if (!message) return;
  input.value = "";
  chat(message);
});
$("clearChat").addEventListener("click", () => {
  $("chatMessages").innerHTML = "";
  addMessage("Chat cleared. I'm ready for your next question.");
});

async function analyseFile(file, endpoint = "/api/analyze") {
  if (!file) return;
  const form = new FormData();
  form.append("file", file);
  setScanning(true, "ANALYSING");
  $("modelWarning").hidden = true;
  $("progressText").textContent = "Uploading and checking…";
  setAssistant("I'm looking closely at the visible features. I'll tell you what I can support, and what still needs expert checking.", "On the case ✨");
  try {
    const response = await fetch(endpoint, {method: "POST", body: form});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Analysis failed.");
    latestResult = data;
    renderResult(data);
    loadHistory();
    setAssistant(data.status === "detected" ?
      `I found a possible ${data.object}. Let's look at its visible condition and the safest next step.` :
      "I've received the image, but I don't have enough model evidence to identify it yet. I won't make up a result.", "Scan complete 🌱");
    addMessage(data.status === "detected" ?
      `Scan result: ${data.object}. Visible condition: ${(data.condition || []).join(", ")}. ${data.recommendation}` :
      `${data.title}. ${data.summary || ""} ${data.safety_note || ""}`);
    if (data.status === "model_missing") $("modelWarning").hidden = false;
  } catch (error) {
    toast(error.message);
    setAssistant("That scan didn't go through. Try again with a supported file and a steady, well-lit view.");
  } finally {
    setScanning(false);
    $("progressBar").style.width = "100%";
    setTimeout(() => {$("progressBar").style.width = "0%";}, 900);
  }
}
function renderResult(data) {
  $("resultEmpty").hidden = true;
  $("resultContent").hidden = false;
  $("resultObject").textContent = data.object || "Unknown";
  $("resultStatus").textContent = data.status === "detected" ? "MATCH FOUND" : (data.status || "NOT CONFIRMED").replaceAll("_", " ").toUpperCase();
  $("resultConfidence").textContent = data.confidence == null ? "—" : `${data.confidence}%`;
  $("confidenceBar").style.width = data.confidence == null ? "0%" : `${data.confidence}%`;
  $("resultCondition").textContent = (data.condition || ["Not assessed"]).join(", ");
  $("resultMaterials").textContent = (data.materials || ["Not inferred"]).join(", ");
  $("resultRecommendation").textContent = data.recommendation || "No recommendation available.";
  $("resultSafety").textContent = data.safety_note || "Use safe handling practices.";
}

$("startCamera").addEventListener("click", async () => {
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({video: {facingMode: "environment"}, audio: false});
    video.srcObject = cameraStream;
    video.hidden = false;
    $("previewImage").hidden = true;
    $("cameraPlaceholder").hidden = true;
    $("captureCamera").disabled = false;
    $("cameraMeta").textContent = "CAMERA CONNECTED";
    toast("Camera is ready.");
  } catch (error) {
    toast("Camera unavailable. Allow camera access or use image upload.");
  }
});
$("captureCamera").addEventListener("click", () => {
  if (!cameraStream || !video.videoWidth) return;
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0);
  canvas.toBlob((blob) => {
    if (blob) analyseFile(new File([blob], "camera-capture.jpg", {type: "image/jpeg"}));
  }, "image/jpeg", .9);
});
$("imageInput").addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const url = URL.createObjectURL(file);
  $("previewImage").src = url;
  $("previewImage").hidden = false;
  video.hidden = true;
  $("cameraPlaceholder").hidden = true;
  $("cameraMeta").textContent = "IMAGE UPLOAD";
  analyseFile(file);
  event.target.value = "";
});
$("videoInput").addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (file) analyseFile(file, "/api/analyze-video");
  event.target.value = "";
});

async function loadHistory() {
  try {
    const response = await fetch("/api/history");
    if (!response.ok) return;
    const items = await response.json();
    $("historyCount").textContent = `${items.length} saved inspection${items.length === 1 ? "" : "s"}`;
    $("historyList").innerHTML = "";
    if (!items.length) {
      $("historyList").textContent = "No scans saved yet.";
      return;
    }
    items.forEach(item => {
      const row = document.createElement("div");
      row.className = "history-item";
      const left = document.createElement("div");
      const title = document.createElement("b");
      title.textContent = item.title;
      const small = document.createElement("small");
      small.textContent = `${item.filename} · ${new Date(item.created_at).toLocaleString()}`;
      left.append(title, small);
      const right = document.createElement("span");
      right.textContent = item.status.replaceAll("_", " ");
      right.style.color = item.status === "detected" ? "#45f0a1" : "#9ab4c2";
      row.append(left, right);
      $("historyList").appendChild(row);
    });
  } catch (_) {}
}
function showHistory() {
  $("historyModal").hidden = false;
  loadHistory();
}
$("historyBtn").addEventListener("click", showHistory);
$("viewHistory").addEventListener("click", showHistory);
$("closeHistory").addEventListener("click", () => $("historyModal").hidden = true);
$("historyModal").addEventListener("click", (event) => {
  if (event.target === $("historyModal")) $("historyModal").hidden = true;
});

// Optional browser speech-to-text. Availability depends on browser and language pack.
$("voiceInputBtn").addEventListener("click", () => {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    toast("Voice input isn't supported here. You can still type or use voice output.");
    return;
  }
  const recognition = new SpeechRecognition();
  recognition.lang = document.documentElement.lang || "en-IN";
  recognition.interimResults = false;
  recognition.onstart = () => toast("Listening…");
  recognition.onresult = (event) => {
    $("chatInput").value = event.results[0][0].transcript;
    $("chatInput").focus();
  };
  recognition.onerror = () => toast("I couldn't hear that. Please try again.");
  recognition.start();
});

loadHistory();
