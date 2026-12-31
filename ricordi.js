(()=>{
  "use strict";
  const config=window.CAPODANNO;
  const $=id=>document.getElementById(id);
  const el=id=>$("rm-"+id);
  const on=(id,fn)=>el(id).addEventListener("click",fn);
  const icons={
    close:'<path d="m6 6 12 12M18 6 6 18"/>',
    back:'<path d="m14 4-8 8 8 8M6 12h15"/>',
    next:'<path d="m10 4 8 8-8 8M3 12h15"/>',
    refresh:'<path d="M20 10a8 8 0 1 0-1.6 7M20 4v6h-6"/>',
    flip:'<path d="M21 10a9 9 0 0 0-16-3M21 4v6h-6M3 14a9 9 0 0 0 16 3M3 20v-6h6"/><circle cx="12" cy="12" r="2"/>',
    cam:'<path d="M3 7h4l2-3h6l2 3h4q1 0 1 1v11H2V8q0-1 1-1Z"/><circle cx="12" cy="12.8" r="4.3"/>'
  };
  function svg(name){return '<svg width="23" height="23" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.45" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[name]+'</svg>'}
  const text={
    prova_filtro:"Verifica la chiave OPENAI_API_KEY e l’accesso alla moderazione. Nessuna foto pubblicata.",
    prova_storage:"Il filtro risponde. Controlla il bucket privato ricordi-2027 e la cartella test.",
    servizio:"L’album non risponde. Riprova tra poco.",negato:"Riapri l’invito per accedere all’album.",
    scaduta:"Accesso scaduto. Chiudi l’album e accedi di nuovo.",assente:"Questa foto non è più disponibile.",
    formato:"Questo scatto non è utilizzabile. Riprova con una nuova foto.",
    filtro:"Il controllo automatico non è disponibile. La foto non è stata pubblicata. Riprova tra poco.",
    rifiutata:"Il filtro ha bloccato la foto. Prova con un altro scatto.",
    orario:"Le pubblicazioni sono chiuse o in pausa.",limite:"Hai pubblicato tutte e 5 le foto.",
    attendi:"Attendi qualche secondo e riprova.",archivio:"Foto nascosta. Verifica i file in Storage.",
    archivio_non_disponibile:"Salvataggio non riuscito. Riprova tra poco.",
    incerto:"Non ho ricevuto conferma. Riprova a pubblicare questo scatto o aggiorna l’album."
  };
  let auth,dlg,epoch=0,mode="",stream,camToken=0,front=false,preview=null,uploading=false,
      current=[],cursors=[null],position=0,scrollAt=0,timer,refreshAt,serverOffset=0,frame=0;
  let state={},lastTotal=0,checking=false;
  const isStaff=()=>!!auth?.sessione;
  const clock=new Intl.DateTimeFormat("it-IT",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Rome"});
  function stop(){
    ++camToken;
    stream?.getTracks().forEach(t=>t.stop());
    stream=null;
    if(el("video"))el("video").srcObject=null;
  }
  function cleanPreview(){
    if(preview)URL.revokeObjectURL(preview.url);
    preview=null;el("still")?.removeAttribute("src");
  }
  function hide(){
    epoch++;frame++;stop();clearInterval(timer);clearTimeout(refreshAt);
    cleanPreview();current=[];state={};uploading=false;mode="";
    if(dlg){
      dlg.close();el("grid").replaceChildren();el("image").removeAttribute("src");
    }
  }
  function clear(){
    hide();auth=null;
    if($("mem-entry"))$("mem-entry").hidden=true;
  }
  function guest(nome,cognome){
    clear();auth={nome:nome.trim(),cognome:cognome.trim()};
    $("mem-entry").hidden=false;
  }
  async function call(op,extra={}){
    const stamp=epoch,control=new AbortController();
    const timeout=setTimeout(()=>control.abort(),["prova","pubblica"].includes(op)?45000:14000);
    try{
      const resp=await fetch(config.url.replace(/\/+$/,"")+"/functions/v1/ricordi-2027",{
        method:"POST",headers:{apikey:config.publishableKey,"Content-Type":"application/json"},
        body:JSON.stringify({...auth,op,...extra}),cache:"no-store",credentials:"omit",
        referrerPolicy:"no-referrer",signal:control.signal,redirect:"error"
      });
      const result=await resp.json();
      if(stamp!==epoch)throw Error("scaduta");
      if(result.ora && op!=="stato"){
        state=result;serverOffset=Date.parse(result.ora)-Date.now();update();
      }
      if(!resp.ok || !["ok","gia"].includes(result.esito))throw Error(result.esito||"servizio");
      return result;
    }finally{clearTimeout(timeout)}
  }
  function message(e){return text[e.message]||text.servizio}
  function show(next){
    mode=next;
    for(const id of ["album","camera","review","viewer","help"])el(id).hidden=id!==next;
    dlg.scrollTop=next==="album"?scrollAt:0;
    if(next!=="camera")stop();
    if(next!=="viewer"){frame++;el("image").removeAttribute("src")}
  }
  function update(){
    if(!dlg?.open||!state.ora)return;
    const now=Date.now()+serverOffset;
    const late=now>=Date.parse(state.fine),early=now<Date.parse(state.inizio);
    const open=!late&&!early&&!state.pausa;
    const remaining=state.rimasti;
    el("shoot").disabled=!open||!remaining;
    el("shoot").hidden=late;
    el("count").hidden=late;
    el("hours").textContent=late?"Gli scatti sono terminati. Sfoglia i ricordi della notte.":
      early?"La fotocamera si apre il 31 dicembre alle 20:00.":
      state.pausa?"Le pubblicazioni sono in pausa.":
      !remaining?"Hai pubblicato tutte e 5 le foto.":"Puoi scattare fino alle 06:00 del 1° gennaio.";
    if(!isStaff()){
      el("count").querySelectorAll("i").forEach((item,i)=>item.classList.toggle("on",i<remaining));
      el("left").textContent=remaining+" di 5 disponibili";
      el("publish").disabled=uploading||!open||!remaining;
      if(!open&&!uploading&&["camera","review"].includes(mode)){
        cleanPreview();show("album");el("info").textContent=text.orario;
      }
    }else{
      el("pause").textContent=state.pausa?"Riprendi pubblicazioni":"Sospendi pubblicazioni";
      el("pause").disabled=late;
      if(state.bytes!=null)el("space").textContent="Foto e anteprime · "+(state.bytes/1e6).toFixed(1).replace(".",",")+" MB";
    }
  }
  function mount(){
    if(dlg)return;
    const style=document.createElement("link");
    style.rel="stylesheet";style.href="ricordi.css?v=27-1";
    dlg=document.createElement("dialog");dlg.id="ricordi";dlg.setAttribute("aria-label","Ricordi di una notte");
    dlg.innerHTML=`
      <section id="rm-album" class="rm-page">
        <div class="rm-nav">
          <button type="button" aria-label="Chiudi album" id="rm-close">${svg("close")}</button>
          <p class="rm-cap">Capodanno 2027</p>
          <button type="button" aria-label="Aggiorna album" id="rm-refresh">${svg("refresh")}</button>
        </div>
        <h2 class="rm-title">Ricordi di una notte</h2>
        <div class="rm-rule"><svg aria-hidden="true" width="36" height="18" viewBox="0 0 36 18" fill="currentColor">
          <path d="M18 0Q19 8 26 9Q19 10 18 18Q17 10 10 9Q17 8 18 0M3 6L6 9 3 12 0 9ZM33 6L36 9 33 12 30 9Z"/></svg></div>
        <div id="rm-guest" hidden>
          <button type="button" class="rm-cta" id="rm-shoot" disabled>${svg("cam")} Scatta una foto</button>
          <div class="rm-count" id="rm-count"><i></i><i></i><i></i><i></i><i></i><span id="rm-left"></span></div>
          <p id="rm-hours"></p>
        </div>
        <div id="rm-staff" hidden>
          <button class="rm-cta" id="rm-pause" type="button"></button>
          <p class="rm-note" id="rm-space"></p>
          <button type="button" class="rm-small" id="rm-test">Prova filtro e archivio</button>
          <p class="rm-note">Apri una foto per rimuoverla dall’album.</p>
        </div>
        <p id="rm-info" class="rm-alert" role="status"></p>
        <button id="rm-news" class="rm-small" type="button" hidden>Vedi i nuovi scatti</button>
        <p class="rm-cap" id="rm-tally"></p>
        <div id="rm-grid" class="rm-grid"></div>
        <p class="rm-empty" id="rm-empty" hidden></p>
        <div class="rm-pages" id="rm-pages" hidden>
          <button type="button" id="rm-prev" aria-label="Pagina precedente">${svg("back")}</button>
          <span id="rm-page"></span>
          <button type="button" id="rm-next" aria-label="Pagina successiva">${svg("next")}</button>
        </div>
        <p class="rm-note" id="rm-anon">Le foto sono visibili a chi apre un invito. Il nome di chi scatta resta nascosto.</p>
      </section>
      <section class="rm-screen" hidden id="rm-camera">
        <p class="rm-cap">Ricordi di una notte</p>
        <div id="rm-live"><video autoplay muted playsinline webkit-playsinline id="rm-video"></video></div>
        <div class="rm-controls">
          <button type="button" id="rm-cancel" aria-label="Torna all’album">${svg("close")}</button>
          <button type="button" id="rm-snap" aria-label="Scatta" disabled></button>
          <button type="button" id="rm-flip" aria-label="Cambia fotocamera">${svg("flip")}</button>
        </div>
        <p class="rm-note" id="rm-camera-msg" role="status"></p>
      </section>
      <section class="rm-screen" id="rm-review" hidden>
        <figure class="rm-result"><img id="rm-still" draggable="false" alt="Anteprima dello scatto"><figcaption>Capodanno 2027</figcaption></figure>
        <p class="rm-note">Prima della pubblicazione la foto passa dal filtro automatico di OpenAI. Il tuo nome non viene inviato al filtro.</p>
        <div class="rm-controls">
          <button type="button" id="rm-again">Scatta ancora</button>
          <button type="button" id="rm-publish" class="rm-cta">Pubblica</button>
        </div>
        <p class="rm-alert" role="status" id="rm-review-msg"></p>
        <button type="button" class="rm-small" id="rm-discard">Torna all’album</button>
      </section>
      <section class="rm-screen" id="rm-viewer" hidden>
        <div class="rm-nav"><button type="button" id="rm-return" aria-label="Chiudi foto">${svg("close")}</button>
        <p class="rm-cap">Capodanno 2027</p></div>
        <div class="rm-photo" id="rm-photo"><img draggable="false" id="rm-image" alt="Foto della serata" hidden><span id="rm-loading" role="status"></span></div>
        <div class="rm-controls"><button type="button" id="rm-before" aria-label="Foto precedente">${svg("back")}</button><span class="rm-time" id="rm-time"></span>
        <button type="button" id="rm-after" aria-label="Foto successiva">${svg("next")}</button></div>
        <button type="button" id="rm-remove" class="rm-small" hidden>Rimuovi foto</button>
      </section>
      <section class="rm-screen" hidden id="rm-help">
        <p class="rm-cap">Fotocamera</p>
        <div class="rm-fallback">Consenti al sito di usare la fotocamera. Se stai usando Instagram, apri il menu in alto e scegli di continuare in Safari o Chrome.</div>
        <p class="rm-note">Puoi anche copiare il link e riaprire l’invito nel browser del telefono.</p>
        <button type="button" id="rm-copy" class="rm-cta">Copia link</button>
        <button type="button" id="rm-exit-help" class="rm-small">Torna all’album</button>
      </section>`;
    dlg.style.visibility="hidden";
    style.onload=()=>{dlg.style.visibility=""};
    style.onerror=()=>{hide();dlg.remove();dlg=null;style.remove();alert("Non riesco ad aprire l’album. Riprova tra poco.")};
    document.body.append(dlg);document.head.append(style);
    dlg.addEventListener("cancel",e=>{e.preventDefault();if(!uploading)mode==="album"?hide():back()});
    dlg.addEventListener("contextmenu",e=>{if(e.target.closest(".rm-shot,.rm-photo,.rm-result"))e.preventDefault()});
    on("close",hide);
    on("refresh",()=>load(0));
    on("news",()=>load(0));
    on("prev",()=>load(cursors.length-2));
    on("next",()=>load(cursors.length));
    on("shoot",()=>{scrollAt=dlg.scrollTop;camera()});
    on("flip",()=>{front=!front;camera()});
    on("snap",capture);
    on("cancel",back);on("return",back);on("discard",back);on("exit-help",back);
    on("again",()=>{cleanPreview();camera()});
    on("publish",publish);
    on("test",async()=>{
      const stamp=epoch;
      el("test").disabled=true;
      el("info").textContent="Verifico il filtro e l’archivio con un disegno di prova…";
      try{
        await call("prova");
        if(stamp===epoch)el("info").textContent="Filtro e archivio funzionano. Nessuna foto pubblicata.";
      }catch(e){if(stamp===epoch)el("info").textContent=message(e)}
      finally{el("test").disabled=false}
    });
    on("before",()=>move(-1));on("after",()=>move(1));
    on("pause",async()=>{
      el("pause").disabled=true;
      try{await call("pausa",{pausa:!state.pausa});el("info").textContent=state.pausa?"Pubblicazioni sospese.":"Pubblicazioni riattivate."}
      catch(e){el("info").textContent=message(e)}finally{update()}
    });
    on("remove",async()=>{
      if(!isStaff()||!confirm("Rimuovere definitivamente questa foto dall’album?"))return;
      el("remove").disabled=true;
      try{await call("rimuovi",{foto:current[position].foto});await load(0,"Foto rimossa.")}
      catch(e){await load(0,message(e))}finally{el("remove").disabled=false}
    });
    on("copy",async()=>{
      const url=location.origin+location.pathname;
      try{await navigator.clipboard.writeText(url);el("copy").textContent="Link copiato"}
      catch{window.prompt("Copia il link",url)}
    });
    let x,y;
    el("photo").addEventListener("touchstart",e=>{x=e.touches[0].clientX;y=e.touches[0].clientY},{passive:true});
    el("photo").addEventListener("touchend",e=>{
      const dx=e.changedTouches[0].clientX-x,dy=e.changedTouches[0].clientY-y;
      if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy))move(dx<0?1:-1);
    },{passive:true});
  }

  function back(){
    if(uploading)return;
    cleanPreview();show("album");update();
    if(Date.now()>refreshAtTime && current.length)load(cursors.length-1);
  }
  let refreshAtTime=0;
  async function load(page=0,notice="",focus=null){
    if(!auth || !dlg?.open || page<0)return;
    const run=++epoch;
    clearTimeout(refreshAt);
    scrollAt=0;show("album");
    const cursor=page===0?null:(cursors[page]??current.at(-1)?.numero);
    el("info").textContent=notice;
    el("tally").textContent="Apro l’album…";
    el("empty").hidden=el("pages").hidden=el("news").hidden=true;
    el("grid").replaceChildren();
    el("refresh").disabled=true;
    el("shoot").disabled=true;
    try{
      const answer=await call("elenco",{prima:cursor});
      if(run!==epoch)return;
      if(!answer.foto.length&&page>0)return load(0,notice);
      cursors=cursors.slice(0,page);cursors.push(cursor);
      current=answer.foto;
      refreshAtTime=Date.now()+240000;
      el("guest").hidden=isStaff();el("staff").hidden=!isStaff();
      lastTotal=answer.totale;
      el("tally").textContent=answer.totale+(answer.totale===1?" fotografia":" fotografie");
      el("empty").hidden=current.length>0;
      el("empty").textContent=answer.fase==="chiuso"?"Nessuno scatto nell’album.":"Il primo ricordo della notte aspetta ancora di essere scattato.";
      current.forEach((f,i)=>{
        const btn=document.createElement("button"),img=new Image(),time=document.createElement("span");
        btn.type="button";btn.className="rm-shot";
        const hour=clock.format(new Date(f.istante));
        btn.setAttribute("aria-label","Apri foto delle "+hour);
        img.draggable=false;img.alt="";img.decoding="async";img.src=f.mini;
        img.onerror=()=>{img.alt="Apri foto"};
        time.textContent=hour;btn.append(img,time);
        btn.onclick=()=>{scrollAt=dlg.scrollTop;view(i)};
        el("grid").append(btn);
      });
      el("pages").hidden=page===0&&!answer.altre;
      el("prev").disabled=!page;el("next").disabled=!answer.altre;
      el("page").textContent="Pagina "+(page+1);
      if(focus!==null)view(focus<0?current.length-1:0);
      if(answer.fase==="attesa"){
        const wait=Math.max(1000,Date.parse(answer.inizio)-Date.parse(answer.ora)+600);
        refreshAt=setTimeout(()=>{if(mode==="album"&&dlg.open)load(0)},Math.min(wait,2147483000));
      }
    }catch(e){
      if(run!==epoch)return;
      el("info").textContent=message(e);el("tally").textContent="";el("grid").replaceChildren();
    }finally{if(run===epoch)el("refresh").disabled=false}
  }
  function move(dir){
    if(mode!=="viewer"||el("remove").disabled)return;
    const target=position+dir;
    if(target>=0&&target<current.length)view(target);
    else if((dir<0&&cursors.length>1)||(dir>0&&state.altre))load(cursors.length-1+dir,"",dir);
  }
  async function view(index){
    const stamp=++frame;
    position=index;const item=current[index];
    show("viewer");
    el("time").textContent=clock.format(new Date(item.istante));
    el("before").disabled=index===0&&cursors.length===1;
    el("after").disabled=index===current.length-1&&!state.altre;
    el("remove").hidden=!isStaff();el("image").hidden=true;
    el("loading").textContent="Apro la foto…";
    try{
      const result=await call("apri",{foto:item.foto});
      if(stamp!==frame)return;
      const image=el("image");
      image.onload=()=>{if(frame===stamp){image.hidden=false;el("loading").textContent=""}};
      image.onerror=()=>{if(frame===stamp)el("loading").textContent=text.assente};
      image.src=result.url;
    }catch(e){if(frame===stamp)el("loading").textContent=message(e)}
  }
  async function camera(){
    if(!auth||isStaff()||el("shoot").disabled)return back();
    stop();show("camera");
    const n=camToken;
    const video=el("video");
    el("camera-msg").textContent="Consenti l’accesso alla fotocamera.";
    el("snap").disabled=el("flip").disabled=true;
    const pending=setTimeout(()=>{if(n===camToken&&el("snap").disabled)show("help")},18000);
    try{
      const src=await navigator.mediaDevices.getUserMedia({video:{
        facingMode:{ideal:front?"user":"environment"},width:{ideal:1280},height:{ideal:1280}
      },audio:false});
      if(n!==camToken||document.hidden){src.getTracks().forEach(t=>t.stop());return}
      stream=src;video.srcObject=src;
      const side=src.getVideoTracks()[0].getSettings?.().facingMode;
      if(side)front=side==="user";
      video.classList.toggle("front",front);video.muted=true;
      await video.play();
      if(n!==camToken)return;
      el("camera-msg").textContent="Hai ancora "+state.rimasti+(state.rimasti===1?" foto disponibile.":" foto disponibili.");
      el("snap").disabled=el("flip").disabled=false;
    }catch{
      if(n===camToken)show("help");
    }finally{clearTimeout(pending)}
  }
  async function capture(){
    const video=el("video");
    if(!video.videoWidth||!stream||mode!=="camera")return;
    if(el("shoot").disabled)return back();
    el("snap").disabled=true;
    const w=video.videoWidth,h=video.videoHeight;
    const sw=Math.min(w,h*.75),sh=sw/.75;
    const canvas=document.createElement("canvas");
    canvas.width=Math.min(810,Math.floor(sw));canvas.height=Math.round(canvas.width/.75);
    const ctx=canvas.getContext("2d",{alpha:false});
    if(front){ctx.translate(canvas.width,0);ctx.scale(-1,1)}
    ctx.drawImage(video,(w-sw)/2,(h-sh)/2,sw,sh,0,0,canvas.width,canvas.height);
    stop();
    const stamp=camToken;
    const flash=document.createElement("div");flash.className="rm-flash";dlg.append(flash);setTimeout(()=>flash.remove(),440);
    let blob;
    for(const quality of [.84,.73,.60,.48]){
      blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",quality));
      if(blob?.size<=280000)break;
    }
    if(stamp!==camToken)return;
    if(!blob||blob.size>280000){back();el("info").textContent=text.formato;return}
    const reader=new FileReader();
    reader.onload=()=>{
      if(stamp!==camToken)return;
      preview={url:URL.createObjectURL(blob),jpeg:String(reader.result).split(",")[1],richiesta:crypto.randomUUID()};
      el("still").src=preview.url;
      el("review-msg").textContent="";el("publish").textContent="Pubblica";
      el("again").disabled=el("discard").disabled=false;
      show("review");update();
    };
    reader.onerror=()=>{if(stamp===camToken)back()};
    reader.readAsDataURL(blob);
  }
  async function publish(){
    if(uploading||!preview||el("publish").disabled)return;
    const run=epoch;
    uploading=true;
    el("publish").disabled=el("again").disabled=el("discard").disabled=true;
    el("publish").textContent="Verifica…";
    el("review-msg").textContent="Controllo lo scatto prima di pubblicarlo…";
    try{
      await call("pubblica",{jpeg:preview.jpeg,richiesta:preview.richiesta});
      if(run!==epoch)return;
      cleanPreview();uploading=false;await load(0,"La tua foto è nell’album.");
    }catch(e){
      if(run!==epoch)return;
      if(["rifiutata","formato","orario","limite"].includes(e.message)){
        uploading=false;cleanPreview();await load(0,message(e));
      }else{
        el("review-msg").textContent=text[e.message]&&e.message!=="servizio"?message(e):text.incerto;
      }
    }finally{
      if(epoch===run){
        uploading=false;el("publish").textContent="Pubblica";el("again").disabled=el("discard").disabled=false;update();
      }
    }
  }
  function open(){
    if(!auth)return;
    mount();el("guest").hidden=el("staff").hidden=true;
    el("anon").hidden=isStaff();
    dlg.showModal();load(0);
    let ticks=0;
    timer=setInterval(()=>{
      update();
      if(++ticks%30===0)checkLatest();
    },1000);
  }
  async function checkLatest(){
    if(checking||document.hidden||mode!=="album"||el("refresh").disabled||!state.ora)return;
    if(state.fase==="chiuso"&&!isStaff())return;
    checking=true;
    try{
      const live=await call("stato");
      if(mode!=="album")return;
      if(live.totale<lastTotal || live.fase!==state.fase || live.pausa!==state.pausa){
        await load(0);return;
      }
      state={...state,...live};serverOffset=Date.parse(live.ora)-Date.now();update();
      el("news").hidden=live.totale===lastTotal;
    }catch{}finally{checking=false}
  }
  document.addEventListener("visibilitychange",()=>{
    if(!dlg?.open)return;
    if(document.hidden&&mode==="camera")back();
    if(!document.hidden&&mode==="album"&&Date.now()>refreshAtTime)load(0);
  });
  window.addEventListener("pagehide",()=>{hide();if(isStaff())auth=null});
  $("mem-open")?.addEventListener("click",open);
  window.Ricordi={guest,clear,staff(sessione){if(sessione){clear();auth={sessione};open()}}};
})();
