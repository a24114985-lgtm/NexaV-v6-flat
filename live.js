'use strict';
const WS_BASE='wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.';
const WORKLET="class C extends AudioWorkletProcessor{constructor(){super();this.b=[];this.n=0}process(i){const c=i[0][0];if(c){this.b.push(c.slice());this.n+=c.length;if(this.n>=2048){const o=new Float32Array(this.n);let p=0;for(const x of this.b){o.set(x,p);p+=x.length}this.port.postMessage(o,[o.buffer]);this.b=[];this.n=0}}return true}}registerProcessor('cap',C)";
function pcm16(f,from){const r=from/16000,n=Math.floor(f.length/r),o=new Int16Array(n);for(let i=0;i<n;i++){const a=Math.floor(i*r),z=Math.max(a+1,Math.floor((i+1)*r));let s=0;for(let j=a;j<z;j++)s+=f[j]||0;s/=z-a;o[i]=Math.max(-1,Math.min(1,s))*32767}return new Uint8Array(o.buffer)}
function toB64(u){let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode(...u.subarray(i,i+8192));return btoa(s)}

const Agent={on:false,ready:false,level:0,state:'idle',ui:()=>{},
 async start(opt={}){
  if(this.on)return;
  const guest=GUEST;
  let route=null;
  if(!guest){const key=findKey();if(!key){toast(S.keys.length?'No usable key for this agent. Check the Keys screen.':'Add an API key first');return false}route={key,mi:0}}
  Object.assign(this,{noWeb:false,on:true,ready:false,opt,route,handle:null,retries:0,muted:false,call:Object.assign(newCall(),{agent:guest?guest.b.name:S.biz.name}),sources:new Set(),playAt:0,gen:(this.gen||0)+1});
  this.set('connecting');
  try{
   const AC=window.AudioContext||window.webkitAudioContext;
   this.ctx=new AC();await this.ctx.resume();
   this.out=this.ctx.createGain();this.an=this.ctx.createAnalyser();this.an.fftSize=256;this.out.connect(this.an);this.an.connect(this.ctx.destination);
   if(!opt.preview){
    if(native)native.startCall();
    this.mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}});
    await this.capture();
    try{if(S.keepAwake&&navigator.wakeLock)this.lock=await navigator.wakeLock.request('screen')}catch(e){}
   }
  }catch(e){toast('Could not open the microphone: '+e.message);this.stop();return false}
  if(!this.on)return false;
  if(guest&&guest.pub){const g=this.gen;try{await this.session()}catch(e){toast(e.message);this.stop();return false}if(g!==this.gen||!this.on)return false}
  this.connect();return true},
 async session(failed,reason){const r=await fetch(trimUrl(GUEST.s)+'/session/'+encodeURIComponent(GUEST.id),{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify({failed,reason})});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'The agent is unavailable');GUEST.t=j.token;GUEST.m=j.model.replace('models/','');GUEST.sid=j.sid;this.tokens=0},
 async capture(){
  const src=this.ctx.createMediaStreamSource(this.mic),mute=this.ctx.createGain();mute.gain.value=0;mute.connect(this.ctx.destination);
  const send=f=>{let s=0;for(const x of f)s+=x*x;this.micLevel=Math.sqrt(s/f.length);
   if(this.ready&&!this.muted)this.tx({realtimeInput:{audio:{data:toB64(pcm16(f,this.ctx.sampleRate)),mimeType:'audio/pcm;rate=16000'}}})};
  try{const u=URL.createObjectURL(new Blob([WORKLET],{type:'text/javascript'}));await this.ctx.audioWorklet.addModule(u);
   this.node=new AudioWorkletNode(this.ctx,'cap');this.node.port.onmessage=e=>send(e.data)}
  catch(e){this.node=this.ctx.createScriptProcessor(2048,1,1);this.node.onaudioprocess=e=>send(e.inputBuffer.getChannelData(0))}
  src.connect(this.node);this.node.connect(mute)},
 connect(){
  const g=GUEST,model=g?g.m:S.models.filter(Boolean)[this.route.mi]||S.models[0];
  const url=g?WS_BASE+'BidiGenerateContentConstrained?access_token='+encodeURIComponent(g.t):WS_BASE+'BidiGenerateContent?key='+encodeURIComponent(this.route.key.key);
  const ws=new WebSocket(url);this.ws=ws;this.ready=false;this.model=model;this.lastTotal=0;
  const timer=setTimeout(()=>{if(!this.ready)ws.close()},15000);
  ws.onopen=()=>this.tx({setup:g&&g.pub?{model:'models/'+model}:buildSetup(model,g?g.b:this.noWeb?{...S.biz,web:false}:S.biz,g?g.v:S.voice,this.handle)});
  ws.onmessage=async e=>{if(ws!==this.ws)return;let m;try{m=JSON.parse(typeof e.data==='string'?e.data:await e.data.text())}catch(x){return}
   if(m.setupComplete){clearTimeout(timer)}this.receive(m)};
  ws.onclose=e=>{clearTimeout(timer);if(ws!==this.ws||!this.on)return;this.ready=false;this.failed(e.reason||('code '+e.code))}},
 failed(reason){
  if(!GUEST&&S.biz.type==='assistant'&&S.biz.web&&!this.since&&!this.noWeb&&errorKind(reason)!=='bad'){this.noWeb=true;toast('Google Search is not available on this key or model. Using free research sources.');return this.connect()}
  if(GUEST&&GUEST.pub){if(errorKind(reason)==='limit'&&!this.ready&&!this.retried){this.retried=true;return this.session(GUEST.sid,reason).then(()=>this.on&&this.connect(),e=>{toast(e.message);this.stop()})}toast('The call ended. '+(this.since?'':reason));return this.stop()}
  if(this.reconnecting){this.reconnecting=false;return this.connect()}
  if(GUEST){toast('This test link has expired or was already used. '+reason);return this.stop()}
  const kind=errorKind(reason);
  if(kind==='net'){if(++this.retries>6){alertUser('Could not connect: '+reason);return this.stop()}
   this.set('reconnecting');const gen=this.gen;return setTimeout(()=>{if(this.on&&gen===this.gen)this.connect()},Math.min(1000*2**this.retries,15000))}
  const n=nextRoute(this.route,kind);
  if(!n){alertUser(kind==='limit'?'Quota reached. Add a paid backup key, choose another key on the Keys screen, or wait for the reset.':'Agent stopped: '+reason);return this.stop()}
  if(n.key!==this.route.key)alertUser('Switched to key "'+n.key.label+'"');else toast('Trying the next model');
  if(n.sameKeyModel)n.key.status='ok';
  this.route=n;this.handle=null;this.set('reconnecting');this.connect()},
 tx(o){if(this.ws&&this.ws.readyState===1)this.ws.send(JSON.stringify(o))},
 async receive(m){
  if(m.setupComplete){this.ready=true;this.retries=0;if(this.route){const k=usage(this.route.key);k.status='ok';k.sessions++;save()}
   this.set('listening');if(!this.since){this.since=Date.now();fx('start')}
   if(!this.greeted){this.greeted=true;this.tx({realtimeInput:{text:this.opt.preview?'Introduce yourself in one short sentence.':'(The call is connected. Greet the caller.)'}})}}
  if(m.usageMetadata)this.tokens=Math.max(this.tokens||0,0)+(m.usageMetadata.totalTokenCount||0);
  if(m.usageMetadata&&this.route){addTokens(this.route.key,m.usageMetadata.totalTokenCount||0)}
  if(m.sessionResumptionUpdate&&m.sessionResumptionUpdate.resumable)this.handle=m.sessionResumptionUpdate.newHandle;
  if(m.goAway&&this.handle&&!GUEST){this.reconnecting=true;this.ws.close()}
  const c=m.serverContent;
  if(c){if(c.interrupted)this.flush();
   if(c.inputTranscription)this.line(true,c.inputTranscription.text);
   if(c.outputTranscription)this.line(false,c.outputTranscription.text);
   for(const p of (c.modelTurn&&c.modelTurn.parts)||[])if(p.inlineData)this.play(p.inlineData.data);
   if(c.turnComplete){this.turnDone=true;if(this.opt.preview||this.ending)this.finishAfterAudio()}}
  if(m.toolCall){const res=[];for(const f of m.toolCall.functionCalls||[]){res.push({id:f.id,name:f.name,response:await runTool(f.name,f.args,this.call)});
    if(f.name==='end_call'){this.ending=true;setTimeout(()=>this.ending&&this.finishAfterAudio(),6000)}}
   this.tx({toolResponse:{functionResponses:res}})}},
 finishAfterAudio(){const gen=this.gen,wait=Math.max(0,(this.playAt-this.ctx.currentTime)*1000)+700;setTimeout(()=>{if(gen===this.gen)this.stop()},wait)},
 line(u,t){if(!t)return;const L=this.call.lines,l=L[L.length-1];if(l&&l.u===u&&!this.turnDone)l.t+=t;else L.push({u,t});this.turnDone=false;this.ui('line')},
 play(data){const bin=atob(data),n=bin.length>>1,buf=this.ctx.createBuffer(1,Math.max(n,1),24000),ch=buf.getChannelData(0);
  for(let i=0;i<n;i++){let v=bin.charCodeAt(2*i)|(bin.charCodeAt(2*i+1)<<8);if(v>32767)v-=65536;ch[i]=v/32768}
  const s=this.ctx.createBufferSource();s.buffer=buf;const rate=(GUEST?GUEST.v:S.voice).rate||1;s.playbackRate.value=rate;s.connect(this.out);
  this.playAt=Math.max(this.playAt,this.ctx.currentTime+.05);s.start(this.playAt);this.playAt+=buf.duration/rate;this.sources.add(s);this.set('speaking');
  s.onended=()=>{this.sources.delete(s);if(!this.sources.size&&this.on)this.set('listening')}},
 flush(){for(const s of this.sources){try{s.stop()}catch(e){}}this.sources.clear();this.playAt=0},
 getLevel(){if(!this.on||!this.an)return 0;if(this.state==='speaking'){const d=new Uint8Array(this.an.fftSize);this.an.getByteTimeDomainData(d);let s=0;for(const x of d)s+=((x-128)/128)**2;return Math.sqrt(s/d.length)}return this.muted?0:this.micLevel||0},
 set(s){this.state=s;this.ui('state')},
 stop(){
  if(!this.on)return;this.on=false;this.ready=false;this.greeted=false;this.retried=false;
  if(GUEST&&GUEST.pub&&GUEST.sid){cloudPost('/report/'+GUEST.sid,{tokens:this.tokens||0,call:{...this.call,secs:Math.round((Date.now()-this.call.at)/1000),lines:this.call.lines.slice(-80)}});GUEST.sid=''}this.tokens=0;if(this.since)fx('end');this.since=0;this.ending=false;this.reconnecting=false;
  const call=this.call,preview=this.opt.preview;
  if(this.ws){this.ws.onclose=null;this.ws.close();this.ws=null}
  this.flush();if(this.mic)this.mic.getTracks().forEach(t=>t.stop());this.mic=null;
  if(this.node){this.node.disconnect();this.node=null}if(this.ctx){this.ctx.close();this.ctx=null;this.an=null}
  if(this.lock){this.lock.release().catch(()=>{});this.lock=null}
  if(native)native.stopCall();
  call.secs=Math.round((Date.now()-call.at)/1000);
  const real=!preview&&(call.lines.some(l=>l.u)||call.name||call.phone||call.orders.length||call.messages.length);
  this.set('idle');if(real)this.ui('ended',call)}};
