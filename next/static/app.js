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
   ['ESTIMATED RECOVERY VALUE','₹'+Number(vr[0]).toLocaleString('en-IN')+'–₹'+Number(vr[1]).toLocaleString('en-IN'),'indicative material recovery value']];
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
function addMessage(role,text){const welcome=document.querySelector('.welcome');if(welcome)welcome.remove();const el=document.createElement('div');el.className='message '+role;el.textContent=text;$('messages').appendChild(el);$('messages').scrollTop=$('messages').scrollHeight;return el}
history.slice(-30).forEach(item=>{if(item&&['user','assistant'].includes(item.role)&&typeof item.content==='string')addMessage(item.role,item.content)});
function setRobot(text,speaking=false){$('robotSpeech').textContent=text;$('robotCompanion').classList.toggle('speaking',speaking)}
let currentAudio=null;
function detectVoiceLanguage(text,selected='Auto'){
 const map={'தமிழ்':'ta-IN','हिन्दी':'hi-IN','తెలుగు':'te-IN','ಕನ್ನಡ':'kn-IN','മലയാളം':'ml-IN','বাংলা':'bn-IN','मराठी':'mr-IN','English':'en-IN','Español':'es-ES','Français':'fr-FR','العربية':'ar-SA','中文':'zh-CN','日本語':'ja-JP'};
 if(selected!=='Auto')return map[selected]||'en-IN';
 const ranges=[['ta-IN',0x0B80,0x0BFF],['hi-IN',0x0900,0x097F],['te-IN',0x0C00,0x0C7F],['kn-IN',0x0C80,0x0CFF],['ml-IN',0x0D00,0x0D7F],['bn-IN',0x0980,0x09FF],['ar-SA',0x0600,0x06FF],['zh-CN',0x4E00,0x9FFF],['ja-JP',0x3040,0x30FF]];
 for(const ch of Array.from(text||'')){const cp=ch.codePointAt(0);for(const [locale,start,end] of ranges)if(cp>=start&&cp<=end)return locale;}
 const browser=(navigator.language||'en-IN').toLowerCase();
 return browser.startsWith('ta')?'ta-IN':browser.startsWith('hi')?'hi-IN':browser.startsWith('te')?'te-IN':browser.startsWith('kn')?'kn-IN':browser.startsWith('ml')?'ml-IN':browser.startsWith('bn')?'bn-IN':browser.startsWith('mr')?'mr-IN':browser.startsWith('es')?'es-ES':browser.startsWith('fr')?'fr-FR':browser.startsWith('ar')?'ar-SA':browser.startsWith('zh')?'zh-CN':browser.startsWith('ja')?'ja-JP':'en-IN';
}
function cleanSpeechText(value){return String(value||'').replace(/!\[([^\]]*)\]\([^)]+\)/g,'$1').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/https?:\/\/\S+/g,' ').replace(/^\s{0,3}#{1,6}\s*/gm,'').replace(/^\s*[-*+]\s+/gm,'').replace(/^\s*[-*_]{3,}\s*$/gm,' ').replace(/^\s*>\s?/gm,'').replace(/\\([*_\x60#])/g,'$1').replace(/\*{1,3}|_{1,3}|~~|\x60{1,3}/g,'').replace(/[>#|{}\[\]<>\\^~]/g,' ').replace(/&(?:nbsp|amp|lt|gt|quot);/gi,' ').replace(/\s+/g,' ').trim();}
function browserSpeak(text,lang){
 if(!('speechSynthesis'in window)||typeof SpeechSynthesisUtterance==='undefined')return false;
 const map={'தமிழ்':'ta-IN','हिन्दी':'hi-IN','తెలుగు':'te-IN','ಕನ್ನಡ':'kn-IN','മലയാളം':'ml-IN','বাংলা':'bn-IN','मराठी':'mr-IN','English':'en-IN','Español':'es-ES','Français':'fr-FR','العربية':'ar-SA','中文':'zh-CN','日本語':'ja-JP'};
 const target=map[lang]||detectVoiceLanguage(text,lang),u=new SpeechSynthesisUtterance(text);u.lang=target;u.rate=1.0;
 const voices=window.speechSynthesis.getVoices(),prefix=target.split('-')[0].toLowerCase(),v=voices.find(x=>x.lang.toLowerCase()===target.toLowerCase())||voices.find(x=>x.lang.toLowerCase().startsWith(prefix));
 if(!v)return false;
 u.voice=v;u.onstart=()=>setRobot(text,true);u.onend=()=>setRobot('E BOT · Voice reply complete');u.onerror=()=>setRobot('The '+target+' voice failed on this device.');
 window.speechSynthesis.resume();window.speechSynthesis.speak(u);return true;
}
async function speak(text){
 if(!speakReplies||!text)return;text=cleanSpeechText(text);if(!text)return;
 window.speechSynthesis?.cancel();if(currentAudio){currentAudio.pause();currentAudio=null}
 const selected=$('speechLanguage')?.value||'Follow reply',replyLang=$('language')?.value||'Auto',lang=selected==='Follow reply'?replyLang:selected;
 let speechText=text,cloudFailed=false;
 try{
  const r=await fetch('/api/speak',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,language:lang})});
  if(r.ok){
   const blob=await r.blob();
   if(blob.size){
    const url=URL.createObjectURL(blob);currentAudio=new Audio(url);
    currentAudio.onplay=()=>setRobot('Speaking in '+(lang==='Auto'?'the detected reply language':lang),true);
    currentAudio.onended=()=>{setRobot('E BOT · Voice reply complete');URL.revokeObjectURL(url);currentAudio=null};
    try{await currentAudio.play();return}catch(playError){console.warn('Cloud audio playback was blocked:',playError.name);currentAudio=null;URL.revokeObjectURL(url);cloudFailed=true}
   }
  }else{
   const failure=await r.json().catch(()=>({}));
   if(failure.translation_required||failure.fallback==='unavailable'){setRobot(failure.error||'The selected-language voice is unavailable. No English voice was substituted.');return}
   if(failure.speech_text)speechText=cleanSpeechText(failure.speech_text);
   cloudFailed=true;
  }
 }catch(e){console.warn('Cloud voice request failed:',e.message);cloudFailed=true}
 const scriptRanges={'தமிழ்':/[\u0B80-\u0BFF]/,'हिन्दी':/[\u0900-\u097F]/,'తెలుగు':/[\u0C00-\u0C7F]/,'ಕನ್ನಡ':/[\u0C80-\u0CFF]/,'മലയാളം':/[\u0D00-\u0D7F]/,'বাংলা':/[\u0980-\u09FF]/,'मराठी':/[\u0900-\u097F]/,'العربية':/[\u0600-\u06FF]/,'中文':/[\u4E00-\u9FFF]/,'日本語':/[\u3040-\u30FF\u4E00-\u9FFF]/};
 const targetLang=lang==='Follow reply'?'Auto':lang;
 if(targetLang!=='Auto'&&targetLang!=='English'&&scriptRanges[targetLang]&&!scriptRanges[targetLang].test(speechText)){
  setRobot('The '+targetLang+' translation or voice service is unavailable. I did not substitute English speech.');return;
 }
 if(browserSpeak(speechText,targetLang))return;
 setRobot(cloudFailed?'Cloud voice failed and no matching installed device voice is available.':'No matching voice is installed on this device.');
}
const robotFace=$('robotCompanion');robotFace.addEventListener('pointermove',e=>{const r=robotFace.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;robotFace.querySelectorAll('.robot-eye i').forEach(p=>p.style.transform='translate('+Math.max(-4,Math.min(4,x*9))+'px,'+Math.max(-3,Math.min(3,y*7))+'px)')});robotFace.addEventListener('pointerleave',()=>robotFace.querySelectorAll('.robot-eye i').forEach(p=>p.style.transform='translate(0,0)'));
const robotGestures=['gesture-wave','gesture-thumb','gesture-point','gesture-nod','gesture-shake'];let gestureIndex=0;setInterval(()=>{const robot=$('robotCompanion');robotGestures.forEach(x=>robot.classList.remove(x));const gesture=robotGestures[gestureIndex++%robotGestures.length];robot.classList.add(gesture);setTimeout(()=>robot.classList.remove(gesture),1300)},6500);
$('robotCompanion').addEventListener('click',()=>{go('conversation');$('message').focus();setRobot('I am listening. What would you like to ask?');speak('Hello! I am E BOT, Ewaste Based Object Technology. Ask me anything.')});$('robotCompanion').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('robotCompanion').click()}});
$('speakToggle').addEventListener('click',()=>{speakReplies=!speakReplies;$('speakToggle').style.color=speakReplies?'#ff83ce':'#9eacc3';if(!speakReplies)window.speechSynthesis?.cancel()});
$('languageTop').addEventListener('click',()=>{go('conversation');$('language').focus()});

document.querySelectorAll('.suggestions button').forEach(b=>b.addEventListener('click',()=>{$('message').value=b.textContent;$('message').focus()}));
$('chatForm').addEventListener('submit',async e=>{e.preventDefault();const message=$('message').value.trim();if(!message)return;addMessage('user',message);$('message').value='';const pending=addMessage('assistant','Thinking…');pending.style.opacity='.65';const payload={message,language:$('language').value,history:history.slice(-14),camera_context:lastDetection?JSON.stringify(lastDetection):''};if(selectedImage){payload.image_data=await (async file=>{const bmp=await createImageBitmap(file);const scale=Math.min(1,1200/Math.max(bmp.width,bmp.height));const c=document.createElement('canvas');c.width=Math.round(bmp.width*scale);c.height=Math.round(bmp.height*scale);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.78)})(selectedImage)}else if(lastCameraImage){payload.image_data=lastCameraImage}history.push({role:'user',content:message});localStorage.setItem('ecycle-chat-history',JSON.stringify(history.slice(-30)));try{const r=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const raw=await r.text();let data={};try{data=raw?JSON.parse(raw):{}}catch(parseError){data={error:'The server returned an unreadable response. Please retry; your message is safe.'}}pending.remove();if(!r.ok)throw new Error(data.error||('Assistant request failed (HTTP '+r.status+').'));if(!data.reply)throw new Error(data.error||'The assistant returned an empty response. Please retry.');addMessage('assistant',data.reply);history.push({role:'assistant',content:data.reply});localStorage.setItem('ecycle-chat-history',JSON.stringify(history.slice(-30)));speak(data.reply);setRobot(data.reply)}catch(err){pending.remove();addMessage('error',err.message);setRobot('I could not connect just now. Please try again.')}});
$('message').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('chatForm').requestSubmit()}});
$('attach').addEventListener('click',()=>$('chatImage').click());$('chatImage').addEventListener('change',()=>{selectedImage=$('chatImage').files[0]||null;$('imageChip').hidden=!selectedImage;$('imageChip').innerHTML='';if(selectedImage){const im=document.createElement('img');im.src=URL.createObjectURL(selectedImage);im.alt='Selected image preview';im.style.cssText='width:58px;height:58px;object-fit:cover;border-radius:9px;vertical-align:middle;margin-right:10px';const name=document.createElement('span');name.textContent=selectedImage.name;const rm=document.createElement('button');rm.type='button';rm.textContent='×';rm.title='Remove image';rm.style.cssText='margin-left:12px;border:0;border-radius:50%;width:25px;height:25px;background:#3b263d;color:#fff;cursor:pointer';rm.onclick=()=>{$('chatImage').value='';selectedImage=null;$('imageChip').hidden=true};$('imageChip').append(im,name,rm)}});
$('voice').addEventListener('click',()=>{
 const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!SR){addMessage('error','Speech-to-text is not available in this browser. Use the latest Chrome or Edge and allow microphone access.');return}
 if(recognition){try{recognition.stop()}catch(e){}recognition=null;$('voice').classList.remove('listening');$('voice').textContent='🎙';setRobot('Voice input stopped.');return}
 recognition=new SR();recognition.lang=detectVoiceLanguage('', $('language').value);recognition.interimResults=true;recognition.continuous=false;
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
  const damage=read(chunk,/(?:VISIBLE DAMAGE|DAMAGE OBSERVED|DAMAGE)\s*[:—-]\s*([^\n]+)/i,'No visible damage confirmed in this image; a close-up check is recommended.');
  const location=read(chunk,/(?:DAMAGE LOCATION|LOCATION OF DAMAGE|DAMAGED AREA)\s*[:—-]\s*([^\n]+)/i,'No damaged pixel region identified in this frame.');
  field(grid,'DAMAGE & LOCATION',damage+' · '+location);
  field(grid,'RECOVERY',read(chunk,/(?:CONDITION \/ ROUTE|RECOVERY DECISION|RECOVERABILITY|ROUTE)\s*[:—-]\s*([^\n]+)/i,'Recyclable pending physical and safety inspection.'));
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
let trackingBusy=false,lastLiveReviewSignature='',lastLiveReviewAt=0,liveReviewBusy=false,lastResultRenderedAt=0;
function renderStableLiveResult(data,force=false){const now=Date.now();if(!force&&now-lastResultRenderedAt<10000)return false;renderResult(data);lastResultRenderedAt=now;return true;}
function localYoloValueFallback(predictions){
 if(!Array.isArray(predictions)||!predictions.length)return 'No e-waste detected yet. Frame the electronic item closer.';
 const groups=[[/wire|cable|cord/i,'Wire / cable','₹100–₹800','₹10–₹250'],[/pcb|circuit|motherboard/i,'PCB / circuit board','₹300–₹12,000','₹20–₹1,500'],[/chip|ic|processor|cpu/i,'IC / chip / processor','₹100–₹30,000','₹0–₹3,000'],[/ram|memory/i,'RAM module','₹500–₹8,000','₹50–₹2,500'],[/battery|cell/i,'Battery / cell','₹100–₹5,000','₹0–₹500'],[/charger|adapter|power supply/i,'Charger / adapter','₹300–₹3,000','₹20–₹600'],[/phone|mobile/i,'Mobile phone','₹4,000–₹1,00,000','₹100–₹20,000'],[/laptop|notebook/i,'Laptop','₹20,000–₹2,00,000','₹300–₹35,000'],[/screen|monitor|display/i,'Screen or display','₹1,000–₹30,000','₹0–₹4,000'],[/fan|motor/i,'Motor or fan','₹300–₹8,000','₹20–₹1,500'],[/connector|plug|socket/i,'Connector or plug','₹20–₹800','₹0–₹100'],[/keyboard|mouse/i,'Keyboard / mouse','₹200–₹5,000','₹10–₹500'],[/router|network switch|modem/i,'Router / network switch','₹500–₹10,000','₹20–₹1,000'],[/printer|scanner/i,'Printer / scanner','₹2,000–₹40,000','₹50–₹3,000'],[/speaker|headphone|earphone|headset/i,'Speaker / headphones','₹200–₹15,000','₹10–₹1,500'],[/camera|webcam/i,'Camera','₹1,000–₹50,000','₹50–₹5,000'],[/remote/i,'Remote control','₹100–₹2,000','₹10–₹200'],[/ups|inverter/i,'UPS / inverter','₹2,000–₹30,000','₹100–₹5,000'],[/bulb|lamp|cfl/i,'Bulb / lamp','₹50–₹1,000','₹0–₹100'],[/tv|television/i,'Television','₹5,000–₹1,00,000','₹200–₹8,000'],[/refrigerator|fridge/i,'Refrigerator','₹10,000–₹80,000','₹500–₹8,000'],[/capacitor|resistor|component/i,'Electronic component','₹1–₹500','₹0–₹50']];
 return predictions.slice(0,20).map((p,i)=>{const n=String(p.name||'electronic item'),g=groups.find(x=>x[0].test(n)),label=g?g[1]:n,before=g?g[2]:'₹100–₹10,000',after=g?g[3]:'₹0–₹2,000';return (i+1)+'. OBJECT: '+label+' (YOLO confidence '+Math.round((Number(p.confidence)||0)*100)+'%).\nDESCRIPTION: E-waste category from specialist YOLO.\nVISIBLE DAMAGE: No visible damage confirmed in this frame; close-up inspection is recommended.\nDAMAGE LOCATION: No damage bounding box was returned in this frame.\nVISUAL CONDITION: Not function-tested.\nRECOVERY DECISION: Recyclable pending checks; reuse needs safety testing.\nBEFORE DAMAGE VALUE: '+before+' indicative intact-category estimate.\nAFTER DAMAGE VALUE: '+after+' indicative current-condition estimate.'}).join('\n\n');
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
  requestLiveReview(blob,d,signature);
 }catch(e){$('detectState').textContent='TRACKING ERROR';$('cameraOverlay').textContent='TRACKING INTERRUPTED';$('liveStatus').textContent='Live tracking request failed: '+(e?.message||'network or server error')+'. Check the connection and try again.'}
 finally{trackingBusy=false;$('video').parentElement.classList.remove('scanning')}
}
const savedLanguage=localStorage.getItem('ecycle-language')||'Auto';const savedSpeechLanguage=localStorage.getItem('ecycle-speech-language')||'Follow reply';const savedSpeak=localStorage.getItem('ecycle-speak')!=='false';speakReplies=savedSpeak;if($('language'))$('language').value=savedLanguage;if($('defaultLanguage'))$('defaultLanguage').value=savedLanguage;if($('speechLanguage'))$('speechLanguage').value=savedSpeechLanguage;if($('inspectionLanguage'))$('inspectionLanguage').value=localStorage.getItem('ecycle-inspection-language')||'English';if($('defaultSpeechLanguage'))$('defaultSpeechLanguage').value=savedSpeechLanguage;if($('settingsSpeak'))$('settingsSpeak').checked=savedSpeak;
$('saveSettings').addEventListener('click',()=>{const language=$('defaultLanguage').value;const speechLanguage=$('defaultSpeechLanguage').value;localStorage.setItem('ecycle-language',language);localStorage.setItem('ecycle-speech-language',speechLanguage);localStorage.setItem('ecycle-speak',String($('settingsSpeak').checked));$('language').value=language;$('speechLanguage').value=speechLanguage;speakReplies=$('settingsSpeak').checked;$('settingsSaved').textContent='Preferences saved on this device.'});
$('clearChat').addEventListener('click',()=>{history.length=0;localStorage.removeItem('ecycle-chat-history');$('messages').innerHTML='';const w=document.createElement('div');w.className='welcome';const mark=document.createElement('div');mark.className='welcome-mark';mark.textContent='✦';const title=document.createElement('h2');title.textContent='What would you like to explore?';const desc=document.createElement('p');desc.textContent="I'm here for your questions, ideas, and e-waste analysis.";const picks=document.createElement('div');picks.className='suggestions';['How does e-waste recycling work?','Explain the components in a laptop.','Help me understand YOLO tracking.'].forEach(label=>{const b=document.createElement('button');b.textContent=label;b.onclick=()=>{$('message').value=label;$('message').focus()};picks.append(b)});w.append(mark,title,desc,picks);$('messages').append(w);setRobot('A fresh conversation. What shall we explore?')});
$('refreshHistory').addEventListener('click',loadScanHistory);
$('inspectionLanguage')?.addEventListener('change',async e=>{const language=e.target.value;localStorage.setItem('ecycle-inspection-language',language);lastLiveReviewAt=0;lastLiveReviewSignature='';if(!lastDetection)return;const original=lastDetection.component_insights||localYoloValueFallback(lastDetection.predictions||[]);const names=(lastDetection.general_predictions||[]).map(p=>p.name||'Common object');setRobot('Translating inspection details…');try{const r=await fetch('/api/translate-report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({report:original,language,object_names:names})});const data=await r.json();if(!r.ok)throw new Error(data.error||'Translation unavailable');lastDetection.component_insights=data.report;if(Array.isArray(data.object_names))lastDetection.general_predictions.forEach((p,i)=>{p.display_name=data.object_names[i]||p.name});renderStableLiveResult(lastDetection,true);setRobot('Inspection details translated.');}catch(err){renderStableLiveResult(lastDetection,true);setRobot('Translation unavailable; original results are preserved. '+err.message);}});
$('settingsSpeak').addEventListener('change',e=>{speakReplies=e.target.checked});
fetch('/health/tts').then(r=>r.json()).then(v=>{if(v.ok){$('liveStatus').textContent+=' Tamil cloud voice synthesis endpoint passed its server-side audio test.'}else{$('liveStatus').textContent+=' Tamil cloud voice endpoint is currently unavailable; speech will not be silently replaced with English.'}}).catch(()=>{});
fetch('/health').then(r=>r.json()).then(d=>{if(!d.chat){$('liveStatus').textContent='Camera preview is ready. Add a Groq or Gemini provider key to enable AI conversation.';document.querySelector('.chat-top small').textContent='AI provider key required'}else{document.querySelector('.chat-top small').textContent=(d.ai_provider||'AI')+' · configured';if(d.groq)$('liveStatus').textContent='Groq AI is configured for chat and vision.'}if(d.roboflow){if(d.damage_detection)$('liveStatus').textContent+=' Per-component damage YOLO models are configured; detections are experimental and need visual confirmation.';setInterval(trackFrame,2000)}else $('liveStatus').textContent+=' Add ROBOFLOW_API_KEY in Render to activate live object and damage detection.';if(d.groq)fetch('/health/providers').then(r=>r.json()).then(p=>{const top=document.querySelector('.chat-top small');if(p.groq_key_valid&&p.groq_text_model_available&&p.groq_vision_model_available){top.textContent='Groq key valid · models available';$('liveStatus').textContent+=' Groq key and configured models are available; provider quotas can still rate-limit requests.'}else if(p.groq_key_valid){top.textContent='Groq key valid · model check needed';$('liveStatus').textContent+=' Groq key is valid, but one or both configured model IDs are unavailable; Gemini remains the fallback.'}else{top.textContent='Groq key check failed · Gemini fallback';$('liveStatus').textContent+=' Groq key validation failed or the validation network is unavailable; Gemini fallback remains configured.'}}).catch(()=>{document.querySelector('.chat-top small').textContent='Groq configured · validation unavailable'})}).catch(()=>{});

/* Subtle pointer-reactive 3D depth on interactive surfaces. */
(function(){
 const targets=document.querySelectorAll('.feature-card,.stats article,.brand-mark,.feature-icon,.assistant-avatar,.robot-head,.hero-visual,.impact-strip,.primary,.secondary,.upload-btn,.icon-btn,.send-btn,.voice-btn,.attach-btn,.nav');
 targets.forEach(el=>{el.classList.add('depth-ready');el.addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;const r=el.getBoundingClientRect(),x=(e.clientX-r.left)/r.width-.5,y=(e.clientY-r.top)/r.height-.5;el.style.setProperty('--tilt-x',(-y*7).toFixed(2)+'deg');el.style.setProperty('--tilt-y',(x*8).toFixed(2)+'deg');el.style.setProperty('--depth-x',(x*3).toFixed(1)+'px');el.style.setProperty('--depth-y',(y*3).toFixed(1)+'px')});el.addEventListener('pointerleave',()=>{el.style.removeProperty('--tilt-x');el.style.removeProperty('--tilt-y');el.style.removeProperty('--depth-x');el.style.removeProperty('--depth-y')})});
})();
