const $=id=>document.getElementById(id);let stream=null,recorder=null,chunks=[],lastDetection=null,lastCameraImage=null,selectedImage=null,speakReplies=true,recognition=null;const history=(()=>{try{return JSON.parse(localStorage.getItem('ecycle-chat-history')||'[]')}catch(e){return []}})();
function go(view){
 document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id==='view-'+view));
 document.querySelectorAll('.nav').forEach(x=>x.classList.toggle('active',x.dataset.view===view));
 closeMobileMenu();window.scrollTo({top:0,behavior:'smooth'});
 if(view==='history')loadScanHistory();if(view==='analytics')loadAnalytics();if(view==='locator')openLocator();
}
function openMobileMenu(){
 const menu=$('mobileMenu'),sidebar=document.querySelector('.sidebar'),backdrop=$('menuBackdrop');
 if(!sidebar||!menu||window.innerWidth>760)return;
 sidebar.classList.add('open');backdrop.hidden=false;menu.setAttribute('aria-expanded','true');document.body.classList.add('menu-open');
}
function closeMobileMenu(){
 const sidebar=document.querySelector('.sidebar'),backdrop=$('menuBackdrop'),menu=$('mobileMenu');
 if(sidebar)sidebar.classList.remove('open');if(backdrop)backdrop.hidden=true;
 if(menu)menu.setAttribute('aria-expanded','false');document.body.classList.remove('menu-open');
}
$('mobileMenu')?.addEventListener('click',()=>document.querySelector('.sidebar')?.classList.contains('open')?closeMobileMenu():openMobileMenu());
$('menuBackdrop')?.addEventListener('click',closeMobileMenu);
document.querySelectorAll('.nav').forEach(b=>b.addEventListener('click',()=>go(b.dataset.view)));
document.querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.go)));

function makeHistoryPie(items){
 const counts={};(items||[]).forEach(scan=>(scan.predictions||[]).forEach(p=>{const name=p.product_group||p.name||'Other';counts[name]=(counts[name]||0)+1}));
 const entries=Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,6),total=entries.reduce((sum,x)=>sum+x[1],0);
 const wrap=document.createElement('section');wrap.className='history-pie-panel panel';
 const title=document.createElement('h3');title.textContent='Today’s scan mix';wrap.append(title);
 if(!total){const p=document.createElement('p');p.className='muted';p.textContent='The product distribution chart will appear after your first scan today.';wrap.append(p);return wrap}
 let cursor=0;const palette=['#52d9d1','#5d9cff','#9b8cff','#f0b85c','#63c78a','#e783a5'];
 const stops=entries.map(([name,n],i)=>{const start=cursor;cursor+=n/total*100;return palette[i]+' '+start+'% '+cursor+'%'});
 const chart=document.createElement('div');chart.className='history-pie';chart.style.background='conic-gradient('+stops.join(',')+')';
 const centre=document.createElement('div');centre.className='pie-centre';const strong=document.createElement('b');strong.textContent=String(total);const small=document.createElement('small');small.textContent='ITEMS';centre.append(strong,small);chart.append(centre);wrap.append(chart);
 const legend=document.createElement('div');legend.className='pie-legend';
 entries.forEach(([name,n],i)=>{const row=document.createElement('div');row.className='pie-legend-row';const dot=document.createElement('i');dot.style.background=palette[i];const label=document.createElement('span');label.textContent=name;const count=document.createElement('b');count.textContent=String(n)+' · '+Math.round(n/total*100)+'%';row.append(dot,label,count);legend.append(row)});wrap.append(legend);return wrap;
}
async function loadScanHistory(){
 const host=$('historyList');host.innerHTML='';
 try{
  const r=await fetch('/api/history');const d=await r.json();if(!r.ok)throw new Error(d.error||'History is unavailable');
  host.append(makeHistoryPie(d.items||[]));
  if(!d.items||!d.items.length){const p=document.createElement('p');p.className='muted';p.textContent='No saved scans today. Run an inspection to populate your daily history.';host.append(p);return}
  d.items.forEach(scan=>(scan.predictions||[]).forEach(item=>{
   const card=document.createElement('article');card.className='history-card';
   const head=document.createElement('div');head.className='history-card-head';
   const title=document.createElement('b');title.textContent=item.name||item.product_group||'E-waste item';
   const date=document.createElement('small');date.textContent=scan.time||scan.created_at||'';head.append(title,date);
   const details=document.createElement('div');details.className='history-item-details';
   const wr=item.estimated_weight_kg_range||[0.1,0.5];
   const facts=[['CATEGORY',item.product_group||'Other e-waste'],['MATERIAL INTELLIGENCE',item.material_type||'Mixed electronic materials; not lab verified'],['YOLO CONFIDENCE',Math.round(Number(item.confidence||0)*100)+'%'],['ESTIMATED WEIGHT',wr[0]+'–'+wr[1]+' kg'],['RECOVERY',item.recovery_decision||'Recyclable · pending checks']];
   facts.forEach(([k,v])=>{const box=document.createElement('div');box.className='history-fact';const label=document.createElement('small');label.textContent=k;const val=document.createElement('b');val.textContent=v;box.append(label,val);details.append(box)});
   const action=document.createElement('p');action.className='history-action';action.textContent='RECOMMENDED ACTION · '+(item.recommended_action||'Keep dry and route to an authorised e-waste recycler.');
   card.append(head,details,action);host.append(card);
  }));
 }catch(e){const p=document.createElement('p');p.className='muted';p.textContent=e.message;host.append(p)}
}
async function loadAnalytics(){
 const host=$('analyticsContent');host.innerHTML='';
 try{
  const r=await fetch('/api/analytics');const d=await r.json();if(!r.ok)throw new Error(d.error||'Analytics unavailable');
  const wr=d.weight_kg_range||[0,0],vr=d.rupees_saved_range||[0,0];
  const cards=[['TOTAL SCANS',d.total_scans??d.scans??0,'saved inspections'],
   ['TOTAL PRODUCTS IDENTIFIED',d.total_products??d.detections??0,'e-waste items'],
   ['ESTIMATED E-WASTE WEIGHT',wr[0]+'–'+wr[1]+' kg','category-average estimate'],
   ['ESTIMATED RUPEES SAVED','₹'+Number(vr[0]).toLocaleString('en-IN')+'–₹'+Number(vr[1]).toLocaleString('en-IN'),'potential recovery value · not cash received']];
  cards.forEach(([name,value,note])=>{const card=document.createElement('article');card.className='panel metric-card';const small=document.createElement('small');small.textContent=name;const strong=document.createElement('b');strong.textContent=value;const p=document.createElement('p');p.textContent=note;card.append(small,strong,p);host.append(card)});
  const summary=document.createElement('section');summary.className='panel analytics-summary';
  const h=document.createElement('h3');h.textContent='Recovery snapshot · today';summary.append(h);
  const chips=document.createElement('div');chips.className='recovery-chips';
  [['RECYCLABLE',d.recyclable||0,'#5fcba3'],['NOT RECOVERABLE',d.not_recoverable||0,'#e79b75']].forEach(([name,n,color])=>{const item=document.createElement('div');item.className='recovery-chip';item.style.setProperty('--chip',color);const b=document.createElement('b');b.textContent=n;const small=document.createElement('small');small.textContent=name;item.append(b,small);chips.append(item)});summary.append(chips);
  const note=document.createElement('p');note.className='analytics-note';note.textContent='Material, mass and recovery figures are category-based estimates from YOLO labels—not measured weight, laboratory composition tests or confirmed cash savings. “Not recoverable” is reserved for visually explicit destruction; other items remain recyclable pending checks.';summary.append(note);host.append(summary);
  const chart=document.createElement('section');chart.className='panel product-chart';
  const title=document.createElement('h3');title.textContent='Products identified by category';const sub=document.createElement('p');sub.textContent='X-axis · product type     Y-axis · number of devices / components';chart.append(title,sub);
  const bars=Array.isArray(d.product_bars)?d.product_bars:[];const max=Math.max(1,...bars.map(x=>Number(x.count)||0));
  const stage=document.createElement('div');stage.className='bar-chart-stage';
  const y=document.createElement('div');y.className='bar-y-axis';[max,Math.ceil(max*.75),Math.ceil(max*.5),Math.ceil(max*.25),0].forEach(n=>{const t=document.createElement('span');t.textContent=n;y.append(t)});
  const plot=document.createElement('div');plot.className='bar-plot';
  bars.forEach((item,index)=>{const col=document.createElement('div');col.className='bar-column';const num=document.createElement('b');num.textContent=item.count;const bar=document.createElement('i');bar.style.height=Math.max(item.count?4:1,Number(item.count||0)/max*100)+'%';bar.style.setProperty('--bar-index',index);const label=document.createElement('small');label.textContent=item.name;col.append(num,bar,label);plot.append(col)});
  stage.append(y,plot);chart.append(stage);host.append(chart);
  const material=document.createElement('section');material.className='panel material-summary';const mh=document.createElement('h3');mh.textContent='E-Cycle material intelligence';const mp=document.createElement('p');mp.textContent='Likely material families inferred from the detected product category. A normal camera cannot verify alloy, purity or chemistry.';material.append(mh,mp);
  if(!(d.materials||[]).length){const empty=document.createElement('p');empty.className='muted';empty.textContent='No material categories detected today.';material.append(empty)}
  else{const grid=document.createElement('div');grid.className='material-tags';d.materials.forEach(x=>{const tag=document.createElement('div');tag.className='material-tag';const name=document.createElement('b');name.textContent=x.name;const count=document.createElement('small');count.textContent=x.count+' item'+(x.count===1?'':'s');tag.append(name,count);grid.append(tag)});material.append(grid)}
  host.append(material);
 }catch(e){const p=document.createElement('p');p.className='muted';p.textContent=e.message;host.append(p)}
}
function scaledCanvas(source,maxSide=1200){const scale=Math.min(1,maxSide/Math.max(source.videoWidth||source.width,source.videoHeight||source.height));const c=document.createElement('canvas');c.width=Math.max(1,Math.round((source.videoWidth||source.width)*scale));c.height=Math.max(1,Math.round((source.videoHeight||source.height)*scale));c.getContext('2d').drawImage(source,0,0,c.width,c.height);return c}
function addMessage(role,text,imageUrl=null){const welcome=document.querySelector('.welcome');if(welcome)welcome.remove();const el=document.createElement('div');el.className='message '+role;const body=document.createElement('div');body.textContent=role==='assistant'?cleanSpeechText(text):text;el.append(body);if(imageUrl){const image=document.createElement('img');image.src=imageUrl;image.alt='Image attached to this message';image.className='message-image';el.append(image)}$('messages').appendChild(el);$('messages').scrollTop=$('messages').scrollHeight;return el}
history.slice(-30).forEach(item=>{if(item&&['user','assistant'].includes(item.role)&&typeof item.content==='string')addMessage(item.role,item.content)});
function setRobot(text,speaking=false){$('robotSpeech').textContent=text;$('robotCompanion').classList.toggle('speaking',speaking)}
let currentAudio=null;
function cleanSpeechText(value){return String(value||'').replace(/!\[([^\]]*)\]\([^)]+\)/g,'$1').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/https?:\/\/\S+/g,' ').replace(/^\s{0,3}#{1,6}\s*/gm,'').replace(/^\s*[-*+]\s+/gm,'').replace(/^\s*[-*_]{3,}\s*$/gm,' ').replace(/^\s*>\s?/gm,'').replace(/\*\*|_{1,3}|~~/g,'').replace(/[>#|{}\[\]<>\\^~]/g,' ').replace(/&(?:nbsp|amp|lt|gt|quot);/gi,' ').replace(/\s+/g,' ').trim()}
function browserSpeak(text){
 if(!('speechSynthesis'in window)||typeof SpeechSynthesisUtterance==='undefined')return false;
 const u=new SpeechSynthesisUtterance(text);u.lang=speechLocale(selectedSpeechLanguage(text));u.rate=1.0;
 const voices=window.speechSynthesis.getVoices(),wanted=u.lang.toLowerCase(),base=wanted.split('-')[0],v=voices.find(x=>x.lang.toLowerCase()===wanted)||voices.find(x=>x.lang.toLowerCase().startsWith(base));
 if(v)u.voice=v;u.onstart=()=>setRobot(text,true);u.onend=()=>setRobot('E BOT · Voice reply complete');
 window.speechSynthesis.resume();window.speechSynthesis.speak(u);return true;
}
function detectTextLanguage(text){const s=String(text||'');if(/[\u0B80-\u0BFF]/.test(s))return 'தமிழ்';if(/[\u0900-\u097F]/.test(s))return 'हिन्दी';if(/[\u0C00-\u0C7F]/.test(s))return 'తెలుగు';if(/[\u0C80-\u0CFF]/.test(s))return 'ಕನ್ನಡ';if(/[\u0D00-\u0D7F]/.test(s))return 'മലയാളം';if(/[\u0980-\u09FF]/.test(s))return 'বাংলা';if(/[\u0600-\u06FF]/.test(s))return 'العربية';if(/[\u3040-\u30FF\u4E00-\u9FFF]/.test(s))return /[\u3040-\u30FF]/.test(s)?'日本語':'中文';return 'English'}
function selectedSpeechLanguage(text=''){const selected=$('chatLanguage')?.value||'Auto';return selected==='Auto'?detectTextLanguage(text):(selected||'English')}
function speechLocale(language){return ({'English':'en-IN','தமிழ்':'ta-IN','हिन्दी':'hi-IN','తెలుగు':'te-IN','ಕನ್ನಡ':'kn-IN','മലയാളം':'ml-IN','বাংলা':'bn-IN','मराठी':'mr-IN','Español':'es-ES','Français':'fr-FR','العربية':'ar-SA','中文':'zh-CN','日本語':'ja-JP'})[language]||'en-IN'}
async function speak(text){
 if(!speakReplies||!text)return;text=cleanSpeechText(text);if(!text)return;
 window.speechSynthesis?.cancel();if(currentAudio){currentAudio.pause();currentAudio=null}
 try{
  const r=await fetch('/api/speak',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,language:selectedSpeechLanguage(text)})});
  if(r.ok){const blob=await r.blob();if(blob.size){const url=URL.createObjectURL(blob);currentAudio=new Audio(url);currentAudio.onplay=()=>setRobot('Speaking your selected language',true);currentAudio.onended=()=>{setRobot('E BOT · Voice reply complete');URL.revokeObjectURL(url);currentAudio=null};try{await currentAudio.play();return}catch(e){URL.revokeObjectURL(url);currentAudio=null}}}
 }catch(e){console.warn('English cloud voice unavailable',e)}
 if(!browserSpeak(text))setRobot('Voice playback is unavailable on this device. You can still read the reply.');
}
const robotFace=$('robotCompanion');robotFace.addEventListener('pointermove',e=>{const r=robotFace.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;robotFace.querySelectorAll('.robot-eye i').forEach(p=>p.style.transform='translate('+Math.max(-4,Math.min(4,x*9))+'px,'+Math.max(-3,Math.min(3,y*7))+'px)')});robotFace.addEventListener('pointerleave',()=>robotFace.querySelectorAll('.robot-eye i').forEach(p=>p.style.transform='translate(0,0)'));
const robotGestures=['gesture-wave','gesture-nod'];let gestureIndex=0;setInterval(()=>{const robot=$('robotCompanion');robotGestures.forEach(x=>robot.classList.remove(x));const gesture=robotGestures[gestureIndex++%robotGestures.length];robot.classList.add(gesture);setTimeout(()=>robot.classList.remove(gesture),1300)},6500);
$('robotCompanion').addEventListener('click',()=>{go('conversation');$('message').focus();setRobot('I am listening. What would you like to ask?');speak('Hello! I am E BOT, Ewaste Based Object Technology. Ask me anything.')});$('robotCompanion').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('robotCompanion').click()}});
function stopSpeaking(){if(currentAudio){currentAudio.pause();currentAudio=null}if('speechSynthesis'in window)window.speechSynthesis.cancel();$('robotCompanion').classList.remove('speaking');setRobot('Voice playback stopped.')}
$('speakToggle').addEventListener('click',()=>{if(currentAudio||('speechSynthesis'in window&&!window.speechSynthesis.paused&&window.speechSynthesis.speaking)){stopSpeaking();speakReplies=false}else{speakReplies=!speakReplies;if(speakReplies){$('speakToggle').textContent='Ⅱ';$('speakToggle').title='Stop voice playback';$('speakToggle').classList.add('active');setRobot('Automatic voice replies are on.')}else stopSpeaking()}$('speakToggle').classList.toggle('active',speakReplies);$('speakToggle').textContent=speakReplies?'Ⅱ':'▶';$('speakToggle').title=speakReplies?'Stop voice playback':'Enable automatic voice replies'});

document.querySelectorAll('.suggestions button').forEach(b=>b.addEventListener('click',()=>{$('message').value=b.textContent;$('message').focus()}));
$('chatForm').addEventListener('submit',async e=>{
 e.preventDefault();const file=selectedImage;const message=$('message').value.trim()||(file?'Please inspect the attached image and describe what is visible.':'');if(!message)return;
 const userImageUrl=file?URL.createObjectURL(file):null;
 const bubble=addMessage('user',message,userImageUrl);
 $('message').value='';$('message').disabled=true;$('sendChat').disabled=true;
 const pending=addMessage('assistant','Thinking…');pending.style.opacity='.65';
 const payload={message,language:$('chatLanguage')?.value||'Auto',history:history.slice(-14),camera_context:lastDetection?JSON.stringify(lastDetection).slice(0,5000):''};
 try{
  if(file){
   let dataUrl='';
   try{
    const bmp=await createImageBitmap(file);const scale=Math.min(1,1400/Math.max(bmp.width,bmp.height));
    const c=document.createElement('canvas');c.width=Math.max(1,Math.round(bmp.width*scale));c.height=Math.max(1,Math.round(bmp.height*scale));
    c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);dataUrl=c.toDataURL('image/jpeg',.82);
   }catch(imageError){
    dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('The selected image could not be read.'));reader.readAsDataURL(file)});
   }
   if(!/^data:image\/(?:jpeg|png|webp);base64,/.test(dataUrl))throw new Error('Please choose a JPEG, PNG or WebP image.');
   payload.image_data=dataUrl;payload.image_name=file.name||'attached-image.jpg';
  }else if(lastCameraImage){payload.image_data=lastCameraImage}
  history.push({role:'user',content:message});localStorage.setItem('ecycle-chat-history',JSON.stringify(history.slice(-30)));persistConversation();
  const r=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const raw=await r.text();let data={};try{data=raw?JSON.parse(raw):{}}catch(err){throw new Error('The server returned an unreadable response. Please retry.')};
  if(!r.ok)throw new Error(data.error||('Assistant request failed (HTTP '+r.status+').'));
  if(!data.reply)throw new Error(data.error||'The assistant returned an empty response. Please retry.');
  pending.remove();bubble.dataset.attachment=file?'sent':'none';
  const cleanReply=cleanSpeechText(data.reply);addMessage('assistant',cleanReply);history.push({role:'assistant',content:cleanReply});localStorage.setItem('ecycle-chat-history',JSON.stringify(history.slice(-30)));
  speak(cleanReply);setRobot(cleanReply);
  selectedImage=null;$('chatImage').value='';$('imageChip').hidden=true;$('imageChip').innerHTML='';
 }catch(err){pending.remove();addMessage('error',err.message+' Your image remains attached so you can retry.');setRobot('I could not complete that request. '+err.message)}
 finally{$('message').disabled=false;$('sendChat').disabled=false;$('message').focus();if(userImageUrl)setTimeout(()=>URL.revokeObjectURL(userImageUrl),120000)}
});
$('message').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('chatForm').requestSubmit()}});
$('attach').addEventListener('click',()=>$('chatImage').click());$('chatImage').addEventListener('change',()=>{selectedImage=$('chatImage').files[0]||null;$('imageChip').hidden=!selectedImage;$('imageChip').innerHTML='';if(selectedImage){const im=document.createElement('img');im.src=URL.createObjectURL(selectedImage);im.alt='Selected image preview';im.style.cssText='width:58px;height:58px;object-fit:cover;border-radius:9px;vertical-align:middle;margin-right:10px';const name=document.createElement('span');name.textContent=selectedImage.name;const rm=document.createElement('button');rm.type='button';rm.textContent='×';rm.title='Remove image';rm.style.cssText='margin-left:12px;border:0;border-radius:50%;width:25px;height:25px;background:#3b263d;color:#fff;cursor:pointer';rm.onclick=()=>{$('chatImage').value='';selectedImage=null;$('imageChip').hidden=true};$('imageChip').append(im,name,rm)}});
$('voice').addEventListener('click',()=>{
 const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!SR){addMessage('error','Speech-to-text is not available in this browser. Use the latest Chrome or Edge and allow microphone access.');return}
 if(recognition){try{recognition.stop()}catch(e){}recognition=null;$('voice').classList.remove('listening');$('voice').textContent='🎙';setRobot('Voice input stopped.');return}
 recognition=new SR();recognition.lang=speechLocale($('chatLanguage')?.value&&$('chatLanguage').value!=='Auto'?$('chatLanguage').value:detectTextLanguage($('message').value));recognition.interimResults=true;recognition.continuous=false;
 $('voice').classList.add('listening');$('voice').textContent='■';setRobot('Listening in '+recognition.lang+'…');
 recognition.onresult=e=>{let finalText='',interim='';for(let i=e.resultIndex;i<e.results.length;i++){const part=e.results[i][0].transcript;if(e.results[i].isFinal)finalText+=part;else interim+=part}$('message').value=finalText||interim};
 recognition.onerror=e=>{const msg=e.error==='not-allowed'?'Microphone permission is blocked. Allow microphone access for this site.':e.error==='no-speech'?'No speech was heard. Tap the microphone and try again.':'Voice input failed ('+e.error+'). Check microphone permission and the selected language.';addMessage('error',msg)};
 recognition.onend=()=>{$('voice').classList.remove('listening');$('voice').textContent='🎙';recognition=null;setRobot('Voice input ready. Review the transcript and press Send.')};
 try{recognition.start()}catch(e){recognition=null;$('voice').classList.remove('listening');$('voice').textContent='🎙';addMessage('error','The microphone could not start. Try again after checking browser permissions.')}
});
async function analyze(blob,name='capture.jpg'){const fd=new FormData();fd.append('image',blob,name);fd.append('language',$('inspectionLanguage')?.value||'English');$('detectState').textContent='ANALYSING';$('cameraOverlay').textContent='ANALYSING IMAGE';$('video').parentElement.classList.add('scanning');try{const r=await fetch('/api/analyze',{method:'POST',body:fd});const d=await r.json();if(!r.ok)throw new Error(d.error||'Analysis failed');if(!d.component_insights)d.component_insights=localYoloValueFallback(d.predictions||[]);lastDetection=d;$('chatContext').textContent=d.predictions.length?d.predictions.map(p=>p.name+' ('+(p.confidence*100).toFixed(1)+'%)').join(', '):'No objects were returned by the model.';$('detectState').textContent=d.predictions.length?'RESULTS':'NO OBJECTS';renderResult(d);setRobot(d.predictions.length?'I found model predictions. Tap AI Conversation to ask me about them.':'No objects were detected by the connected model.');$('cameraOverlay').textContent=d.predictions.length?'MODEL OUTPUT RECEIVED':'NO PREDICTIONS';$('video').parentElement.classList.remove('scanning');return d;}catch(err){$('detectState').textContent='UNAVAILABLE';$('cameraOverlay').textContent='MODEL UNAVAILABLE';$('video').parentElement.classList.remove('scanning');renderError(err.message);return null}}
function renderError(msg){$('detectionResult').innerHTML='';const b=document.createElement('b');b.textContent='Analysis unavailable';const p=document.createElement('p');p.textContent=msg;$('detectionResult').append(b,p)}
function renderResult(d){
 const host=$('detectionResult');host.innerHTML='';
 const predictions=Array.isArray(d.predictions)?d.predictions:[];
 const general=Array.isArray(d.general_predictions)?d.general_predictions:[];
 const raw=String(d.component_insights||localYoloValueFallback(predictions));
 const chunks=raw.split(/(?=\n?\s*\d+\.\s*(?:OBJECT:|MOST LIKELY OBJECT))/i).filter(x=>x.trim());
 const lang=$('inspectionLanguage')?.value||'English';
 const labels={
  'தமிழ்':{'WHAT IT IS':'இது என்ன','DAMAGE & LOCATION':'சேதம் மற்றும் இடம்','RECOVERY':'மீட்பு முடிவு','BEFORE DAMAGE VALUE':'சேதத்திற்கு முன் மதிப்பு','AFTER DAMAGE VALUE':'சேதத்திற்குப் பின் மதிப்பு','DAMAGE MODEL(S)':'சேத மாதிரி','BATTERY TYPE':'மின்கல வகை','GENERAL OBJECT':'பொதுவான பொருள்','NOT E-WASTE':'மின்னணுக் கழிவு அல்ல','RESULT':'முடிவு','CONFIDENCE':'நம்பகத்தன்மை'},
  'हिन्दी':{'WHAT IT IS':'यह क्या है','DAMAGE & LOCATION':'क्षति और स्थान','RECOVERY':'पुनर्प्राप्ति निर्णय','BEFORE DAMAGE VALUE':'क्षति से पहले मूल्य','AFTER DAMAGE VALUE':'क्षति के बाद मूल्य','DAMAGE MODEL(S)':'क्षति मॉडल','BATTERY TYPE':'बैटरी प्रकार','GENERAL OBJECT':'सामान्य वस्तु','NOT E-WASTE':'ई-कचरा नहीं','RESULT':'परिणाम','CONFIDENCE':'विश्वास'},
  'తెలుగు':{'WHAT IT IS':'ఇది ఏమిటి','DAMAGE & LOCATION':'నష్టం మరియు స్థానం','RECOVERY':'పునరుద్ధరణ నిర్ణయం','BEFORE DAMAGE VALUE':'నష్టానికి ముందు విలువ','AFTER DAMAGE VALUE':'నష్టం తర్వాత విలువ','DAMAGE MODEL(S)':'నష్టం మోడల్','BATTERY TYPE':'బ్యాటరీ రకం','GENERAL OBJECT':'సాధారణ వస్తువు','NOT E-WASTE':'ఈ-వ్యర్థం కాదు','RESULT':'ఫలితం','CONFIDENCE':'నమ్మకం'},
  'ಕನ್ನಡ':{'WHAT IT IS':'ಇದು ಏನು','DAMAGE & LOCATION':'ಹಾನಿ ಮತ್ತು ಸ್ಥಳ','RECOVERY':'ಮರುಪಡೆಯುವ ನಿರ್ಧಾರ','BEFORE DAMAGE VALUE':'ಹಾನಿಗೂ ಮುಂಚಿನ ಮೌಲ್ಯ','AFTER DAMAGE VALUE':'ಹಾನಿಯ ನಂತರದ ಮೌಲ್ಯ','DAMAGE MODEL(S)':'ಹಾನಿ ಮಾದರಿ','BATTERY TYPE':'ಬ್ಯಾಟರಿ ವಿಧ','GENERAL OBJECT':'ಸಾಮಾನ್ಯ ವಸ್ತು','NOT E-WASTE':'ಇ-ತ್ಯಾಜ್ಯವಲ್ಲ','RESULT':'ಫಲಿತಾಂಶ','CONFIDENCE':'ವಿಶ್ವಾಸ'},
  'മലയാളം':{'WHAT IT IS':'ഇത് എന്താണ്','DAMAGE & LOCATION':'കേടും സ്ഥാനവും','RECOVERY':'വീണ്ടെടുക്കൽ തീരുമാനം','BEFORE DAMAGE VALUE':'കേടിന് മുമ്പുള്ള മൂല്യം','AFTER DAMAGE VALUE':'കേടിന് ശേഷമുള്ള മൂല്യം','DAMAGE MODEL(S)':'കേട് കണ്ടെത്തൽ മാതൃക','BATTERY TYPE':'ബാറ്ററി തരം','GENERAL OBJECT':'സാധാരണ വസ്തു','NOT E-WASTE':'ഇ-മാലിന്യമല്ല','RESULT':'ഫലം','CONFIDENCE':'വിശ്വാസം'},
  'বাংলা':{'WHAT IT IS':'এটি কী','DAMAGE & LOCATION':'ক্ষতি ও অবস্থান','RECOVERY':'পুনরুদ্ধারের সিদ্ধান্ত','BEFORE DAMAGE VALUE':'ক্ষতির আগের মূল্য','AFTER DAMAGE VALUE':'ক্ষতির পরের মূল্য','DAMAGE MODEL(S)':'ক্ষতি শনাক্তকরণ মডেল','BATTERY TYPE':'ব্যাটারির ধরন','GENERAL OBJECT':'সাধারণ বস্তু','NOT E-WASTE':'ই-বর্জ্য নয়','RESULT':'ফলাফল','CONFIDENCE':'নির্ভরযোগ্যতা'},
  'मराठी':{'WHAT IT IS':'हे काय आहे','DAMAGE & LOCATION':'नुकसान आणि ठिकाण','RECOVERY':'पुनर्प्राप्ती निर्णय','BEFORE DAMAGE VALUE':'नुकसानापूर्वीचे मूल्य','AFTER DAMAGE VALUE':'नुकसानानंतरचे मूल्य','DAMAGE MODEL(S)':'नुकसान मॉडेल','BATTERY TYPE':'बॅटरीचा प्रकार','GENERAL OBJECT':'सामान्य वस्तू','NOT E-WASTE':'ई-कचरा नाही','RESULT':'निकाल','CONFIDENCE':'विश्वास'},
  'Español':{'WHAT IT IS':'QUÉ ES','DAMAGE & LOCATION':'DAÑO Y UBICACIÓN','RECOVERY':'DECISIÓN DE RECUPERACIÓN','BEFORE DAMAGE VALUE':'VALOR ANTES DEL DAÑO','AFTER DAMAGE VALUE':'VALOR DESPUÉS DEL DAÑO','DAMAGE MODEL(S)':'MODELO DE DAÑO','BATTERY TYPE':'TIPO DE BATERÍA','GENERAL OBJECT':'OBJETO COMÚN','NOT E-WASTE':'NO ES RESIDUO ELECTRÓNICO','RESULT':'RESULTADO','CONFIDENCE':'CONFIANZA'},
  'Français':{'WHAT IT IS':'IDENTIFICATION','DAMAGE & LOCATION':'DOMMAGE ET EMPLACEMENT','RECOVERY':'DÉCISION DE RÉCUPÉRATION','BEFORE DAMAGE VALUE':'VALEUR AVANT DOMMAGE','AFTER DAMAGE VALUE':'VALEUR APRÈS DOMMAGE','DAMAGE MODEL(S)':'MODÈLE DE DOMMAGE','BATTERY TYPE':'TYPE DE BATTERIE','GENERAL OBJECT':'OBJET COURANT','NOT E-WASTE':'PAS UN DÉCHET ÉLECTRONIQUE','RESULT':'RÉSULTAT','CONFIDENCE':'CONFIANCE'},
  'العربية':{'WHAT IT IS':'ما هو','DAMAGE & LOCATION':'الضرر والموقع','RECOVERY':'قرار الاسترداد','BEFORE DAMAGE VALUE':'القيمة قبل الضرر','AFTER DAMAGE VALUE':'القيمة بعد الضرر','DAMAGE MODEL(S)':'نموذج الضرر','BATTERY TYPE':'نوع البطارية','GENERAL OBJECT':'جسم عادي','NOT E-WASTE':'ليس نفايات إلكترونية','RESULT':'النتيجة','CONFIDENCE':'الثقة'},
  '中文':{'WHAT IT IS':'物品识别','DAMAGE & LOCATION':'损坏及位置','RECOVERY':'回收决定','BEFORE DAMAGE VALUE':'损坏前价值','AFTER DAMAGE VALUE':'损坏后价值','DAMAGE MODEL(S)':'损坏检测模型','BATTERY TYPE':'电池类型','GENERAL OBJECT':'普通物体','NOT E-WASTE':'不是电子废弃物','RESULT':'结果','CONFIDENCE':'置信度'},
  '日本語':{'WHAT IT IS':'対象物','DAMAGE & LOCATION':'損傷と場所','RECOVERY':'回収判定','BEFORE DAMAGE VALUE':'損傷前の価値','AFTER DAMAGE VALUE':'損傷後の価値','DAMAGE MODEL(S)':'損傷検出モデル','BATTERY TYPE':'バッテリーの種類','GENERAL OBJECT':'一般物体','NOT E-WASTE':'電子廃棄物ではありません','RESULT':'結果','CONFIDENCE':'信頼度'}
 };
 const extraLabels={
  'தமிழ்':{'MATERIAL INTELLIGENCE':'பொருள் நுண்ணறிவு','ESTIMATED WEIGHT':'மதிப்பிடப்பட்ட எடை','RECOMMENDED ACTION':'பரிந்துரைக்கப்பட்ட செயல்'},
  'हिन्दी':{'MATERIAL INTELLIGENCE':'सामग्री जानकारी','ESTIMATED WEIGHT':'अनुमानित वजन','RECOMMENDED ACTION':'अनुशंसित कार्रवाई'},
  'తెలుగు':{'MATERIAL INTELLIGENCE':'పదార్థ సమాచారం','ESTIMATED WEIGHT':'అంచనా బరువు','RECOMMENDED ACTION':'సిఫార్సు చేసిన చర్య'},
  'ಕನ್ನಡ':{'MATERIAL INTELLIGENCE':'ವಸ್ತು ಮಾಹಿತಿ','ESTIMATED WEIGHT':'ಅಂದಾಜು ತೂಕ','RECOMMENDED ACTION':'ಶಿಫಾರಸು ಮಾಡಿದ ಕ್ರಮ'},
  'മലയാളം':{'MATERIAL INTELLIGENCE':'മെറ്റീരിയൽ വിവരം','ESTIMATED WEIGHT':'കണക്കാക്കിയ ഭാരം','RECOMMENDED ACTION':'ശുപാർശ ചെയ്യുന്ന നടപടി'},
  'বাংলা':{'MATERIAL INTELLIGENCE':'উপাদানের তথ্য','ESTIMATED WEIGHT':'আনুমানিক ওজন','RECOMMENDED ACTION':'প্রস্তাবিত পদক্ষেপ'},
  'मराठी':{'MATERIAL INTELLIGENCE':'साहित्य माहिती','ESTIMATED WEIGHT':'अंदाजे वजन','RECOMMENDED ACTION':'सुचवलेली कृती'},
  'Español':{'MATERIAL INTELLIGENCE':'INTELIGENCIA DE MATERIALES','ESTIMATED WEIGHT':'PESO ESTIMADO','RECOMMENDED ACTION':'ACCIÓN RECOMENDADA'},
  'Français':{'MATERIAL INTELLIGENCE':'INFORMATIONS SUR LES MATÉRIAUX','ESTIMATED WEIGHT':'POIDS ESTIMÉ','RECOMMENDED ACTION':'ACTION RECOMMANDÉE'},
  'العربية':{'MATERIAL INTELLIGENCE':'معلومات المواد','ESTIMATED WEIGHT':'الوزن التقديري','RECOMMENDED ACTION':'الإجراء الموصى به'},
  '中文':{'MATERIAL INTELLIGENCE':'材料信息','ESTIMATED WEIGHT':'估计重量','RECOMMENDED ACTION':'建议操作'},
  '日本語':{'MATERIAL INTELLIGENCE':'素材情報','ESTIMATED WEIGHT':'推定重量','RECOMMENDED ACTION':'推奨される対応'}
 };
 Object.entries(extraLabels).forEach(([language,values])=>Object.assign(labels[language]||(labels[language]={}),values));
 const tr=k=>(labels[lang]&&labels[lang][k])||k;
 const generalMessage={
  'தமிழ்':'இது மின்னணுக் கழிவு அல்ல. விலை அல்லது சேத மதிப்பீடு வழங்கப்படாது.',
  'हिन्दी':'यह ई-कचरा नहीं है। कोई मूल्य या क्षति अनुमान नहीं दिया जाएगा।',
  'తెలుగు':'ఇది ఈ-వ్యర్థం కాదు. ధర లేదా నష్టం అంచనా ఇవ్వబడదు.',
  'ಕನ್ನಡ':'ಇದು ಇ-ತ್ಯಾಜ್ಯವಲ್ಲ. ಬೆಲೆ ಅಥವಾ ಹಾನಿ ಅಂದಾಜು ನೀಡಲಾಗುವುದಿಲ್ಲ.',
  'മലയാളം':'ഇത് ഇ-മാലിന്യമല്ല. വിലയോ കേടുപാടിന്റെ കണക്കോ നൽകില്ല.',
  'বাংলা':'এটি ই-বর্জ্য নয়। কোনো মূল্য বা ক্ষতির অনুমান দেওয়া হবে না.',
  'मराठी':'ही ई-कचरा वस्तू नाही. किंमत किंवा नुकसानाचा अंदाज दिला जाणार नाही.',
  'Español':'Es un objeto común, no un residuo electrónico. No se estima precio ni daño.',
  'Français':'Objet courant, pas un déchet électronique. Aucune estimation de prix ou de dommage.',
  'العربية':'هذا جسم عادي وليس نفايات إلكترونية. لا يتم تقدير السعر أو الضرر.',
  '中文':'这是普通物体，不是电子废弃物。不提供价格或损坏估值。',
  '日本語':'これは一般物体であり、電子廃棄物ではありません。価格や損傷の推定は行いません。'
 };
 const emptyMessage={
  'தமிழ்':'இந்தக் காட்சியில் மின்னணுக் கழிவு கண்டறியப்படவில்லை.',
  'हिन्दी':'इस दृश्य में ई-कचरा नहीं मिला。',
  'తెలుగు':'ఈ దృశ్యంలో ఈ-వ్యర్థం గుర్తించబడలేదు.',
  'ಕನ್ನಡ':'ಈ ದೃಶ್ಯದಲ್ಲಿ ಇ-ತ್ಯಾಜ್ಯ ಪತ್ತೆಯಾಗಿಲ್ಲ.',
  'മലയാളം':'ഈ ദൃശ്യത്തിൽ ഇ-മാലിന്യം കണ്ടെത്തിയില്ല.',
  'বাংলা':'এই দৃশ্যে কোনো ই-বর্জ্য শনাক্ত হয়নি।',
  'मराठी':'या दृश्यात ई-कचरा आढळला नाही.',
  'Español':'No se detectaron residuos electrónicos en esta imagen.',
  'Français':'Aucun déchet électronique détecté dans cette image.',
  'العربية':'لم يتم اكتشاف نفايات إلكترونية في هذه الصورة.',
  '中文':'此画面中未检测到电子废弃物。',
  '日本語':'この画像では電子廃棄物は検出されませんでした。'
 };
 const field=(root,label,value,kind='')=>{const box=document.createElement('div');box.className='inspection-field '+kind;const k=document.createElement('small'),v=document.createElement('strong');k.textContent=tr(label);v.textContent=value;box.append(k,v);root.append(box)};
 const read=(chunk,re,fallback)=>{const m=chunk.match(re);return m&&m[1]?m[1].trim().replace(/[.]+$/,''):fallback};
 const title=document.createElement('b');title.className='inspection-section-title';title.textContent=lang==='தமிழ்'?'நேரடி ஆய்வு முடிவுகள்':lang==='हिन्दी'?'लाइव निरीक्षण परिणाम':lang==='తెలుగు'?'ప్రత్యక్ష తనిఖీ ఫలితాలు':lang==='ಕನ್ನಡ'?'ನೇರ ಪರಿಶೀಲನೆ ಫಲಿತಾಂಶಗಳು':lang==='മലയാളം'?'തത്സമയ പരിശോധനാ ഫലങ്ങൾ':'LIVE INSPECTION RESULTS';host.append(title);
 const draw=(p,i,parent)=>{
  const chunk=chunks[i]||raw,card=document.createElement('article');card.className='inspection-card';
  const top=document.createElement('div');top.className='inspection-card-head';
  const h=document.createElement('h3');h.textContent=read(chunk,/(?:MOST LIKELY OBJECT(?:\s*[/]\s*CATEGORY)?|OBJECT|CATEGORY)\s*[:—-]\s*([^\n]+)/i,p.name||'Electronic component').split(/[;|]/)[0];
  const conf=document.createElement('span');conf.className='inspection-confidence';conf.textContent=(Number(p.confidence||0)*100).toFixed(0)+'% match';top.append(h,conf);card.append(top);
  const grid=document.createElement('div');grid.className='inspection-fields';
  field(grid,'WHAT IT IS',read(chunk,/(?:VISIBLE DESCRIPTION|DESCRIPTION)\s*[:—-]\s*([^\n]+)/i,'Electronic component identified by specialist YOLO.'));
  field(grid,'MATERIAL INTELLIGENCE',read(chunk,/(?:MATERIAL INTELLIGENCE|LIKELY MATERIALS)\s*[:—-]\s*([^\n]+)/i,p.material_type||'Mixed electronic materials; exact composition is not verified by a camera.'));
  const weightRange=Array.isArray(p.estimated_weight_kg_range)?p.estimated_weight_kg_range:null;
  if(weightRange)field(grid,'ESTIMATED WEIGHT',weightRange[0]+'–'+weightRange[1]+' kg · category estimate');
  const damage=read(chunk,/(?:VISIBLE DAMAGE|DAMAGE OBSERVED|DAMAGE)\s*[:—-]\s*([^\n]+)/i,'No visible damage confirmed in this image; a close-up check is recommended.');
  const location=read(chunk,/(?:DAMAGE LOCATION|LOCATION OF DAMAGE|DAMAGED AREA)\s*[:—-]\s*([^\n]+)/i,'No damaged pixel region identified in this frame.');
  field(grid,'DAMAGE & LOCATION',damage+' · '+location);
  field(grid,'RECOVERY',read(chunk,/(?:CONDITION \/ ROUTE|RECOVERY DECISION|RECOVERABILITY|ROUTE)\s*[:—-]\s*([^\n]+)/i,p.recovery_decision||'Recyclable pending physical and safety inspection.'));
  field(grid,'RECOMMENDED ACTION',read(chunk,/RECOMMENDED ACTION\s*[:—-]\s*([^\n]+)/i,p.recommended_action||'Keep dry and use an authorised e-waste recycler after safety checks.'));
  field(grid,'BEFORE DAMAGE VALUE',read(chunk,/(?:BEFORE DAMAGE VALUE|ORIGINAL\/NEW REPLACEMENT VALUE IN INDIA|NEW \/ REPLACEMENT INDICATIVE VALUE|BEFORE VALUE)\s*[:—-]\s*([^\n]+)/i,'Indicative estimate unavailable'),'price');
  field(grid,'AFTER DAMAGE VALUE',read(chunk,/(?:AFTER DAMAGE VALUE|CURRENT CONDITION-ADJUSTED RESALE VALUE|CONDITION-ADJUSTED RESALE INDICATIVE RANGE|AFTER VALUE|RECOVERY VALUE)\s*[:—-]\s*([^\n]+)/i,'Indicative estimate unavailable'),'price');
  const evidence=Array.isArray(d.damage_evidence)?d.damage_evidence[i]:null;
  field(grid,'DAMAGE MODEL(S)',evidence?(Array.isArray(evidence.models)?evidence.models.map(x=>String(x).split(' (')[0]).join(' · '):String(evidence.model_status||'Checked')):'No component damage result returned for this frame');if(evidence&&evidence.battery_type)field(grid,'BATTERY TYPE',String(evidence.battery_type)+' · '+String(evidence.battery_type_confidence||'')+'% match')
  card.append(grid);const meta=document.createElement('p');meta.className='inspection-meta';meta.textContent='Track '+(p.track_id??'—')+' · Indicative ₹ values, not a buyer quote.';card.append(meta);parent.append(card);
 };
 if(predictions.length)predictions.slice(0,20).forEach((p,i)=>draw(p,i,host));
 else {const e=document.createElement('article');e.className='inspection-card no-ewaste';e.textContent=emptyMessage[lang]||'NO E-WASTE DETECTED · No non-electronic item is priced.';host.append(e)}
 if(general.length){
  const heading=document.createElement('h3');heading.className='general-results-title';heading.textContent=tr('GENERAL OBJECT')+' · '+tr('NOT E-WASTE');host.append(heading);
  general.slice(0,12).forEach(p=>{const card=document.createElement('article');card.className='inspection-card general-object-card';const top=document.createElement('div');top.className='inspection-card-head';const h=document.createElement('h3');h.textContent=p.display_name||p.name||'Common object';const badge=document.createElement('span');badge.className='inspection-confidence neutral-confidence';badge.textContent=tr('NOT E-WASTE');top.append(h,badge);const grid=document.createElement('div');grid.className='inspection-fields';field(grid,'RESULT',generalMessage[lang]||'Common object recognised by general YOLO. No e-waste valuation or damage estimate applies.');field(grid,'CONFIDENCE',(Number(p.confidence||0)*100).toFixed(0)+'%');card.append(top,grid);host.append(card)});
 }
 const note=document.createElement('p');note.className='disclaimer';note.textContent='Indicative values only · Function, weight and electrical safety require physical checks.';host.append(note);
 $('analysisOutput').innerHTML='';const outTitle=document.createElement('h2');outTitle.textContent='Inspection results';$('analysisOutput').append(outTitle);
 predictions.slice(0,20).forEach((p,i)=>draw(p,i,$('analysisOutput')));
 general.slice(0,12).forEach(p=>{const e=document.createElement('article');e.className='inspection-card general-object-card';e.textContent=(p.name||'Common object')+' · NOT E-WASTE · No price or damage estimate.';$('analysisOutput').append(e)});
 if(!predictions.length&&!general.length){const e=document.createElement('p');e.textContent='No object confidently detected. Try a clearer frame.';$('analysisOutput').append(e)}
}
$('startCamera').addEventListener('click',async()=>{try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});$('video').srcObject=stream;$('video').style.display='block';$('cameraEmpty').style.display='none';$('cameraState').textContent='Camera active';$('cameraOverlay').textContent='CAMERA READY';$('liveStatus').textContent='Camera preview is live. Capture a frame for model analysis.';$('startCamera').textContent='Camera active'}catch(e){$('cameraState').textContent='Camera permission required';$('liveStatus').textContent='Allow camera access in your browser, then try again.'}});
$('stopCamera').addEventListener('click',()=>{if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}lastCameraImage=null;lastDetection=null;$('video').srcObject=null;$('video').style.display='none';$('cameraEmpty').style.display='grid';$('cameraState').textContent='Camera is off';$('cameraOverlay').textContent='AWAITING CAMERA';$('startCamera').textContent='Start camera';const cv=$('trackCanvas');cv.getContext('2d').clearRect(0,0,cv.width,cv.height)});
$('capture').addEventListener('click',()=>{if(!stream){$('liveStatus').textContent='Start the camera first.';return}const v=$('video'),c=scaledCanvas(v,1200);lastCameraImage=c.toDataURL('image/jpeg',.75);c.toBlob(b=>analyze(b),'image/jpeg',.88)});
$('record').addEventListener('click',()=>{if(!stream){$('liveStatus').textContent='Start the camera first.';return}if(recorder?.state==='recording'){recorder.stop();$('record').textContent='Record clip';return}chunks=[];recorder=new MediaRecorder(stream);recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};recorder.onstop=()=>{const blob=new Blob(chunks,{type:'video/webm'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='ecycle-camera-clip.webm';a.click();URL.revokeObjectURL(a.href)};recorder.start();$('record').textContent='Stop recording'});
$('upload').addEventListener('change',async e=>{const files=Array.from(e.target.files||[]);if(!files.length)return;if(files.length===1){await analyze(files[0],files[0].name);return}const combined=[];for(const file of files){const d=await analyze(file,file.name);if(d?.predictions){combined.push(...d.predictions.map(p=>({...p,view:file.name})));if(d.component_insights)combined.reports=(combined.reports||[]).concat('FILE: '+file.name+'\\n'+d.component_insights)}}lastDetection={provider:'multi-angle-review',predictions:combined,component_insights:(combined.reports||[]).join('\\n\\n----------------\\n\\n')||localYoloValueFallback(combined),notice:'Results aggregated from separate uploaded views. They do not establish hidden materials or condition.'};$('chatContext').textContent=combined.map(p=>p.name+' · '+p.view).join(', ')||'No predictions in uploaded views.';$('detectState').textContent='MULTI-ANGLE';renderResult(lastDetection);e.target.value=''});
$('videoUpload').addEventListener('change',e=>{const f=e.target.files[0];if(!f)return;const url=URL.createObjectURL(f),v=document.createElement('video');v.src=url;v.muted=true;v.onloadedmetadata=async()=>{const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const ctx=c.getContext('2d'),duration=Math.max(.1,v.duration),times=[0,Math.max(.1,duration/3),Math.max(.1,2*duration/3),Math.max(.1,duration-.15)],all=[];for(const t of [...new Set(times)]){await new Promise(resolve=>{v.currentTime=t;v.onseeked=resolve});ctx.drawImage(v,0,0);const blob=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.82));const d=await analyze(blob,'video-frame.jpg');if(d?.predictions){all.push(...d.predictions.map(p=>({...p,frame_time:t.toFixed(1)+'s'})));if(d.component_insights)all.reports=(all.reports||[]).concat('VIDEO FRAME '+t.toFixed(1)+'s\\n'+d.component_insights)}}lastDetection={provider:'video-sampled',predictions:all,component_insights:(all.reports||[]).join('\\n\\n----------------\\n\\n')||localYoloValueFallback(all),notice:'Four sampled video frames. These are frame detections, not continuous video tracking.'};$('chatContext').textContent=all.map(p=>p.name+' @ '+p.frame_time).join(', ')||'No predictions in sampled frames.';URL.revokeObjectURL(url)}});
let trackingBusy=false,lastLiveReviewSignature='',lastLiveReviewAt=0,liveReviewBusy=false,lastResultRenderedAt=0,lastLiveAnnouncement='';
function renderStableLiveResult(data,force=false){const now=Date.now();if(!force&&now-lastResultRenderedAt<10000)return false;renderResult(data);lastResultRenderedAt=now;return true;}
function localYoloValueFallback(predictions){
 if(!Array.isArray(predictions)||!predictions.length)return 'No e-waste detected yet. Frame the electronic item closer.';
 const groups=[[/wire|cable|cord/i,'Wire / cable','₹100–₹800','₹10–₹250'],[/pcb|circuit|motherboard/i,'PCB / circuit board','₹300–₹12,000','₹20–₹1,500'],[/chip|ic|processor|cpu/i,'IC / chip / processor','₹100–₹30,000','₹0–₹3,000'],[/ram|memory/i,'RAM module','₹500–₹8,000','₹50–₹2,500'],[/battery|cell/i,'Battery / cell','₹100–₹5,000','₹0–₹500'],[/charger|adapter|power supply/i,'Charger / adapter','₹300–₹3,000','₹20–₹600'],[/phone|mobile/i,'Mobile phone','₹4,000–₹1,00,000','₹100–₹20,000'],[/laptop|notebook/i,'Laptop','₹20,000–₹2,00,000','₹300–₹35,000'],[/screen|monitor|display/i,'Screen or display','₹1,000–₹30,000','₹0–₹4,000'],[/fan|motor/i,'Motor or fan','₹300–₹8,000','₹20–₹1,500'],[/connector|plug|socket/i,'Connector or plug','₹20–₹800','₹0–₹100'],[/keyboard|mouse/i,'Keyboard / mouse','₹200–₹5,000','₹10–₹500'],[/router|network switch|modem/i,'Router / network switch','₹500–₹10,000','₹20–₹1,000'],[/printer|scanner/i,'Printer / scanner','₹2,000–₹40,000','₹50–₹3,000'],[/speaker|headphone|earphone|headset/i,'Speaker / headphones','₹200–₹15,000','₹10–₹1,500'],[/camera|webcam/i,'Camera','₹1,000–₹50,000','₹50–₹5,000'],[/remote/i,'Remote control','₹100–₹2,000','₹10–₹200'],[/ups|inverter/i,'UPS / inverter','₹2,000–₹30,000','₹100–₹5,000'],[/bulb|lamp|cfl/i,'Bulb / lamp','₹50–₹1,000','₹0–₹100'],[/tv|television/i,'Television','₹5,000–₹1,00,000','₹200–₹8,000'],[/refrigerator|fridge/i,'Refrigerator','₹10,000–₹80,000','₹500–₹8,000'],[/capacitor|resistor|component/i,'Electronic component','₹1–₹500','₹0–₹50']];
 return predictions.slice(0,20).map((p,i)=>{
  const n=String(p.name||'electronic item'),g=groups.find(x=>x[0].test(n)),label=g?g[1]:n;
  const moneyRange=(range,fallback)=>Array.isArray(range)&&range.length>=2?'₹'+Number(range[0]).toLocaleString('en-IN')+'–₹'+Number(range[1]).toLocaleString('en-IN'):fallback;
  const before=moneyRange(p.estimated_original_value_inr_range,g?g[2]:'₹100–₹10,000');
  const baseAfter=moneyRange(p.estimated_recovery_value_inr_range,g?g[3]:'₹0–₹2,000');
  const evidence=String(p.visible_damage||p.damage_severity||'').toLowerCase();
  const factor=/completely destroyed|fully destroyed|burnt through|melted through|shattered beyond repair|severe visible damage/.test(evidence)?.08:
   /burn|swollen|open circuit|broken|crack|corrosion|corroded|missing|mouse bite|defect detected/.test(evidence)?.35:
   /finding|damage/.test(evidence)?.55:
   /no target defect confirmed|no visible damage/.test(evidence)?.88:.88;
  const values=(baseAfter.match(/[\d,]+/g)||[]).map(v=>Number(v.replace(/,/g,'')));
  const adjusted=values.length>=2?'₹'+(Math.max(0,Math.round(values[0]*factor/10)*10)).toLocaleString('en-IN')+'–₹'+(Math.max(0,Math.round(values[1]*factor/10)*10)).toLocaleString('en-IN'):baseAfter;
  return (i+1)+'. OBJECT: '+label+' (YOLO confidence '+Math.round((Number(p.confidence)||0)*100)+'%).\nDESCRIPTION: E-waste category from specialist YOLO.\nMATERIAL INTELLIGENCE: '+(p.material_type||'Mixed electronic materials; composition not verified by camera')+'.\nESTIMATED WEIGHT: '+((p.estimated_weight_kg_range||[0.1,0.5]).join('–'))+' kg (category estimate).\nVISIBLE DAMAGE: '+(p.visible_damage||'No visible damage confirmed in this frame; close-up inspection is recommended.')+'\nDAMAGE LOCATION: '+(p.damage_location||'No damage bounding box was returned in this frame.')+'\nVISUAL CONDITION: Not function-tested.\nRECOVERY DECISION: '+(p.recovery_decision||'Recyclable pending checks; reuse needs safety testing.')+'\nRECOMMENDED ACTION: '+(p.recommended_action||'Keep dry; use an authorised e-waste recycler after safety checks.')+'\nBEFORE DAMAGE VALUE: '+before+' indicative intact-category estimate.\nAFTER DAMAGE VALUE: '+adjusted+' indicative current-condition estimate.';
 }).join('\n\n');
}
async function requestLiveReview(blob,d,signature){
 if(liveReviewBusy)return;
 const now=Date.now(),changed=signature!==lastLiveReviewSignature,elapsed=now-lastLiveReviewAt;
 if(elapsed<20000)return;
 if(!changed&&elapsed<30000)return;
 lastLiveReviewSignature=signature;lastLiveReviewAt=now;liveReviewBusy=true;
 const fd=new FormData();fd.append('image',blob,'live-review.jpg');fd.append('predictions',JSON.stringify(d.predictions.slice(0,20)));fd.append('language',$('inspectionLanguage')?.value||'English');
 try{
  const r=await fetch('/api/live-review',{method:'POST',body:fd});const raw=await r.text();let result={};try{result=raw?JSON.parse(raw):{}}catch(parseError){result={error:'The visual review server returned an unreadable response.'}};
  if(!r.ok)throw new Error(result.error||'AI visual review unavailable');
  d.component_insights=result.review;d.damage_evidence=result.damage_evidence||[];d._reviewSignature=signature;if(Array.isArray(result.predictions))d.predictions=result.predictions;lastDetection=d;renderStableLiveResult(d);
  $('liveStatus').textContent='E-waste YOLO checks run about every 2 seconds; component damage YOLO refreshes about every 30 seconds; hosted visual AI refreshes about every 2 minutes or after a new type appears.';
 }catch(e){
  d.component_insights=localYoloValueFallback(d.predictions)+'\n\nVisual AI review unavailable: '+e.message;
  lastDetection=d;renderStableLiveResult(d);
 }finally{liveReviewBusy=false}
}
async function trackFrame(){
 if(trackingBusy||!stream||!$('video').videoWidth)return;
 trackingBusy=true;$('video').parentElement.classList.add('scanning');
 const v=$('video'),c=scaledCanvas(v,640);lastCameraImage=c.toDataURL('image/jpeg',.68);
 const blob=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.68));
 const fd=new FormData();fd.append('image',blob,'live.jpg');
 try{
  const r=await fetch('/api/track',{method:'POST',body:fd});
  if(!r.ok){const err=await r.json().catch(()=>({}));$('detectState').textContent='TRACKING ERROR';$('cameraOverlay').textContent='MODEL REQUEST FAILED';$('liveStatus').textContent=err.error||'Live model request failed. Check your sign-in, model access and provider limits.';return}
  const d=await r.json();d.general_predictions=d.general_predictions||[];
  const signature=[...new Set([...(d.predictions||[]).map(p=>p.name),...(d.general_predictions||[]).map(p=>'general:'+p.name)])].sort().join('|')||'no-object-detections';
  const previous=lastDetection;
  if(previous&&previous._reviewSignature===signature&&previous.component_insights){d.component_insights=previous.component_insights;d.damage_evidence=previous.damage_evidence||[];d._reviewSignature=signature;}
  else d.component_insights=localYoloValueFallback(d.predictions||[]);
  lastDetection=d;
  const overlay=$('trackCanvas');overlay.width=c.width;overlay.height=c.height;
  const ctx=overlay.getContext('2d');ctx.clearRect(0,0,overlay.width,overlay.height);
  ctx.strokeStyle='#4ce9f1';ctx.lineWidth=3;ctx.font='bold 18px DM Sans';
  [...(d.predictions||[]),...(d.general_predictions||[])].forEach(p=>{if(!p.box||p.box.length<4)return;const [x1,y1,x2,y2]=p.box;ctx.strokeRect(x1,y1,x2-x1,y2-y1);const label=(p.name||'Object')+(p.track_id!=null?' #'+p.track_id:'')+(p.category==='general object'?' · NOT E-WASTE':'');const w=ctx.measureText(label).width+14;ctx.fillStyle='#102c3be8';ctx.fillRect(x1,Math.max(0,y1-28),w,26);ctx.fillStyle='#dfffff';ctx.fillText(label,x1+7,Math.max(18,y1-9))});
  $('chatContext').textContent=[...(d.predictions||[]),...(d.general_predictions||[])].map(p=>p.name+' #'+(p.track_id??'—')+(p.category?' · '+p.category:'')).join(', ')||'No e-waste detected';
  $('detectState').textContent='TRACKING';$('cameraOverlay').textContent='LIVE TRACKING · '+d.predictions.length+' OBJECT(S)';
  $('liveStatus').textContent='YOLO frame checks are scheduled every 2 seconds; actual refresh speed also depends on hosted-model response time. '+(d.verification||'');
  renderStableLiveResult(d);
  if(d.predictions?.length){const first=d.predictions[0];const short='Object Detected: '+(first.name||'electronic item')+(d.predictions.length>1?' and '+(d.predictions.length-1)+' more.':'.');if(short!==lastLiveAnnouncement){lastLiveAnnouncement=short;setRobot(short);if(speakReplies&&localStorage.getItem('ecycle-announce-detections')!=='false')speak(short)}}else if(d.general_predictions?.length){const short='Object Detected: '+d.general_predictions[0].name+'. It is not classified as e-waste.';if(short!==lastLiveAnnouncement){lastLiveAnnouncement=short;setRobot(short)}}
  requestLiveReview(blob,d,signature);
 }catch(e){$('detectState').textContent='TRACKING ERROR';$('cameraOverlay').textContent='TRACKING INTERRUPTED';$('liveStatus').textContent='Live tracking request failed: '+(e?.message||'network or server error')+'. Check the connection and try again.'}
 finally{trackingBusy=false;$('video').parentElement.classList.remove('scanning')}
}
const savedSpeak=localStorage.getItem('ecycle-speak')!=='false';speakReplies=savedSpeak;if($('speakToggle')){$('speakToggle').textContent=speakReplies?'Ⅱ':'▶';$('speakToggle').classList.toggle('active',speakReplies)}
if($('inspectionLanguage'))$('inspectionLanguage').value=localStorage.getItem('ecycle-inspection-language')||'English';
if($('settingsSpeak'))$('settingsSpeak').checked=savedSpeak;
$('saveSettings').addEventListener('click',()=>{localStorage.setItem('ecycle-speak',String($('settingsSpeak').checked));speakReplies=$('settingsSpeak').checked;localStorage.setItem('ecycle-map-radius',$('locatorRadius')?.value||'15000');localStorage.setItem('ecycle-high-contrast',String($('highContrast')?.checked||false));localStorage.setItem('ecycle-reduce-motion',String($('reduceMotion')?.checked||false));localStorage.setItem('ecycle-announce-detections',String($('announceDetections')?.checked!==false));document.body.classList.toggle('high-contrast',$('highContrast')?.checked||false);document.body.classList.toggle('reduce-motion',$('reduceMotion')?.checked||false);$('settingsSaved').textContent='Preferences saved on this device.'});
$('clearChat').addEventListener('click',()=>{history.length=0;localStorage.removeItem('ecycle-chat-history');$('messages').innerHTML='';const w=document.createElement('div');w.className='welcome';const mark=document.createElement('div');mark.className='welcome-mark';mark.textContent='✦';const title=document.createElement('h2');title.textContent='What would you like to explore?';const desc=document.createElement('p');desc.textContent="I'm here for your questions, ideas, and e-waste analysis.";const picks=document.createElement('div');picks.className='suggestions';['How does e-waste recycling work?','Explain the components in a laptop.','What material can be recovered from this item?'].forEach(label=>{const b=document.createElement('button');b.textContent=label;b.onclick=()=>{$('message').value=label;$('message').focus()};picks.append(b)});w.append(mark,title,desc,picks);$('messages').append(w);setRobot('A fresh conversation. What shall we explore?')});
$('refreshHistory').addEventListener('click',loadScanHistory);
$('inspectionLanguage')?.addEventListener('change',async e=>{
 const language=e.target.value;localStorage.setItem('ecycle-inspection-language',language);lastLiveReviewAt=0;lastLiveReviewSignature='';
 if(!lastDetection)return;
 const original=lastDetection.component_insights||localYoloValueFallback(lastDetection.predictions||[]);
 const names=(lastDetection.general_predictions||[]).map(p=>p.name||'Common object');setRobot('Translating inspection details…');
 try{const r=await fetch('/api/translate-report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({report:original,language,object_names:names})});const data=await r.json();if(!r.ok)throw new Error(data.error||'Translation unavailable');lastDetection.component_insights=data.report;if(Array.isArray(data.object_names))lastDetection.general_predictions.forEach((p,i)=>{p.display_name=data.object_names[i]||p.name});renderStableLiveResult(lastDetection,true);setRobot('Inspection details translated.')}
 catch(err){renderStableLiveResult(lastDetection,true);setRobot('Translation unavailable; original results are preserved. '+err.message)}
});
$('settingsSpeak').addEventListener('change',e=>{speakReplies=e.target.checked});

let recyclingMap=null,locatorMarkers=null,locatorPosition=null,locatorData=[];
function setLocatorNotice(message,isError=false){const el=$('locatorNotice');if(el){el.textContent=message;el.classList.toggle('error',isError)}}
function escapeHtml(value){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function getBrowserLocation(){
 return new Promise((resolve,reject)=>{
  if(!navigator.geolocation)return reject(new Error('This browser does not support location access.'));
  navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lon:p.coords.longitude,accuracy:p.coords.accuracy}),
   e=>reject(new Error(e.code===1?'Location permission was denied. Allow location access in your browser.':e.code===2?'Your current location is unavailable.':'Location request timed out.')),
   {enableHighAccuracy:true,timeout:15000,maximumAge:120000});
 });
}
function initRecyclingMap(lat,lon){
 if(!window.L){setLocatorNotice('The interactive map did not load. Check your connection and reload.',true);return}
 if(!recyclingMap){
  recyclingMap=L.map('recyclingMap',{center:[lat,lon],zoom:12,zoomControl:true,preferCanvas:true,zoomAnimation:true,fadeAnimation:true,markerZoomAnimation:true});
  const standard=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'});
  const dark=L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',{maxZoom:20,attribution:'© OpenStreetMap © CARTO'});
  const satellite=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Tiles © Esri'});
  const terrain=L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',{maxZoom:17,attribution:'© OpenTopoMap, © OpenStreetMap'});
  standard.addTo(recyclingMap);
  L.control.layers({'Standard':standard,'Satellite':satellite,'Terrain':terrain,'Dark':dark},{},{collapsed:false}).addTo(recyclingMap);
 }else{recyclingMap.setView([lat,lon],12)}
 if(locatorMarkers)locatorMarkers.clearLayers();else locatorMarkers=L.layerGroup().addTo(recyclingMap);
 L.circleMarker([lat,lon],{radius:9,color:'#71e7df',fillColor:'#71e7df',fillOpacity:.95,weight:2}).bindPopup('Your current location · yellow marker').addTo(locatorMarkers);
 setTimeout(()=>recyclingMap.invalidateSize(),180);
}
function overpassQuery(lat,lon,radius,materials){
 const extra=[];
 const names=(materials||[]).join(' ').toLowerCase();
 if(/batter|cell/.test(names))extra.push('nwr["recycling:batteries"="yes"](around:'+radius+','+lat+','+lon+');');
 if(/pcb|circuit|copper|wire|cable|metal|connector/.test(names))extra.push('nwr["recycling:metal"="yes"](around:'+radius+','+lat+','+lon+');');
 if(/electr|chip|circuit|board|device|computer|phone/.test(names))extra.push('nwr["recycling:electrical"="yes"](around:'+radius+','+lat+','+lon+');');
 return '[out:json][timeout:25];(nwr["amenity"="recycling"](around:'+radius+','+lat+','+lon+');nwr["amenity"="waste_disposal"](around:'+radius+','+lat+','+lon+');nwr["industrial"~"recycling|scrap_yard|waste"](around:'+radius+','+lat+','+lon+');nwr["shop"~"scrap|electronics"](around:'+radius+','+lat+','+lon+');nwr["recycling:electrical"="yes"](around:'+radius+','+lat+','+lon+');nwr["recycling:small_appliances"="yes"](around:'+radius+','+lat+','+lon+');'+extra.join('')+');out center tags;';
}
async function fetchNearbyPlaces(lat,lon,materials){
 const radius=Number(localStorage.getItem('ecycle-map-radius')||15000);const query=overpassQuery(lat,lon,radius,materials);let lastError=null;
 for(const endpoint of ['https://overpass-api.de/api/interpreter','https://overpass.kumi.systems/api/interpreter']){
  try{const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:'data='+encodeURIComponent(query)});if(!response.ok)throw new Error('Map data source returned HTTP '+response.status);const json=await response.json();return json.elements||[]}catch(e){lastError=e}
 }
 throw lastError||new Error('Nearby map data is temporarily unavailable.');
}
function placeType(tags){
 const value=[tags.name,tags.amenity,tags.shop,tags.industrial,tags.recycling,tags['recycling:electrical']].filter(Boolean).join(' ').toLowerCase();
 if(/electr|e-waste|electronic/.test(value))return 'Electronics / e-waste';
 if(/scrap|metal/.test(value))return 'Scrap / metal recovery';
 return 'Recycling facility';
}
function showLocatorPlaces(elements,materials){
 const host=$('locatorResults');host.innerHTML='';locatorData=[];
 const seen=new Set(),points=[];
 (elements||[]).forEach(el=>{
  const tags=el.tags||{},lat=el.lat??el.center?.lat,lon=el.lon??el.center?.lon;
  if(!Number.isFinite(lat)||!Number.isFinite(lon))return;
  const name=tags.name||tags.operator||tags.brand||'Unnamed recycling location';
  const key=name.toLowerCase()+'|'+lat.toFixed(4)+'|'+lon.toFixed(4);if(seen.has(key))return;seen.add(key);
  points.push({name,type:placeType(tags),lat,lon,tags});
 });
 locatorData=points;
 if(locatorMarkers&&window.L){
  locatorMarkers.clearLayers();
  if(locatorPosition)L.marker([locatorPosition.lat,locatorPosition.lon],{icon:L.divIcon({className:'',html:'<div class=\"locator-user-icon\"></div>',iconSize:[34,34],iconAnchor:[17,17] }),zIndexOffset:1000}).bindPopup('<b>Your location</b><br>Yellow marker').addTo(locatorMarkers);
  points.forEach(p=>{const maps='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(p.lat+','+p.lon);L.marker([p.lat,p.lon],{icon:L.divIcon({className:'',html:'<div class=\"locator-facility-icon\"></div>',iconSize:[25,25],iconAnchor:[12,22]})}).bindPopup('<b>'+escapeHtml(p.name)+'</b><br>'+escapeHtml(p.type)+'<br><a href="'+maps+'" target="_blank" rel="noopener">Open in Google Maps ↗</a>').addTo(locatorMarkers)});
 }
 $('locatorResultCount').textContent=points.length+' mapped places · 15 km search radius';
 $('mapStatus').textContent=points.length+' locations found';
 if(!points.length){const empty=document.createElement('div');empty.className='empty-result';const b=document.createElement('b');b.textContent='No matching mapped locations found';const p=document.createElement('p');p.textContent='Try a wider area or contact your local authorised e-waste collection centre. Map coverage depends on public OpenStreetMap contributions.';empty.append(b,p);host.append(empty);return}
 const materialText=(materials||[]).join(' ').toLowerCase();
 const rank=p=>{const text=[p.name,p.type,p.tags.recycling,p.tags.industrial,p.tags.shop].filter(Boolean).join(' ').toLowerCase();let score=0;if(/battery|batter/.test(materialText)&&/battery|hazard|recycl/.test(text))score+=4;if(/pcb|circuit|wire|cable|copper|metal|connector/.test(materialText)&&/metal|scrap|recycl/.test(text))score+=4;if(/electronic|device|computer|phone|chip/.test(materialText)&&/electronic|electrical|e-waste|recycl/.test(text))score+=5;return score};
 points.sort((a,b)=>rank(b)-rank(a)||Math.hypot(a.lat-locatorPosition.lat,a.lon-locatorPosition.lon)-Math.hypot(b.lat-locatorPosition.lat,b.lon-locatorPosition.lon));
 points.forEach(p=>{
  const card=document.createElement('article');card.className='locator-card';
  const h=document.createElement('b');h.textContent=p.name;
  const type=document.createElement('small');type.textContent=p.type;
  const tags=document.createElement('p');tags.textContent=[p.tags.operator,p.tags.phone,p.tags.opening_hours].filter(Boolean).join(' · ')||'Confirm accepted materials and opening details before travelling.';
  const distance=window.L?recyclingMap.distance([locatorPosition.lat,locatorPosition.lon],[p.lat,p.lon])/1000:0;
  const dist=document.createElement('small');dist.textContent='About '+distance.toFixed(1)+' km straight-line distance';
  const a=document.createElement('a');a.href='https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route='+locatorPosition.lat+','+locatorPosition.lon+';'+p.lat+','+p.lon;a.target='_blank';a.rel='noopener';a.textContent='Directions ↗';
  card.append(h,type,tags,dist,a);host.append(card);
 });
}
let locatorStarted=false;
async function openLocator(){
 if(locatorStarted&&locatorPosition){setTimeout(()=>recyclingMap?.invalidateSize(),180);return}
 locatorStarted=true;setLocatorNotice('Requesting your location and checking today’s material profile…');
 try{
  const pos=await getBrowserLocation();
  const analyticsResponse=await fetch('/api/analytics');if(!analyticsResponse.ok)throw new Error('Today’s analytics could not be loaded.');
  const analytics=await analyticsResponse.json(),materials=(analytics.materials||[]).map(x=>x.name);
  locatorPosition=pos;initRecyclingMap(pos.lat,pos.lon);
  $('locatorMaterialSummary').textContent=materials.length?'Materials found today: '+materials.join(' · '):'No material profile yet. Scan an e-waste item to personalise results.';
  if(!materials.length){
   $('mapStatus').textContent='Waiting for today’s scan data';
   showLocatorPlaces([],materials);
   setLocatorNotice('No e-waste material categories have been recorded today. The locator uses today’s analytics only; scan an item first, then refresh the locator.');
   return;
  }
  $('mapStatus').textContent='Searching public map data…';
  const elements=await fetchNearbyPlaces(pos.lat,pos.lon,materials);showLocatorPlaces(elements,materials);
  if(elements.length&&locatorMarkers){const bounds=locatorMarkers.getBounds();if(bounds.isValid())recyclingMap.fitBounds(bounds.pad(.18),{padding:[28,28],maxZoom:13,animate:true,duration:.8});}else recyclingMap.setView([pos.lat,pos.lon],12,{animate:true});
  setLocatorNotice(materials.length?'Nearby recycler candidates are listed alongside today’s detected material groups. Call ahead to confirm what they accept.':'Nearby recycling candidates are shown; scan an item first to add a material-specific profile.');
 }catch(e){locatorStarted=false;setLocatorNotice(e.message,true);$('mapStatus').textContent='Location or map search unavailable'}
}
$('locateMe')?.addEventListener('click',()=>{locatorStarted=false;openLocator()});
$('refreshLocator')?.addEventListener('click',()=>{locatorStarted=false;openLocator()});
fetch('/health').then(r=>r.json()).then(d=>{
 if(!d.chat){$('liveStatus').textContent='Camera preview is ready. Connect an AI provider key to enable AI conversation.';document.querySelector('.chat-top small').textContent='AI provider key required'}
 else{document.querySelector('.chat-top small').textContent=(d.ai_provider||'AI')+' · ready';if(d.groq)$('liveStatus').textContent='AI vision provider is configured.'}
 if(d.roboflow){if(d.damage_detection)$('liveStatus').textContent+=' Per-component damage YOLO models are configured; detections are experimental and need visual confirmation.';setInterval(trackFrame,2000)}
 else $('liveStatus').textContent+=' Live detection is unavailable until a valid inference provider is connected.';
 if(d.groq)fetch('/health/providers').then(r=>r.json()).then(p=>{const top=document.querySelector('.chat-top small');if(p.groq_key_valid&&p.groq_text_model_available&&p.groq_vision_model_available){top.textContent='Groq key valid · models available';$('liveStatus').textContent+=' Groq key and configured models are available; provider quotas can still rate-limit requests.'}else if(p.groq_key_valid){top.textContent='Groq key valid · model check needed'}else top.textContent='Groq key check failed · Gemini fallback'}).catch(()=>{});
}).catch(()=>{document.querySelector('.chat-top small').textContent='AI status unavailable'});
/* Subtle pointer-reactive 3D depth on interactive surfaces. */
(function(){
 const targets=document.querySelectorAll('.feature-card,.stats article,.brand-mark,.feature-icon,.assistant-avatar,.robot-head,.hero-visual,.impact-strip,.primary,.secondary,.upload-btn,.icon-btn,.send-btn,.voice-btn,.attach-btn,.nav');
 targets.forEach(el=>{el.classList.add('depth-ready');el.addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;const r=el.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;el.style.setProperty('--tilt-x',(-y*7).toFixed(2)+'deg');el.style.setProperty('--tilt-y',(x*8).toFixed(2)+'deg');el.style.setProperty('--depth-x',(x*3).toFixed(1)+'px');el.style.setProperty('--depth-y',(y*3).toFixed(1)+'px')});el.addEventListener('pointerleave',()=>{el.style.removeProperty('--tilt-x');el.style.removeProperty('--tilt-y');el.style.removeProperty('--depth-x');el.style.removeProperty('--depth-y')})});
})();

/* Interactive 3D sphere: drag to rotate while automatic motion continues. */
(()=>{const sphere=document.querySelector('.hero-sphere');if(!sphere)return;let down=false,lastX=0,lastY=0,rx=-8,ry=0;
 sphere.style.setProperty('--sphere-rx',rx+'deg');sphere.style.setProperty('--sphere-ry',ry+'deg');
 sphere.addEventListener('pointerdown',e=>{down=true;lastX=e.clientX;lastY=e.clientY;sphere.setPointerCapture(e.pointerId);sphere.classList.add('user-rotating')});
 sphere.addEventListener('pointermove',e=>{if(!down)return;ry+=(e.clientX-lastX)*.65;rx=Math.max(-70,Math.min(70,rx-(e.clientY-lastY)*.65));lastX=e.clientX;lastY=e.clientY;sphere.style.setProperty('--sphere-rx',rx+'deg');sphere.style.setProperty('--sphere-ry',ry+'deg')});
 const release=()=>{down=false;sphere.classList.remove('user-rotating')};sphere.addEventListener('pointerup',release);sphere.addEventListener('pointercancel',release);
})();

/* Named local conversation archive with rename-free automatic titles and delete controls. */
(()=>{
 const panel=document.querySelector('.chat-aside');if(!panel)return;
 const wrap=document.createElement('section');wrap.className='saved-conversations';
 const head=document.createElement('div');head.className='eyebrow';head.textContent='SAVED CONVERSATIONS';
 const list=document.createElement('div');list.id='savedConversationList';list.className='saved-conversation-list';wrap.append(head,list);panel.append(wrap);
 let sessions=[];try{sessions=JSON.parse(localStorage.getItem('ecycle-conversations')||'[]')}catch(e){sessions=[]}
 window.persistConversation=()=>{
  if(!Array.isArray(history)||!history.length)return;
  let id=window.currentConversationId;
  if(!id){id='chat-'+Date.now();window.currentConversationId=id}
  const first=history.find(x=>x.role==='user'&&x.content);
  const title=(first?.content||'New conversation').replace(/\s+/g,' ').slice(0,38);
  const entry={id,title,updatedAt:Date.now(),messages:history.slice(-60)};
  const index=sessions.findIndex(x=>x.id===id);if(index>=0)sessions[index]=entry;else sessions.unshift(entry);
  sessions=sessions.slice(0,40);localStorage.setItem('ecycle-conversations',JSON.stringify(sessions));draw();
 };
 function draw(){list.innerHTML='';if(!sessions.length){const p=document.createElement('p');p.textContent='Your chats are saved automatically here.';list.append(p);return}
  sessions.forEach(item=>{const row=document.createElement('div');row.className='saved-conversation-row';
   const open=document.createElement('button');open.type='button';open.className='saved-conversation-open';open.textContent=item.title||'Conversation';open.title='Open saved conversation';
   open.addEventListener('click',()=>{history.splice(0,history.length,...(item.messages||[]));window.currentConversationId=item.id;localStorage.setItem('ecycle-chat-history',JSON.stringify(history));const host=$('messages');host.innerHTML='';history.forEach(m=>addMessage(m.role,m.content));});
   const del=document.createElement('button');del.type='button';del.className='saved-conversation-delete';del.textContent='×';del.title='Delete conversation';del.setAttribute('aria-label','Delete '+(item.title||'conversation'));
   del.addEventListener('click',()=>{sessions=sessions.filter(x=>x.id!==item.id);localStorage.setItem('ecycle-conversations',JSON.stringify(sessions));if(window.currentConversationId===item.id){window.currentConversationId=null;history.length=0;localStorage.removeItem('ecycle-chat-history')}draw()});
   row.append(open,del);list.append(row);
  });
 }
 draw();
 $('clearChat')?.addEventListener('click',()=>{window.currentConversationId=null;draw()});
})();

(()=>{const radius=$('locatorRadius'),contrast=$('highContrast'),motion=$('reduceMotion'),announce=$('announceDetections');
 if(radius)radius.value=localStorage.getItem('ecycle-map-radius')||'15000';
 if(contrast){contrast.checked=localStorage.getItem('ecycle-high-contrast')==='true';document.body.classList.toggle('high-contrast',contrast.checked)}
 if(motion){motion.checked=localStorage.getItem('ecycle-reduce-motion')==='true';document.body.classList.toggle('reduce-motion',motion.checked)}
 if(announce)announce.checked=localStorage.getItem('ecycle-announce-detections')!=='false';
})();
