export function initCalls(client, getUser, getThread) {
  if (!client) return;
  const header = document.querySelector(".thread-header");
  const controls = document.createElement("div");
  controls.className = "call-buttons";
  const panel = document.createElement("section");
  panel.className = "call-panel"; panel.hidden = true;
  panel.setAttribute("aria-live","polite");
  document.body.append(panel);
  const local = document.createElement("video"), remote = document.createElement("video");
  local.autoplay = true; local.muted = true; local.playsInline = true;
  remote.autoplay = true; remote.playsInline = true; remote.controls = true;
  const title = document.createElement("p"), info = document.createElement("p");
  const actions = document.createElement("div");
  panel.append(title,remote,local,info,actions);
  let call = null, pc = null, stream = null, lastSignal = 0, busy = false, owner = null, offered = false;
  function button(label, fn) {
    const b = document.createElement("button"); b.type = "button"; b.textContent = label;
    b.addEventListener("click",fn); return b;
  }
  function cleanup() {
    if (pc) { pc.onconnectionstatechange = null; pc.close(); pc = null; }
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    local.srcObject = null; remote.srcObject = null; panel.hidden = true;
    call = null; lastSignal = 0; offered = false; owner = null;
  }
  async function state(value) {
    if (!call) return;
    const id = call.id;
    const {error} = await client.rpc("chat_call_state",{p_call:id,p_state:value});
    if (error) info.textContent = "Impossible de modifier l’appel.";
    if (call?.id === id) cleanup();
  }
  function render() {
    if (!call) return;
    panel.hidden = false; actions.replaceChildren();
    title.textContent = (call.mode === "video" ? "Appel vidéo" : "Appel audio") +
      (call.caller_id === owner ? " sortant" : " entrant");
    local.hidden = call.mode !== "video"; remote.hidden = call.mode !== "video";
    if (call.state === "ringing" && call.callee_id === owner) {
      info.textContent = "Invitation à un appel privé.";
      actions.append(button("Accepter",async () => {
        const {data,error} = await client.rpc("chat_call_state",{p_call:call.id,p_state:"accepted"});
        if (error || !data) { info.textContent = "Appel indisponible."; return; }
        call.state = "accepted"; render();
      }),button("Refuser",() => void state("declined")));
    } else {
      info.textContent = call.state === "ringing" ? "En attente de réponse…" : "Connexion…";
      if (call.state === "accepted") {
        actions.append(button("Micro : couper / activer",() => {
          if (stream) stream.getAudioTracks().forEach(t => t.enabled = !t.enabled);
        }));
        if (call.mode === "video") actions.append(button("Caméra : couper / activer",() => {
          if (stream) stream.getVideoTracks().forEach(t => t.enabled = !t.enabled);
        }));
      }
      actions.append(button("Raccrocher",() => void state("ended")));
    }
  }
  async function start(mode) {
    const user = getUser(), thread = getThread();
    if (!user || !thread || call) return;
    const {data:id,error} = await client.rpc("chat_call_start",{p_request:thread,p_mode:mode});
    if (error || !id) { alert("Impossible de lancer l’appel. Vérifie la configuration des appels."); return; }
    owner = user.id;
    call = {id,caller_id:user.id,mode,state:"ringing"}; render();
  }
  controls.append(button("Appel audio",() => void start("audio")),button("Appel vidéo",() => void start("video")));
  header.append(controls);
  async function signal(payload) {
    const {error} = await client.rpc("chat_call_signal",{p_call:call.id,p_payload:payload});
    if (error) throw error;
  }
  async function description() {
    const peer = pc;
    if (peer.iceGatheringState !== "complete") await new Promise(resolve => {
      const done = () => { if (peer.iceGatheringState === "complete") { clearTimeout(timer); peer.removeEventListener("icegatheringstatechange",done); resolve(); } };
      const timer = setTimeout(() => { peer.removeEventListener("icegatheringstatechange",done); resolve(); },6000);
      peer.addEventListener("icegatheringstatechange",done); done();
    });
    if (pc === peer && call) await signal({type:peer.localDescription.type,sdp:peer.localDescription.sdp});
  }
  async function connect() {
    const id = call.id;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Micro ou caméra indisponible.");
    const media = await navigator.mediaDevices.getUserMedia({audio:true,video:call.mode === "video"});
    if (call?.id !== id) { media.getTracks().forEach(t => t.stop()); return; }
    stream = media; local.srcObject = stream;
    pc = new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"}]});
    stream.getTracks().forEach(t => pc.addTrack(t,stream));
    pc.ontrack = e => { remote.srcObject = e.streams[0] || new MediaStream([e.track]); remote.play().catch(() => {}); };
    pc.onconnectionstatechange = () => {
      if (!pc) return;
      info.textContent = pc.connectionState === "connected" ? "Appel en cours" : "Connexion : " + pc.connectionState;
    };
    if (call.caller_id === owner) {
      offered = true;
      await pc.setLocalDescription(await pc.createOffer()); await description();
    }
  }
  async function tick() {
    if (busy) return;
    const user = getUser();
    if (!user) { if (call) cleanup(); return; }
    if (owner && owner !== user.id) cleanup();
    busy = true;
    try {
      if (!call) {
        const {data} = await client.from("chat_calls").select("*").eq("callee_id",user.id)
          .eq("state","ringing").gte("created_at",new Date(Date.now()-90000).toISOString())
          .order("created_at",{ascending:false}).limit(1);
        if (!data?.length) return;
        call = data[0]; owner = user.id; render();
      }
      const id = call.id;
      const {data,error} = await client.from("chat_calls").select("*").eq("id",id).maybeSingle();
      if (error || !data || call?.id !== id) return;
      if (["declined","ended"].includes(data.state) || (data.state === "ringing" && Date.now()-Date.parse(data.created_at)>90000)) { cleanup(); return; }
      if (data.state !== call.state) { call = data; render(); }
      if (call.state !== "accepted") return;
      if (!pc) await connect();
      if (!pc || call?.id !== id) return;
      const {data:signals,error:signalError} = await client.from("chat_call_signals").select("id,payload")
        .eq("call_id",id).neq("sender_id",user.id).gt("id",lastSignal).order("id");
      if (signalError) return;
      for (const row of signals || []) {
        if (!pc || call?.id !== id) break;
        const p = row.payload;
        if (p.type === "offer" && call.callee_id === owner) {
          await pc.setRemoteDescription(p);
          await pc.setLocalDescription(await pc.createAnswer()); await description();
        } else if (p.type === "answer" && offered) await pc.setRemoteDescription(p);
        lastSignal = row.id;
      }
    } catch (e) {
      if (call) {
        info.textContent = "Appel impossible : vérifie les autorisations du micro et de la caméra.";
        const id = call.id;
        await client.rpc("chat_call_state",{p_call:id,p_state:"ended"});
        cleanup();
        alert("Impossible de connecter l’appel. Vérifie les autorisations du navigateur.");
      }
    } finally { busy = false; }
  }
  setInterval(() => void tick(),2000);
  window.addEventListener("pagehide",() => {
    if (call) void client.rpc("chat_call_state",{p_call:call.id,p_state:"ended"});
    cleanup();
  });
}
