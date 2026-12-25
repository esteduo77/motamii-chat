export function mountGroupCalls(container, client, getUser, spaceId) {
  if (!client) return;
  const root = document.createElement("section");
  root.className = "call-panel";
  const status = document.createElement("p"), members = document.createElement("p"), videos = document.createElement("div"), actions = document.createElement("div");
  root.append(status,members,videos,actions); container.append(root);
  let callId = null, session = null, media = null, timer = null, busy = false, disposed = false;
  const peers = new Map();
  function btn(label,fn) {
    const b = document.createElement("button"); b.type="button"; b.textContent=label; b.onclick=fn; return b;
  }
  async function rpc(name,args) {
    const {data,error} = await client.rpc(name,args);
    if(error) throw error; return data;
  }
  function closePeer(id) {
    const p=peers.get(id); if(!p) return;
    p.pc.close(); p.video.remove(); peers.delete(id);
  }
  function stop() {
    clearInterval(timer); timer=null;
    for(const id of peers.keys()) closePeer(id);
    media?.getTracks().forEach(t=>t.stop()); media=null;
    videos.replaceChildren(); members.textContent="";
  }
  async function leave() {
    const id=callId, s=session; callId=null; session=null; stop();
    if(id) { try { await rpc("chat_group_leave",{p_call:id,p_session:s}); } catch {} }
    if(!disposed) await idle();
  }
  function controls() {
    actions.replaceChildren(
      btn("Micro : couper / activer",()=>media?.getAudioTracks().forEach(t=>t.enabled=!t.enabled)),
      btn("Caméra : couper / activer",()=>media?.getVideoTracks().forEach(t=>t.enabled=!t.enabled)),
      btn("Quitter l’appel",()=>void leave())
    );
  }
  async function idle() {
    if(disposed || callId) return;
    const {data,error}=await client.from("chat_group_calls").select("id,mode").eq("space_id",spaceId).eq("ended",false).maybeSingle();
    if(disposed || callId) return;
    status.textContent=error ? "Appels indisponibles : migration nécessaire." : data ? "Appel de groupe en cours ("+data.mode+")." : "Appel de groupe";
    actions.replaceChildren();
    if(data) actions.append(btn("Rejoindre",()=>void join(data.mode)));
    else if(!error) actions.append(btn("Lancer un appel audio",()=>void join("audio")),btn("Lancer un appel vidéo",()=>void join("video")));
  }
  async function join(mode) {
    if(callId || disposed) return;
    const user=getUser(); if(!user) return;
    actions.replaceChildren(); status.textContent="Connexion…";
    let acquired=null;
    try {
      // Existing call mode takes precedence; check before requesting media.
      const {data:existing,error}=await client.from("chat_group_calls").select("mode").eq("space_id",spaceId).eq("ended",false).maybeSingle();
      if(error) throw error;
      mode=existing?.mode || mode;
      acquired=await navigator.mediaDevices.getUserMedia({audio:true,video:mode==="video"});
      if(disposed) { acquired.getTracks().forEach(t=>t.stop()); return; }
      const s=crypto.randomUUID();
      const id=await rpc("chat_group_join",{p_space:spaceId,p_mode:mode,p_session:s});
      if(disposed) { acquired.getTracks().forEach(t=>t.stop()); await rpc("chat_group_leave",{p_call:id,p_session:s}); return; }
      callId=id; session=s; media=acquired;
      if(mode==="video") {
        const v=document.createElement("video"); v.autoplay=true; v.muted=true; v.playsInline=true; v.srcObject=media; v.width=160; videos.append(v);
      }
      controls(); status.textContent="Appel en cours";
      timer=setInterval(()=>void tick(),2000); void tick();
    } catch(e) {
      acquired?.getTracks().forEach(t=>t.stop());
      status.textContent="Impossible de rejoindre : appel complet ou autorisations indisponibles.";
      actions.replaceChildren(btn("Réessayer",()=>void idle()));
    }
  }
  async function send(peer,payload) {
    await rpc("chat_group_signal",{p_call:callId,p_session:session,p_target:peer.user,p_target_session:peer.session,p_payload:payload});
  }
  async function description(peer) {
    const pc=peer.pc;
    if(pc.iceGatheringState!=="complete") await new Promise(resolve=>{
      const done=()=>{if(pc.iceGatheringState==="complete"){clearTimeout(t);pc.removeEventListener("icegatheringstatechange",done);resolve();}};
      const t=setTimeout(()=>{pc.removeEventListener("icegatheringstatechange",done);resolve();},6000);
      pc.addEventListener("icegatheringstatechange",done); done();
    });
    if(callId && pc.localDescription) await send(peer,{type:pc.localDescription.type,sdp:pc.localDescription.sdp});
  }
  async function tick() {
    if(busy || !callId || disposed) return;
    busy=true;
    const id=callId, s=session, user=getUser();
    try {
      if(!user || !await rpc("chat_group_heartbeat",{p_call:id,p_session:s})) { await leave(); return; }
      const {data:rows,error}=await client.from("chat_group_participants").select("user_id,session_id,seen_at").eq("call_id",id).gte("seen_at",new Date(Date.now()-30000).toISOString());
      if(error) throw error;
      if(callId!==id || session!==s) return;
      members.textContent="Participants ("+rows.length+"/6) : "+rows.map(r=>r.user_id===user.id?"toi":r.user_id.slice(0,8)).join(", ");
      const others=rows.filter(r=>r.user_id!==user.id);
      for(const [key,p] of peers) if(!others.some(r=>r.user_id===key && r.session_id===p.session)) closePeer(key);
      for(const r of others) {
        if(peers.has(r.user_id)) continue;
        const pc=new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"}]});
        const v=document.createElement("video"); v.autoplay=true; v.playsInline=true; v.controls=true; v.width=180;
        videos.append(v);
        const peer={pc,video:v,user:r.user_id,session:r.session_id,last:0}; peers.set(r.user_id,peer);
        media.getTracks().forEach(t=>pc.addTrack(t,media));
        pc.ontrack=e=>{v.srcObject=e.streams[0] || new MediaStream([e.track]); v.play().catch(()=>{});};
        if(user.id<r.user_id) { await pc.setLocalDescription(await pc.createOffer()); await description(peer); }
      }
      const {data:signals,error:err}=await client.from("chat_group_signals").select("id,sender_id,sender_session,payload").eq("call_id",id).eq("target_id",user.id).eq("target_session",s).order("id");
      if(err) throw err;
      for(const row of signals || []) {
        const peer=peers.get(row.sender_id);
        if(!peer || peer.session!==row.sender_session || row.id<=peer.last) continue;
        const p=row.payload;
        if(p.type==="offer" && row.sender_id<user.id) {
          await peer.pc.setRemoteDescription(p); await peer.pc.setLocalDescription(await peer.pc.createAnswer()); await description(peer);
        } else if(p.type==="answer" && user.id<row.sender_id) await peer.pc.setRemoteDescription(p);
        peer.last=row.id;
      }
    } catch(e) { if(callId===id) status.textContent="Connexion de groupe instable."; }
    finally {busy=false;}
  }
  const observer=new MutationObserver(()=>{
    if(!root.isConnected) {disposed=true; observer.disconnect(); void leave();}
  });
  observer.observe(document.body,{childList:true,subtree:true});
  window.addEventListener("pagehide",()=>{disposed=true; observer.disconnect(); void leave();},{once:true});
  void idle();
  const refresh=setInterval(()=>{if(disposed) clearInterval(refresh); else if(!callId && !root.contains(document.activeElement)) void idle();},5000);
}
