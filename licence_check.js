// Usage : <script src="https://aliand0810.github.io/licences/licence_check.js" data-produit="COVO Pro" data-module="Caisse"></script>
// data-module est facultatif (uniquement pour les satellites)
// Après validation, les réglages de la licence (onglets autorisés, Client ID Google, compte Google associé)
// sont enregistrés dans localStorage « licData_<produit> » et envoyés à l'appli via l'événement « licence:data ».
(function(){
  const DS=(document.currentScript&&document.currentScript.dataset)||{};
  const PRODUIT=DS.produit||'COVO Pro', MODULE=DS.module||'';
  const SRC='https://raw.githubusercontent.com/aliand0810/licences/main/licences.json';
  const KEY='licOK_'+PRODUIT;
  const sha=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(x=>x.toString(16).padStart(2,'0')).join('');
  const get=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){return{}}};
  const notExpired=e=>!e||new Date(e)>new Date();
  const OFFMAX=72*36e5; // durée maximale d'utilisation hors ligne depuis la dernière vérification en ligne
  // Refus définitif en ligne : la licence mémorisée ne peut plus servir hors ligne
  function markRev(mail,key){try{const s=get();if(s.mail===mail&&s.key===key&&!s.rev){s.rev=Date.now();localStorage.setItem(KEY,JSON.stringify(s))}}catch(e){}}
  let overlay=null,timer=null;

  // 🧨 Effacement d'urgence demandé depuis Licence Pro : tout le stockage local de ce site sur l'appareil
  async function wipeAll(){
    try{localStorage.clear()}catch(e){}try{sessionStorage.clear()}catch(e){}
    try{if(indexedDB.databases){for(const d of await indexedDB.databases())if(d.name)await new Promise(r=>{const q=indexedDB.deleteDatabase(d.name);q.onsuccess=q.onerror=q.onblocked=()=>r()})}}catch(e){}
    try{if(window.caches)for(const k of await caches.keys())await caches.delete(k)}catch(e){}
    try{if(navigator.serviceWorker)for(const r of await navigator.serviceWorker.getRegistrations())await r.unregister()}catch(e){}
    try{document.cookie.split(';').forEach(c=>{const n=c.split('=')[0].trim();if(n)document.cookie=n+'=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/'})}catch(e){}
  }
  // 🔄 Redémarrage forcé : vide le cache et le service worker (code à jour) SANS toucher aux données, puis recharge
  async function hardReload(){
    try{if(window.caches)for(const k of await caches.keys())await caches.delete(k)}catch(e){}
    try{if(navigator.serviceWorker)for(const r of await navigator.serviceWorker.getRegistrations())await r.unregister()}catch(e){}
    try{const u=new URL(location.href);u.searchParams.set('_r',Date.now());location.replace(u.toString())}catch(e){location.reload()}
  }
  // vérifie l'ordre de redémarrage (licence + canal Firebase temps réel), déclenche un seul rechargement par ordre
  let RLFB=null;
  async function maybeReload(rtLic,fb){let rt=rtLic||0;fb=(fb||RLFB||'').replace(/\/+$/,'');if(fb)RLFB=fb;
    if(fb&&CURLIC){try{const rr=await (await fetch(`${fb}/reload/${CURLIC}.json?t=${Date.now()}`,{cache:'no-store'})).json();
      if(rr){const dv=await devId();rt=Math.max(rt,+rr.all||0,(rr.dev&&+rr.dev[dv])||0);
        if(rr.ip){const ni=await netInfo().catch(()=>({}));if(ni.ip&&rr.ip[ni.ip])rt=Math.max(rt,+rr.ip[ni.ip])}
         if(rr.ih){const ni=await netInfo().catch(()=>({}));if(ni.ip){const hk='h'+(await sha(ni.ip)).slice(0,24);if(rr.ih[hk])rt=Math.max(rt,+rr.ih[hk])}}}}catch(e){}}
    if(!rt)return false;const rk='licReload_'+PRODUIT,done=+localStorage.getItem(rk)||0;
    if(rt>done){try{localStorage.setItem(rk,String(rt))}catch(e){}await hardReload();return true}return false}
  let CURLIC=null;
  // ⛔ Déconnexion / coupure à distance par adresse IP (nœud Firebase « ipblock »)
  let IPBLOCKED=false,lockPoll=null;
  const ipk=ip=>'ip_'+String(ip).replace(/[.:]/g,'_').replace(/[^\w]/g,'');
  // réseau IPv6 (/64) : stable pour une même box, alors que l'adresse IPv6 complète change plusieurs fois par jour
  function v6net(ip){ip=String(ip||'');if(!ip.includes(':'))return'';const p=ip.split('::'),A=p[0]?p[0].split(':'):[],B=p.length>1&&p[1]?p[1].split(':'):[];
    if(p.length<2&&A.length<8)return'';const H=[...A,...Array(Math.max(0,8-A.length-B.length)).fill('0'),...B].slice(0,4).map(x=>(x||'0').toLowerCase().replace(/^0+(?=.)/,''));return 'net6_'+H.join('_')}
  async function checkIpBlock(fb){fb=(fb||RLFB||'').replace(/\/+$/,'');if(!fb){try{fb=await fbUrl()}catch(e){}}if(!fb)return null;
    try{const ni=await netInfo().catch(()=>({})),dv=await devId(),keys=['dev_'+dv];
      if(ni.ip){keys.push(ipk(ni.ip));const n6=v6net(ni.ip);if(n6)keys.push(n6)}
      const res=await Promise.all(keys.map(k=>fetch(`${fb}/ipblock/${k}.json?t=${Date.now()}`,{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null)));
      const hits=res.filter(b=>b&&b.mode&&(!Array.isArray(b.prods)||!b.prods.length||b.prods.includes(PRODUIT)));
      const blk=hits.find(b=>b.mode==='block');
      if(blk){blocked(blk.msg);return 'block'}
      if(IPBLOCKED){location.reload();return null}
      const kk='licKick_'+PRODUIT,done=+localStorage.getItem(kk)||0,bk='licBak_'+PRODUIT;
      // 🔄 reconnexion à distance : restaure la session sauvegardée lors de la déconnexion
      const reco=hits.filter(b=>b.mode==='reco').sort((x,y)=>(+y.t)-(+x.t))[0];
      if(reco&&+reco.t>done&&!localStorage.getItem(KEY)&&localStorage.getItem(bk)){try{localStorage.setItem(KEY,localStorage.getItem(bk));localStorage.removeItem(bk);localStorage.setItem(kk,String(reco.t))}catch(e){}
        clearInterval(lockPoll);await hardReload();return 'reco'}
      const deco=hits.filter(b=>b.mode==='deco').sort((x,y)=>(+y.t)-(+x.t))[0];
      if(deco&&+deco.t>done){navOff('deco');KICKING=true;clearInterval(timer);try{localStorage.setItem(kk,String(deco.t));const cur=localStorage.getItem(KEY);if(cur)localStorage.setItem(bk,cur);localStorage.removeItem(KEY)}catch(e){}await hardReload();return 'deco'}
    }catch(e){}return null}
  // 👣 Suivi de navigation (activé par licence dans Licence Pro) : page + onglet ouverts, horodatés
  let NAV=null,navLast='',navT=0;
  const TABRX=/(?:Tab|Mobile|View|Page|Section|Screen)\(\s*['"]([^'"]+)['"]/i;
  let CURTAB=null;
  const cleanTxt=t=>String(t||'').split('\n')[0].replace(/\s+i$/,'').replace(/\s+/g,' ').trim().slice(0,50);
  const visible=el=>!!(el&&el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden');
  const isSatLaunch=v=>{try{return !!(window._cpSatelliteTabs&&window._cpSatelliteTabs[v])}catch(e){return false}};
  function nameFor(v){const b=[...document.querySelectorAll('[onclick],[data-tab],[data-view]')].find(e=>{const m=TABRX.exec(e.getAttribute('onclick')||'');return (m&&m[1]===v)||e.dataset.tab===v||e.dataset.view===v});
    return b?cleanTxt(b.innerText||b.textContent):''}
  function navCur(){const p=location.pathname.split('/').pop()||'accueil';let v='',n='';
    if(CURTAB){v=CURTAB.v;n=CURTAB.n}
    else{const c=[...document.querySelectorAll('[data-tab].active,[data-tab].act,[data-view].active,[data-view].act,.tab.active,.tab-btn.active,nav .active,nav .act,[aria-selected="true"]')].filter(visible);
      const a=c.find(e=>TABRX.test(e.getAttribute('onclick')||'')||e.dataset.tab||e.dataset.view);
      if(a){const m=TABRX.exec(a.getAttribute('onclick')||'');v=(m&&m[1])||a.dataset.tab||a.dataset.view||'';n=cleanTxt(a.innerText)}}
    return{p,v,n,h:location.hash.slice(0,40)}}
  function navRec(v,n){if(!NAV)return;if(v&&isSatLaunch(v))return;if(v){n=cleanTxt(n)||nameFor(v)||tName(v);CURTAB={v,n}}const c=navCur();if(v){c.v=v;c.n=n}
    c.n=String(c.n||(c.v?tName(c.v):'')||document.title||c.p).replace(/\s+/g,' ').slice(0,50);c.v=String(c.v||'').slice(0,40);
    const k=c.p+'|'+c.v+'|'+c.h;if(k===navLast&&Date.now()-navT<6e4)return;navLast=k;navT=Date.now();
    Promise.all([devId(),netInfo().catch(()=>({}))]).then(([dv,ni])=>fetch(`${NAV.fb}/nav/${NAV.id}/${dv}.json`,{method:'POST',keepalive:true,body:JSON.stringify({w:2,src:WSRC(),t:Date.now(),p:c.p.slice(0,60),v:c.v,n:c.n,h:c.h,m:MODULE||PRODUIT,ti:(document.title||'').slice(0,60),ip:ni.ip||'',loc:ni.loc||'',isp:String(ni.isp||'').slice(0,60),d:DEVD,scr:SCR,lang:LANG,tz:DEVTZ,gtz:String(ni.tz||'').slice(0,40)})})).catch(()=>{})}
  let bgT=0;
  function navBg(){if(!NAV||Date.now()-bgT<3000)return;bgT=Date.now();navLast='';
    devId().then(dv=>fetch(`${NAV.fb}/nav/${NAV.id}/${dv}.json`,{method:'POST',keepalive:true,body:JSON.stringify({w:2,src:WSRC(),t:Date.now(),p:(location.pathname.split('/').pop()||'accueil').slice(0,60),ev:'bg',m:MODULE||PRODUIT,v:CURTAB?CURTAB.v:'',n:CURTAB?CURTAB.n:''})})).catch(()=>{})}
  // type de fenêtre : appli installée, fenêtre ouverte par une autre appli (ex. COVO Pro → Fidélité), ou onglet normal
  // appareil lisible : « Mobile · Android · Chrome », écran, langue
  const DEVD=(()=>{let d='';try{const u=navigator.userAgent,os=/Windows/.test(u)?'Windows':/iPhone/.test(u)?'iPhone':/iPad/.test(u)?'iPad':/Android/.test(u)?'Android':/Mac OS X/.test(u)?(navigator.maxTouchPoints>1?'iPad':'Mac'):/CrOS/.test(u)?'Chromebook':/Linux/.test(u)?'Linux':'';
    const br=/Edg\//.test(u)?'Edge':/OPR\//.test(u)?'Opera':/SamsungBrowser/.test(u)?'Samsung Internet':/Firefox\//.test(u)?'Firefox':/Chrome\//.test(u)?'Chrome':/Safari\//.test(u)?'Safari':'';
    const k=/iPad|Tablet/.test(u)||(/Android/.test(u)&&!/Mobile/.test(u))||(os==='iPad')?'Tablette':/Mobi|iPhone|Android/.test(u)?'Mobile':'Ordinateur';d=[k,os,br].filter(Boolean).join(' · ')}catch(e){}return d.slice(0,60)})();
  const SCR=(()=>{try{return Math.round(screen.width)+'×'+Math.round(screen.height)}catch(e){return''}})(),LANG=(navigator.language||'').slice(0,12),DEVTZ=(()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone||''}catch(e){return''}})();
  const WSRC=()=>{try{if(matchMedia('(display-mode: standalone)').matches||navigator.standalone)return'pwa';if(window.opener&&!window.opener.closed)return'popup'}catch(e){}return'tab'};
  const FRAMED=(()=>{try{return window.self!==window.top}catch(e){return true}})()||/[?&]bg=1\b/.test(location.search);
  let offT=0;
  function navOff(r){if(!NAV||Date.now()-offT<3000)return;offT=Date.now();navLast='';const dvp=devId();
    dvp.then(dv=>fetch(`${NAV.fb}/nav/${NAV.id}/${dv}.json`,{method:'POST',keepalive:true,body:JSON.stringify({w:2,src:WSRC(),t:Date.now(),p:(location.pathname.split('/').pop()||'accueil').slice(0,60),ev:'off',r:r||'close',m:MODULE||PRODUIT,v:CURTAB?CURTAB.v:'',n:CURTAB?CURTAB.n:''})})).catch(()=>{})}
  function navTrack(cfg){if(!cfg||!cfg.fb||NAV||FRAMED)return;NAV=cfg;
    if(!localStorage.getItem('licNavInfo_'+PRODUIT)){localStorage.setItem('licNavInfo_'+PRODUIT,'1');try{licToast('ℹ️ Les pages consultées sont enregistrées pour l\'assistance')}catch(e){}}
    document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[onclick],[data-tab],[data-view],a[href^="#"]');if(!b)return;
      const m=TABRX.exec(b.getAttribute('onclick')||'');const id=(m&&m[1])||b.dataset.tab||b.dataset.view||'';
      if(id)setTimeout(()=>navRec(id,(b.innerText||'').trim()),50);else setTimeout(()=>navRec(),400)},true);
    addEventListener('hashchange',()=>navRec());addEventListener('popstate',()=>navRec());
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){navLast='';navRec()}else navBg()});
    addEventListener('pagehide',()=>navOff('close'));
    // suit aussi les changements d'onglet déclenchés par le code (switchTab('products'), etc.)
    const wrap=()=>['switchTab','showTab','openTab','setTab','switchView','showView','showPage','showSection'].forEach(f=>{const o=window[f];if(typeof o!=='function'||o.__licNav)return;
      const w=function(x){const r=o.apply(this,arguments);try{if(typeof x==='string')setTimeout(()=>navRec(x),60)}catch(e){}return r};w.__licNav=1;window[f]=w});
    wrap();addEventListener('load',wrap);setTimeout(wrap,3000);
    navRec()}

  // ══ 🛡️ Anti-piratage : signale à Licence Pro (Firebase « secu ») toute utilisation non autorisée ══
  // copie sur un autre domaine, clé invalide, licence révoquée / bannie, appareils en trop, écran de licence contourné.
  // Contenu : IP, ville, opérateur, appareil + coordonnées de l'établissement saisies dans le logiciel (nom, adresse, tél., e-mail, SIRET).
  function identite(){const o={};try{const a=JSON.parse(localStorage.getItem('covo_settings')||'null')||{},r=a.rcpt||{};
      o.shop=String(r.shopName||a.shopName||a.storeName||'').slice(0,80);o.soc=String(a.companyName||'').slice(0,80);o.adr=String(r.address||'').replace(/\s+/g,' ').slice(0,160);
      o.tel=String(r.phone||'').slice(0,30);o.mail=String(r.email||'').slice(0,100);o.siret=String(r.siret||'').slice(0,30)}catch(e){}
    try{const u=JSON.parse(localStorage.getItem('covo_current_user')||'null');if(u)o.user=String(u.username||u.name||'').slice(0,60)}catch(e){}
    try{const g=localStorage.getItem('gdrive_email')||localStorage.getItem('gdrive_hint_email');if(g)o.gmail=String(g).replace(/^"|"$/g,'').slice(0,100)}catch(e){}
    Object.keys(o).forEach(k=>{if(!o[k])delete o[k]});return o}
  const maskKey=k=>{k=String(k||'').toUpperCase();return k.length>8?k.slice(0,4)+'…'+k.slice(-4):k?'…':''};
  async function secuRep(r,x){x=x||{};try{if(FRAMED)return;
    const dk='licSecR_'+PRODUIT+'_'+(MODULE||'')+'_'+r,last=+localStorage.getItem(dk)||0;if(!x.force&&Date.now()-last<(x.every||20*6e4))return;try{localStorage.setItem(dk,String(Date.now()))}catch(e){}
    let fb=RLFB;if(!fb){const d=await (await fetch(SRC+'?t='+Date.now(),{cache:'no-store'})).json();fb=String(d.firebase||'').replace(/\/+$/,'')}if(!fb)return;
    const ni=await netInfo().catch(()=>({})),id=identite(),st=get(),lab={copie:'Copie sur un domaine non autorisé',cle_invalide:'Clé de licence invalide',revoquee:'Licence révoquée encore utilisée',banni:'Adresse bannie',trop:'Appareils en trop',contourne:'Écran de licence contourné',sans_licence:'Utilisé sans licence',ouverture:'Ouverture '+(MODULE?PRODUIT+' · '+MODULE:PRODUIT)}[r]||r;
    const ev={t:Date.now(),r,p:PRODUIT,m:MODULE||PRODUIT,lic:String(x.lic||CURLIC||'-').slice(0,80),u:String(id.user||id.shop||'').slice(0,60),n:(lab+(id.shop?' — '+id.shop:'')).slice(0,60),
      ip:String(ni.ip||'').slice(0,45),loc:String(ni.loc||'').slice(0,60),isp:String(ni.isp||'').slice(0,60),tz:DEVTZ,dev:DEVD,ua:navigator.userAgent.replace(/^Mozilla\/5\.0 /,'').slice(0,120),dv:await devId(),
      host:location.hostname.slice(0,60),url:location.href.split('#')[0].slice(0,200),mail:String(x.mail||st.mail||'').trim().toLowerCase().slice(0,120),key:maskKey(x.key||st.key),hint:String(x.hint||'').slice(0,80),how:'licence',id};
    await fetch(fb+'/secu.json',{method:'POST',keepalive:true,body:JSON.stringify(ev)})}catch(e){}}
  window.__licState={ok:false,t:Date.now()};
  // écran de licence retiré ou masqué à la main (outils de développement) → signalé et remis
  let TAMP=0;setInterval(()=>{if(!overlay){TAMP=0;return}let gone=!document.documentElement.contains(overlay),hid=false;
    if(!gone)try{const c=getComputedStyle(overlay);hid=c.display==='none'||c.visibility==='hidden'||+c.opacity<.2||overlay.getBoundingClientRect().height<50}catch(e){}
    if(!(gone||hid)){TAMP=0;return}if(++TAMP<2)return;TAMP=0;
    {secuRep('contourne',{hint:gone?'écran supprimé':'écran masqué'});overlay.style.cssText+=';display:flex!important;visibility:visible!important;opacity:1!important';if(gone)(document.body||document.documentElement).appendChild(overlay)}},2500);
  // Renvoie {ok, expire, msg}
  // 🛡️ Verrou de domaine : le logiciel ne tourne que sur les adresses autorisées dans licences.json (« domaines »)
  const DEVHOST=!location.hostname||location.protocol==='file:'||/^(localhost|127\.|192\.168\.|10\.|\[?::1)/.test(location.hostname);
  function hostOK(list){if(DEVHOST)return true;if(!Array.isArray(list)||!list.length)return true;const h=location.hostname.toLowerCase();
    return list.some(p=>{p=String(p||'').trim().toLowerCase().replace(/^https?:\/\//,'').replace(/\/.*$/,'');if(!p)return false;
      return p.startsWith('*.')?(h===p.slice(2)||h.endsWith(p.slice(1))):(h===p||h.endsWith('.'+p))})}
  async function verif(mail,key){
    mail=String(mail||'').trim().toLowerCase();key=String(key||'').trim().toUpperCase();
    if(!mail||!key)return{ok:false,msg:''};
    const _now=Date.now(),MXK='licMaxT_'+PRODUIT;let _mx=0;try{_mx=+localStorage.getItem(MXK)||0;if(_now>_mx)localStorage.setItem(MXK,String(_now))}catch(e){}
    try{
      const d=await (await fetch(SRC+'?t='+Date.now(),{cache:'no-store'})).json();
      const bh='h:'+await sha(mail);if((d.bannis||[]).some(b=>b===mail||b===bh)){secuRep('banni',{mail,key});markRev(mail,key);return{ok:false,msg:'Accès interdit pour cette adresse'}}
      if(!hostOK(d.domaines))return{ok:false,msg:'DOMAINE',dom:1};
      const h=await sha(mail+'|'+PRODUIT+'|'+key);
      const idq=await sha(mail+'|'+PRODUIT);let l=d.licences.find(x=>x.produit===PRODUIT&&x.hash===h&&(x.id===idq||x.email===mail));
      if(!l){secuRep('cle_invalide',{mail,key});markRev(mail,key);return{ok:false,msg:'Licence invalide'}}
      const wt=Math.max(+l.wipe||0,l.wipeDev?(+l.wipeDev[await devId()]||0):0);
      if(wt){const wk='licWiped_'+PRODUIT,done=+localStorage.getItem(wk)||0;l={...l,wipe:wt};
        if(l.wipe>done){if(get().mail){await wipeAll();try{localStorage.setItem(wk,String(l.wipe))}catch(e){}location.reload();return{ok:false,msg:'Données effacées par l\'administrateur'}}localStorage.setItem(wk,String(l.wipe))}}
      CURLIC=l.id;const _fb=(d.firebase||'').replace(/\/+$/,'');if(_fb)RLFB=_fb;
      {let rtLic=Math.max(+l.reload||0,l.reloadDev?(+l.reloadDev[await devId()]||0):0);
       if(l.reloadIp){const ni=await netInfo().catch(()=>({}));if(ni.ip&&l.reloadIp[ni.ip])rtLic=Math.max(rtLic,+l.reloadIp[ni.ip])}
       if(l.reloadIh){const ni=await netInfo().catch(()=>({}));if(ni.ip){const hk='h'+(await sha(ni.ip)).slice(0,24);if(l.reloadIh[hk])rtLic=Math.max(rtLic,+l.reloadIh[hk])}}
       if(await maybeReload(rtLic,_fb))return{ok:true,expire:l.expire||null,data:extra(l,d)}}
      {const ib=await checkIpBlock(_fb);if(ib==='block')return{ok:false,msg:'IPBLOCK',ipb:1};if(ib==='deco')return{ok:false,msg:''}}
      if(!l.actif){secuRep('revoquee',{mail,key,lic:l.id});markRev(mail,key);return{ok:false,msg:'Licence révoquée'}}
      if(!notExpired(l.expire)){markRev(mail,key);return{ok:false,msg:'Licence expirée'}}
      l=pvFix(l);if(MODULE&&Array.isArray(l.modules)&&!l.modules.includes(MODULE))return{ok:false,msg:`Le module « ${MODULE} » n'est pas inclus dans votre licence`};
      if(l.maxDevices&&d.firebase){const r=await device(d.firebase,l);if(!r.ok)return r}
      return{ok:true,expire:l.expire||null,data:extra(l,d)};
    }catch(e){ // hors ligne : dernière validation EN LIGNE il y a moins de 72 h, jamais après un refus (révoquée, expirée…), horloge cohérente
      const s=get(),clockOk=_now>=_mx-6e5&&(+s.t||0)<=_now+6e5;
      const ok=s.mail===mail&&s.key===key&&!s.rev&&clockOk&&_now-(+s.t||0)<OFFMAX&&notExpired(s.expire);
      return{ok,expire:s.expire,msg:ok?'':(!clockOk?'Date et heure de l’appareil incohérentes : corrigez-les puis reconnectez-vous à Internet':s.rev?'Licence refusée lors de la dernière vérification : reconnectez-vous à Internet':'Connexion impossible et licence non vérifiée depuis plus de 72 h')};
    }
  }

  // ── Limite d'appareils (Firebase) ──
  // Empreinte de l'appareil : identique sur COVO Pro et tous ses satellites (même navigateur)
  async function devId(){const n=navigator,sc=screen,w=Math.min(sc.width,sc.height),h=Math.max(sc.width,sc.height);
    let tz='';try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone}catch(e){}
    return (await sha([n.userAgent,n.platform,n.hardwareConcurrency,n.deviceMemory,w+'x'+h,sc.colorDepth,tz].join('|'))).slice(0,24)}
  const UA=()=>navigator.userAgent.replace(/^Mozilla\/5\.0 /,'').slice(0,120);
  // Adresse IP publique + ville approximative (mise en cache 10 min)
  async function netInfo(){try{const c=JSON.parse(sessionStorage.getItem('licNet')||'null');if(c&&c.ip&&Date.now()-c.at<6e5)return c}catch(e){}
    const get=u=>Promise.race([fetch(u,{cache:'no-store'}).then(r=>{if(!r.ok)throw 0;return r.json()}),new Promise((_,j)=>setTimeout(()=>j(0),4000))]);
    const src=[['https://get.geojs.io/v1/ip/geo.json',j=>({ip:j.ip,loc:[j.city,j.country_code].filter(Boolean).join(', '),isp:j.organization_name||'',tz:j.timezone||''})],
      ['https://ipwho.is/?fields=ip,city,country_code,connection,timezone',j=>({ip:j.ip,loc:[j.city,j.country_code].filter(Boolean).join(', '),isp:(j.connection&&(j.connection.isp||j.connection.org))||'',tz:(j.timezone&&j.timezone.id)||''})],
      ['https://ipinfo.io/json',j=>({ip:j.ip,loc:[j.city,j.country].filter(Boolean).join(', '),isp:String(j.org||'').replace(/^AS\d+\s*/,''),tz:j.timezone||''})],
      ['https://api.ipify.org?format=json',j=>({ip:j.ip,loc:''})],
      ['https://api64.ipify.org?format=json',j=>({ip:j.ip,loc:''})]];
    let n=null;for(const[u,f]of src){try{const r=f(await get(u));if(r.ip){n=r;break}}catch(e){}}
    n=n||{ip:'',loc:'',err:1};n.at=Date.now();if(n.ip)try{sessionStorage.setItem('licNet',JSON.stringify(n))}catch(e){}return n}
  // ── Limite d'appareils : on compte les appareils CONNECTÉS, pas ceux enregistrés ──
  //  • Actifs ≤ Autorisés → autorisé (même si plus d'appareils sont enregistrés : tolérance)
  //  • Actifs > Autorisés → refusé + alerte « Licence en trop » chez le vendeur
  // Un appareil est « connecté » s'il a donné signe de vie depuis moins de 6 min (battement toutes les 2 min).
  const ACTW=6*6e4,BEAT=2*6e4;
  const isAct=(d,now)=>!!d&&(d.seen||d.t||0)>now-ACTW&&!((d.off||0)>=(d.seen||d.t||0));
  // 🔐 Identité anonyme Firebase propre à cet appareil : seule elle peut modifier SA place (impossible de « libérer » la place d'un autre)
  const LFBKEY='AIzaSyBf93ZHmBf6qi6GbtUX-dQh-DGMgR6nIts',AUK='licAnon_v1';let ATK=null,ATE=0,AUID=null,ATP=null;
  const AUB=()=>window.__LIC_AUTH_BASE||'https://';
  function anonTok(){if(ATK&&Date.now()<ATE)return Promise.resolve(ATK);if(ATP)return ATP;
    ATP=(async()=>{let st=null;try{st=JSON.parse(localStorage.getItem(AUK)||'null')}catch(e){}
      const keep=(t,rt,uid,ex)=>{ATK=t;AUID=uid;ATE=Date.now()+((+ex||3600)-300)*1e3;try{localStorage.setItem(AUK,JSON.stringify({rt,uid}))}catch(e){}return t};
      try{if(st&&st.rt){const r=await fetch(`${AUB()}securetoken.googleapis.com/v1/token?key=${LFBKEY}`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=refresh_token&refresh_token='+encodeURIComponent(st.rt)});
          const j=await r.json();if(r.ok&&j.id_token)return keep(j.id_token,j.refresh_token,j.user_id,j.expires_in)}}catch(e){}
      try{const r=await fetch(`${AUB()}identitytoolkit.googleapis.com/v1/accounts:signUp?key=${LFBKEY}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({returnSecureToken:true})});
        const j=await r.json();if(r.ok&&j.idToken)return keep(j.idToken,j.refreshToken,j.localId,j.expiresIn)}catch(e){}
      return null})();
    return ATP.finally(()=>{ATP=null})}
  const AQ=t=>t?'?auth='+encodeURIComponent(t):'';
  // Détails de l'appareil (IP, ville, navigateur) : nœud « devmeta », lisible par l'administrateur SEULEMENT
  async function putMeta(fb,lic,k,me,n,tk){const mk='licMeta_'+lic+'_'+k,now=Date.now();let o={};try{o=JSON.parse(localStorage.getItem(mk)||'{}')}catch(e){}
    const ch=n.ip&&o.ip!==n.ip;if(!ch&&now-(o.t||0)<6e5)return;
    try{await fetch(`${fb}/devmeta/${lic}/${k}.json${AQ(tk)}`,{method:'PATCH',body:JSON.stringify({id:me,ua:UA(),seen:now,...(n.ip?{lastIp:n.ip,lastLoc:n.loc||''}:{})})});
      if(ch)await fetch(`${fb}/devmeta/${lic}/${k}/h/${now}.json${AQ(tk)}`,{method:'PUT',body:JSON.stringify({ip:n.ip,loc:n.loc||''})});
      localStorage.setItem(mk,JSON.stringify({ip:n.ip||o.ip||'',t:now}))}catch(e){}}
  let HB=null,HBK='';
  function beat(fb,lic,k){const key=lic+'/'+k;if(HBK===key)return;HBK=key;clearInterval(HB);
    const put=(f,sync)=>{const go=t=>fetch(`${fb}/devices/${lic}/${k}/${f}.json${AQ(t)}`,{method:'PUT',keepalive:true,body:JSON.stringify(Date.now())}).catch(()=>{});
      if(sync&&ATK)return go(ATK);anonTok().then(go)};
    HB=setInterval(()=>put('seen'),BEAT);
    addEventListener('pagehide',()=>{if(!FRAMED)put('off',true)});
    addEventListener('pageshow',e=>{if(e.persisted)put('seen')});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')put('seen')})}
  async function device(fb,l){
    fb=fb.replace(/\/+$/,'');const me=await devId(),flag='licSlot_'+l.id,max=+l.maxDevices||0,now=Date.now();
    let list;try{list=await (await fetch(`${fb}/devices/${l.id}.json`,{cache:'no-store'})).json()||{}}catch(e){return{ok:true}} // Firebase injoignable : on tolère
    const tk=await anonTok();if(!tk)return{ok:true}; // connexion anonyme Firebase indisponible : on tolère (comme Firebase injoignable)
    const keys=Object.keys(list).filter(k=>list[k]),k0=keys.find(k=>list[k].id===me);
    const actOthers=keys.filter(k=>list[k].id!==me&&isAct(list[k],now)).length;
    const n=await netInfo();
    const refuse=async()=>{secuRep('trop',{lic:l.id,hint:actOthers+' appareils déjà connectés (max '+max+')'});try{await fetch(`${fb}/excess/${l.id}/${me}.json`,{method:'PUT',body:JSON.stringify({t:Date.now(),ua:UA(),ip:n.ip,loc:n.loc,act:actOthers,max,reg:keys.length,known:!!k0})})}catch(e){}
      return{ok:false,msg:`Licence en trop : ${actOthers} appareil${actOthers>1?'s sont':' est'} déjà connecté${actOthers>1?'s':''} avec ce code (maximum ${max}). Fermez le logiciel sur un autre appareil, puis réessayez dans quelques minutes.`}};
    if(k0){// appareil déjà enregistré
      if(actOthers>=max)return refuse();
      const d=list[k0];
      // place à son nom (uid anonyme) : rattachement unique d'une ancienne place, sinon simple signe de vie
      if(d.uid!==AUID)await fetch(`${fb}/devices/${l.id}/${k0}.json${AQ(tk)}`,{method:'PUT',body:JSON.stringify({id:me,t:d.t||now,seen:now,uid:AUID})}).catch(()=>{});
      else fetch(`${fb}/devices/${l.id}/${k0}/seen.json${AQ(tk)}`,{method:'PUT',body:JSON.stringify(now)}).catch(()=>{});
      putMeta(fb,l.id,k0,me,n,tk);beat(fb,l.id,k0);return{ok:true}}
    if(localStorage.getItem(flag))return{ok:false,msg:'Cet appareil a été retiré de la licence'}; // retiré par le vendeur
    if(actOthers>=max)return refuse();
    // nouvel appareil : première place libre (le nombre d'appareils enregistrés peut dépasser la limite, seuls les connectés comptent)
    for(let i=0;i<100;i++){const k=String(i).padStart(2,'0');if(list[k])continue;
      const r=await fetch(`${fb}/devices/${l.id}/${k}.json${AQ(tk)}`,{method:'PUT',body:JSON.stringify({id:me,t:now,seen:now,uid:AUID})});
      if(r.ok){localStorage.setItem(flag,k);putMeta(fb,l.id,k,me,n,tk);beat(fb,l.id,k);return{ok:true}}
      if(i>=max)break}// règles Firebase pas encore republiées : places limitées
    return refuse();
  }


  // ── Boutons de caisse masquables : 🩺 vérification (assistant caisse) · 🎙️ assistant vocal · 💳 envoi SumUp ──
  // choix local (Paramètres de COVO Pro, clé « covo_ui_hide ») + choix imposé par la licence (Licence Pro)
  const UIH_CSS={verif:'#cxd-help,#cxd-hint,#cxd-ring{display:none!important}',vocal:'#cv-fab,#cv-tg-ask,#cv-tg-listen,#cv-panel,#cv-coach{display:none!important}',sumup:'#app-sumup-chip,#cx-sumup-chip,#cx-echel-su{display:none!important}'};
  let UIH_LIC=null;
  function uiHideGet(){let loc=[];try{loc=JSON.parse(localStorage.getItem('covo_ui_hide')||'[]')||[]}catch(e){}
    if(UIH_LIC===null)try{const d=JSON.parse(localStorage.getItem('licData_'+PRODUIT)||'null');UIH_LIC=(d&&Array.isArray(d.masquer))?d.masquer:[]}catch(e){UIH_LIC=[]}
    return{local:loc,licence:UIH_LIC||[],all:[...new Set([...loc,...(UIH_LIC||[])])]}}
  function uiHide(lic){if(Array.isArray(lic))UIH_LIC=lic;else if(lic===null)UIH_LIC=[];const h=uiHideGet();
    let st=document.getElementById('lic-uihide');if(!st){st=document.createElement('style');st.id='lic-uihide';(document.head||document.documentElement).appendChild(st)}
    st.textContent=h.all.map(k=>UIH_CSS[k]||'').join('')}
  window.covoUiHide={get:uiHideGet,set:a=>{try{localStorage.setItem('covo_ui_hide',JSON.stringify((a||[]).filter(k=>UIH_CSS[k])))}catch(e){}uiHide()}};
  try{uiHide()}catch(e){}
  addEventListener('storage',e=>{if(!e.key||e.key==='covo_ui_hide'||e.key==='licData_'+PRODUIT){UIH_LIC=null;uiHide()}});
  addEventListener('covo-ui-hide',()=>{UIH_LIC=null;uiHide()});
  {let k0='';setInterval(()=>{try{const k=(localStorage.getItem('covo_ui_hide')||'')+'|'+(localStorage.getItem('licData_'+PRODUIT)||'');if(k!==k0){k0=k;UIH_LIC=null;uiHide()}}catch(e){}},1000)}

  // ── Réglages injectés par Licence Pro ──
  // Projets Pro : inclus d'office dans les licences COVO Pro créées avant son arrivée (sans repère « pv »)
  function pvFix(l){if(!l||l.produit!=='COVO Pro'||l.pv)return l;l={...l};if(Array.isArray(l.modules)&&!l.modules.includes('Projets'))l.modules=[...l.modules,'Projets'];if(Array.isArray(l.onglets)&&!l.onglets.includes('projets'))l.onglets=[...l.onglets,'projets'];return l}
  function extra(l,d){l=pvFix(l);const g=l.google||{},dg=(d.google||{})[PRODUIT]||'';
    return{onglets:Array.isArray(l.onglets)?l.onglets:null,ongletsOff:Array.isArray(l.ongletsOff)?l.ongletsOff:null,ongletsNoms:l.ongletsNoms||null,modules:Array.isArray(l.modules)?l.modules:null,
      google:{clientId:String(g.clientId||dg||'').trim(),email:String(g.email||'').trim().toLowerCase()},desktop:(()=>{const gd=(d.googleDesktop||{})[PRODUIT];return gd&&gd.clientId&&gd.s?{clientId:String(gd.clientId).trim(),s:String(gd.s)}:null})(),
      suivi:l.suivi?{id:l.id,fb:(d.firebase||'').replace(/\/+$/,'')}:null,
      masquer:Array.isArray(l.masquer)?l.masquer.filter(x=>['verif','vocal','sumup'].includes(x)):null,
      sav:(l.sav&&l.sav.on&&(!l.sav.until||new Date(l.sav.until)>new Date())&&!(d.sav&&d.sav.visible===false))?{until:l.sav.until||l.expire||null,contact:d.sav||{}}:null}}
  function applyData(x){if(!x)return;
    try{uiHide(x.masquer)}catch(e){}
    try{navTrack(x.suivi)}catch(e){}
    try{const old=localStorage.getItem('licData_'+PRODUIT)||'',nv=JSON.stringify(x);if(old!==nv)localStorage.setItem('licData_'+PRODUIT,nv);
      // Version Windows (COVO Pro Windows) : identifiant Google « Application de bureau » injecté par Licence Pro
      try{if(x.desktop&&window.covoDesktop&&typeof window.covoDesktop.injectGoogle==='function')window.covoDesktop.injectGoogle(x.desktop)}catch(e){}
      const g=x.google||{};
      // Client ID Google partagé (COVO Pro et ses satellites lisent tous « gdrive_client_id »)
      if(g.clientId&&localStorage.getItem('gdrive_client_id')!==g.clientId)localStorage.setItem('gdrive_client_id',g.clientId);
      if(g.email&&localStorage.getItem('gdrive_hint_email')!==g.email)localStorage.setItem('gdrive_hint_email',g.email);
    }catch(e){}
    window.LICENCE_DATA=x;try{dispatchEvent(new CustomEvent('licence:data',{detail:x}))}catch(e){}savUI(x);tabLock(x)}
  try{const c=JSON.parse(localStorage.getItem('licData_'+PRODUIT)||'null');if(c){window.LICENCE_DATA=c;setTimeout(()=>tabLock(c),0)}}catch(e){}

  let KICKING=false;
  function save(mail,key,expire){if(KICKING)return;localStorage.setItem(KEY,JSON.stringify({mail:mail.trim().toLowerCase(),key:key.trim().toUpperCase(),expire,t:Date.now()}))}

  // Bloque l'app à l'expiration (contrôle chaque seconde) et revérifie la révocation toutes les 20 s
  let busy=false,last=0;
  async function recheck(force){
    if(overlay||busy||(!force&&Date.now()-last<20000))return;
    busy=true;last=Date.now();
    const s=get();const r=await verif(s.mail,s.key);busy=false;
    if(r.ok){save(s.mail,s.key,r.expire);applyData(r.data);curExp=r.expire}else lock(r.msg);
  }
  let curExp=null;
  let rlT=null;
  function watch(expire){
    if(!window.__licState||!window.__licState.ok)secuRep('ouverture',{every:2*36e5});window.__licState={ok:true,t:Date.now()};curExp=expire;clearInterval(timer);
    timer=setInterval(()=>{if(!notExpired(curExp))return lock('Votre période d\'essai / licence a expiré');recheck()},1000);
    clearInterval(rlT);rlT=setInterval(()=>{if(document.visibilityState!=='visible'||!RLFB)return;if(IPBLOCKED)return checkIpBlock(RLFB);if(!overlay){maybeReload(0,RLFB);checkIpBlock(RLFB)}},12000);
  }
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){if(RLFB)maybeReload(0,RLFB);recheck(true)}});
  addEventListener('focus',()=>{if(RLFB){maybeReload(0,RLFB);checkIpBlock(RLFB)}recheck(true)});
  addEventListener('online',()=>recheck(true));


  // ── Demande de licence en ligne (Firebase « requests ») + réception automatique ──
  const FB_DEF='https://covo-licences-default-rtdb.europe-west1.firebasedatabase.app';
  const RKEY='licReq_'+PRODUIT;
  const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let fbBase=null,pollT=null,pollBusy=false;
  async function fbUrl(){if(fbBase)return fbBase;try{const d=await (await fetch(SRC+'?t='+Date.now(),{cache:'no-store'})).json();fbBase=(d.firebase||FB_DEF).replace(/\/+$/,'')}catch(e){fbBase=FB_DEF}return fbBase}
  const getReq=()=>{try{return JSON.parse(localStorage.getItem(RKEY)||'null')}catch(e){return null}};
  // ── Fenêtre de licence : design responsive (mobile, tablette, ordinateur) · clair / sombre ──
  const LIC_CSS=`
#lic-overlay{--p1:#6366f1;--p2:#8b5cf6;--p3:#06b6d4;--ok:#10b981;--ko:#e11d48;--bg:#f4f6ff;--card:rgba(255,255,255,.92);--txt:#0f172a;--mut:#64748b;--bd:#e2e8f0;--in:#f8fafc;--chip:#eef2ff;
  position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:max(16px,env(safe-area-inset-top)) 16px max(16px,env(safe-area-inset-bottom));overflow-y:auto;-webkit-overflow-scrolling:touch;
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Inter",system-ui,sans-serif;color:var(--txt);box-sizing:border-box;
  background:radial-gradient(900px 600px at 10% -10%,rgba(99,102,241,.35),transparent 60%),radial-gradient(700px 500px at 110% 10%,rgba(6,182,212,.28),transparent 60%),radial-gradient(800px 600px at 50% 120%,rgba(236,72,153,.18),transparent 60%),var(--bg);animation:licFade .3s ease}
@media (prefers-color-scheme:dark){#lic-overlay{--bg:#0b1020;--card:rgba(18,24,43,.9);--txt:#eef2ff;--mut:#94a3b8;--bd:rgba(255,255,255,.1);--in:rgba(255,255,255,.05);--chip:rgba(99,102,241,.18)}}
#lic-overlay *{box-sizing:border-box}
@keyframes licFade{from{opacity:0}}@keyframes licUp{from{opacity:0;transform:translateY(18px) scale(.98)}}@keyframes licSpin{to{transform:rotate(360deg)}}
#lic-overlay .lic-card{width:min(440px,100%);margin:auto;background:var(--card);backdrop-filter:blur(22px);-webkit-backdrop-filter:blur(22px);border:1px solid var(--bd);border-radius:26px;padding:26px 24px 20px;box-shadow:0 30px 80px rgba(15,23,42,.25),0 2px 0 rgba(255,255,255,.4) inset;animation:licUp .4s cubic-bezier(.2,.9,.3,1)}
#lic-overlay .lic-hd{display:flex;align-items:center;gap:14px;margin-bottom:18px}
#lic-overlay .lic-logo{width:56px;height:56px;border-radius:18px;display:grid;place-items:center;font-size:26px;color:#fff;flex-shrink:0;background:linear-gradient(135deg,var(--p1),var(--p2) 55%,var(--p3));box-shadow:0 10px 24px rgba(99,102,241,.4)}
#lic-overlay .lic-hd h2{margin:0;font-size:1.25rem;font-weight:800;letter-spacing:-.02em;line-height:1.2}
#lic-overlay .lic-hd p{margin:3px 0 0;font-size:.85rem;color:var(--mut)}
#lic-overlay .lic-chip{display:inline-block;margin-left:6px;padding:2px 9px;border-radius:99px;background:var(--chip);color:var(--p1);font-size:.72rem;font-weight:700;vertical-align:middle}
#lic-overlay .lic-tabs{display:flex;gap:4px;padding:4px;border-radius:14px;background:var(--in);border:1px solid var(--bd);margin-bottom:18px}
#lic-overlay .lic-tabs button{flex:1;min-width:0;padding:10px 6px;border:0;border-radius:10px;background:transparent;color:var(--mut);font-weight:600;font-size:.82rem;font-family:inherit;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:.2s}
#lic-overlay .lic-tabs button.on{background:var(--card);color:var(--txt);box-shadow:0 2px 10px rgba(15,23,42,.12)}
#lic-overlay .lic-lead{margin:0 0 16px;font-size:.9rem;line-height:1.5;color:var(--mut)}
#lic-overlay .lic-f{display:block;margin-bottom:12px}
#lic-overlay .lic-f>span{display:block;font-size:.75rem;font-weight:700;color:var(--mut);margin:0 0 6px 2px;letter-spacing:.02em}
#lic-overlay .lic-w{position:relative}
#lic-overlay .lic-in{width:100%;min-height:50px;padding:13px 15px;border-radius:14px;border:1.5px solid var(--bd);background:var(--in);color:var(--txt);font-size:16px;font-family:inherit;outline:none;transition:border-color .2s,box-shadow .2s;-webkit-appearance:none}
#lic-overlay textarea.lic-in{min-height:84px;resize:vertical;line-height:1.45}
#lic-overlay .lic-in:focus{border-color:var(--p1);box-shadow:0 0 0 4px rgba(99,102,241,.18)}
#lic-overlay .lic-key{font-family:ui-monospace,"SF Mono",Menlo,Consolas,monospace;letter-spacing:.08em;text-transform:uppercase}
#lic-overlay .lic-eye{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:40px;height:40px;border:0;border-radius:10px;background:transparent;color:var(--mut);font-size:17px;cursor:pointer}
#lic-overlay .lic-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
#lic-overlay .lic-sep{margin:16px 0 10px;font-size:.75rem;font-weight:700;color:var(--mut);text-transform:uppercase;letter-spacing:.06em;display:flex;align-items:center;gap:10px}
#lic-overlay .lic-sep::after{content:"";flex:1;height:1px;background:var(--bd)}
#lic-overlay .lic-btn{width:100%;min-height:52px;margin-top:6px;padding:14px;border:0;border-radius:15px;color:#fff;font-weight:700;font-size:1rem;font-family:inherit;cursor:pointer;background:linear-gradient(135deg,var(--p1),var(--p2) 55%,var(--p3));box-shadow:0 12px 26px rgba(99,102,241,.35);transition:transform .15s,box-shadow .2s,opacity .2s}
#lic-overlay .lic-btn:hover{transform:translateY(-1px);box-shadow:0 16px 32px rgba(99,102,241,.45)}
#lic-overlay .lic-btn:active{transform:scale(.99)}#lic-overlay .lic-btn:disabled{opacity:.6;cursor:default;transform:none}
#lic-overlay .lic-alt{width:100%;min-height:48px;margin-top:10px;padding:12px;border-radius:15px;border:1.5px dashed var(--p2);background:transparent;color:var(--p2);font-weight:700;font-size:.92rem;font-family:inherit;cursor:pointer}
#lic-overlay .lic-ln{display:block;margin:14px auto 0;padding:6px;border:0;background:none;color:var(--p1);font-weight:600;font-size:.86rem;font-family:inherit;cursor:pointer}
#lic-overlay .lic-ln.ko{color:var(--ko)}
#lic-overlay .lic-err{min-height:0;margin-top:10px;font-size:.86rem;font-weight:600;color:var(--ko)}
#lic-overlay .lic-err:not(:empty){padding:10px 12px;border-radius:12px;background:rgba(225,29,72,.08)}
#lic-overlay .lic-st{padding:16px;border-radius:16px;border:1px solid var(--bd);background:var(--in);margin-bottom:12px}
#lic-overlay .lic-st b{display:flex;align-items:center;gap:10px;font-size:1rem}
#lic-overlay .lic-st p{margin:8px 0 0;font-size:.86rem;color:var(--mut);line-height:1.5}
#lic-overlay .lic-st.ko{border-color:rgba(225,29,72,.35);background:rgba(225,29,72,.06)}
#lic-overlay .lic-spin{width:18px;height:18px;border-radius:50%;border:2.5px solid var(--chip);border-top-color:var(--p1);animation:licSpin .9s linear infinite;flex-shrink:0}
#lic-overlay .lic-mini{font-size:.8rem;color:var(--mut);text-align:center;margin-top:8px}
#lic-overlay .lic-ft{margin-top:18px;padding-top:14px;border-top:1px solid var(--bd);text-align:center;font-size:.72rem;color:var(--mut)}
@media (max-width:540px){
  #lic-overlay{align-items:flex-end;padding:0}
  #lic-overlay .lic-card{width:100%;max-height:100%;min-height:min(640px,100%);overflow-y:auto;border-radius:26px 26px 0 0;padding:22px 18px calc(18px + env(safe-area-inset-bottom));border-left:0;border-right:0;border-bottom:0}
  #lic-overlay .lic-row{grid-template-columns:1fr}
  #lic-overlay .lic-tabs button{font-size:.76rem;padding:10px 4px}
}
@media (max-height:560px) and (min-width:541px){#lic-overlay{align-items:flex-start}}`;
  function licCss(){if(document.getElementById('lic-css'))return;const st=document.createElement('style');st.id='lic-css';st.textContent=LIC_CSS;(document.head||document.documentElement).appendChild(st)}
  const ICON=(PRODUIT.match(/\p{Extended_Pictographic}/u)||[])[0]||'🔑';
  function shell(){if(overlay)return;licCss();overlay=document.createElement('div');overlay.id='lic-overlay';overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');
    overlay.innerHTML='<div class="lic-card"></div>';(document.body||document.documentElement).appendChild(overlay);setTimeout(()=>scrTick(true),800)}
  // tab : 'key' | 'req' | 'ins' | null (pas d'onglets)
  function box(html,tab,sub){if(!overlay)return;const c=overlay.querySelector('.lic-card');
    const tabs=tab?`<div class="lic-tabs" role="tablist"><button data-tab="key" class="${tab==='key'?'on':''}">🔑 J'ai une clé</button>${canInscr()?`<button data-tab="ins" class="${tab==='ins'?'on':''}">🆕 Inscription</button>`:''}<button data-tab="req" class="${tab==='req'?'on':''}">📨 Demander</button></div>`:'';
    c.innerHTML=`<div class="lic-hd"><div class="lic-logo">${ICON}</div><div><h2>${esc(PRODUIT)}${MODULE?`<span class="lic-chip">${esc(MODULE)}</span>`:''}</h2><p>${esc(sub||'Licence logicielle')}</p></div></div>`+tabs+html+
      `<div class="lic-ft">🔒 Connexion sécurisée · vos données restent sur cet appareil<br><span style="opacity:.8">🛡️ Logiciel protégé : en cas d'utilisation non autorisée (copie, clé invalide, contournement), l'adresse IP, l'appareil et les coordonnées de l'établissement saisies dans le logiciel sont transmises à l'éditeur.</span></div>`;
    c.querySelectorAll('.lic-tabs button').forEach(b=>b.onclick=()=>{const t=b.dataset.tab;if(t==='key')showKey();else if(t==='req')showRequestForm();else{inscrDepuisApp=false;showInscription()}});
    c.querySelectorAll('.lic-eye').forEach(b=>b.onclick=()=>{const i=b.previousElementSibling;i.type=i.type==='password'?'text':'password';b.textContent=i.type==='password'?'👁':'🙈'});
    const k=c.querySelector('.lic-key');if(k){k.maxLength=24;k.addEventListener('input',e=>{const p=k.selectionStart===k.value.length;const v=k.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,20);let o=v.match(/.{1,4}/g)?.join('-')||'';if(p&&!/^delete/.test(e.inputType||'')&&v.length%4===0&&v.length&&v.length<20)o+='-';k.value=o;if(p)k.selectionStart=k.selectionEnd=k.value.length})}
    c.scrollTop=0}
  const F=(lbl,input)=>`<label class="lic-f"><span>${lbl}</span>${input}</label>`;
  const PW=(id,ph,ac)=>`<div class="lic-w"><input id="${id}" class="lic-in" type="password" placeholder="${ph}" autocomplete="${ac}" style="padding-right:52px"><button type="button" class="lic-eye" aria-label="Afficher">👁</button></div>`;
  function showRequestForm(err){clearInterval(pollT);const s=get();
    box(`<p class="lic-lead">Demandez votre licence : elle s'installera <b>automatiquement</b> sur cet appareil dès qu'elle sera accordée.</p>
      ${F('Nom et prénom','<input id="rn" class="lic-in" maxlength="80" autocomplete="name" placeholder="Jean Dupont">')}
      <div class="lic-row">${F('E-mail',`<input id="rm" class="lic-in" type="email" inputmode="email" autocapitalize="off" maxlength="120" autocomplete="email" placeholder="vous@exemple.fr" value="${esc(s.mail||'')}">`)}${F('Téléphone <i style="font-weight:500">(facultatif)</i>','<input id="rt" class="lic-in" type="tel" inputmode="tel" maxlength="30" autocomplete="tel" placeholder="06 12 34 56 78">')}</div>
      ${F('Message','<textarea id="rx" class="lic-in" rows="3" maxlength="1000" placeholder="Entreprise, besoin, nombre d\'appareils…"></textarea>')}
      <button id="rs" class="lic-btn">Envoyer la demande</button><div id="re" class="lic-err">${esc(err||'')}</div>`,'req','Demande de licence');
    overlay.querySelector('#rs').onclick=async()=>{const nom=overlay.querySelector('#rn').value.trim(),mail=overlay.querySelector('#rm').value.trim().toLowerCase(),tel=overlay.querySelector('#rt').value.trim(),msg=overlay.querySelector('#rx').value.trim(),b=overlay.querySelector('#rs'),e=overlay.querySelector('#re');
      if(!nom)return e.textContent='Indiquez votre nom';if(!/^\S+@\S+\.\S+$/.test(mail))return e.textContent='E-mail invalide';
      b.textContent='Envoi…';b.disabled=true;e.textContent='';
      const rid=[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');
      const body={nom,email:mail,produit:PRODUIT,t:Date.now(),statut:'attente',ua:UA(),page:location.origin+location.pathname};if(tel)body.tel=tel;if(msg)body.message=msg;if(MODULE)body.module=MODULE;
      try{const r=await fetch(`${await fbUrl()}/requests/${rid}.json`,{method:'PUT',body:JSON.stringify(body)});if(!r.ok)throw new Error(r.status);
        localStorage.setItem(RKEY,JSON.stringify({rid,mail,t:body.t}));showWaiting()}
      catch(x){b.textContent='Envoyer la demande';b.disabled=false;e.textContent='Envoi impossible ('+(x.message||'réseau')+'). Réessayez plus tard.'}};
  }
  // ── Inscription d'un nouveau client : compte créé par la page + demande envoyée à Licence Pro ──
  const canInscr=()=>typeof window.licInscription==='function';
  let inscrDepuisApp=false;
  function showInscription(err,v){clearInterval(pollT);v=v||{};const s=get();
    box(`<p class="lic-lead">Créez votre compte : dès que l'administrateur l'accepte, <b>l'application s'ouvre toute seule</b> sur cet appareil.</p>
      ${F('Nom et prénom',`<input id="in" class="lic-in" maxlength="60" autocomplete="name" placeholder="Jean Dupont" value="${esc(v.nom||'')}">`)}
      <div class="lic-row">${F('E-mail',`<input id="im" class="lic-in" type="email" inputmode="email" autocapitalize="off" maxlength="120" autocomplete="email" placeholder="vous@exemple.fr" value="${esc(v.email||s.mail||'')}">`)}${F('Téléphone <i style="font-weight:500">(facultatif)</i>',`<input id="it" class="lic-in" type="tel" inputmode="tel" maxlength="30" autocomplete="tel" placeholder="06 12 34 56 78" value="${esc(v.tel||'')}">`)}</div>
      <div class="lic-sep">Vos identifiants</div>
      ${F('Identifiant',`<input id="ii" class="lic-in" maxlength="30" autocapitalize="none" autocomplete="username" spellcheck="false" placeholder="jean.dupont" value="${esc(v.ident||'')}">`)}
      <div class="lic-row">${F('Mot de passe',PW('ip','6 caractères min.','new-password'))}${F('Confirmation',PW('ip2','Retapez-le','new-password'))}</div>
      ${F('Message <i style="font-weight:500">(facultatif)</i>',`<textarea id="ix" class="lic-in" rows="2" maxlength="1000" placeholder="Entreprise, service…">${esc(v.message||'')}</textarea>`)}
      <button id="is" class="lic-btn">Créer mon compte</button><div id="ie" class="lic-err">${esc(err||'')}</div>
      ${inscrDepuisApp?'<button id="ib" class="lic-ln">Annuler</button>':''}`,inscrDepuisApp?null:'ins','Nouveau compte');
    const g=id=>overlay.querySelector('#'+id);
    if(g('ib'))g('ib').onclick=()=>{overlay.remove();overlay=null;inscrDepuisApp=false;recheck(true)};
    g('is').onclick=async()=>{const d={nom:g('in').value.trim(),email:g('im').value.trim().toLowerCase(),tel:g('it').value.trim(),ident:g('ii').value.trim().toLowerCase(),pwd:g('ip').value,message:g('ix').value.trim()},e=g('ie'),b=g('is');
      if(!d.nom)return e.textContent='Indiquez votre nom';if(!/^\S+@\S+\.\S+$/.test(d.email))return e.textContent='E-mail invalide';
      if(!/^[a-z0-9._-]{3,30}$/.test(d.ident))return e.textContent='Identifiant : 3 à 30 caractères (lettres minuscules, chiffres, . _ -)';
      if(d.pwd.length<6)return e.textContent='Mot de passe trop court (6 caractères minimum)';if(d.pwd!==g('ip2').value)return e.textContent='Les deux mots de passe sont différents';
      b.textContent='Création du compte…';b.disabled=true;e.textContent='';
      const rid=[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');
      let acc;try{acc=await window.licInscription({...d,rid})}catch(x){const keep={...d};delete keep.pwd;return showInscription(x.message||'Inscription impossible',keep)}
      b.textContent='Envoi de la demande…';
      const body={type:'inscription',nom:d.nom,email:d.email,produit:PRODUIT,t:Date.now(),statut:'attente',ident:acc.ident,uid:acc.uid,cid:acc.cid,ua:UA(),page:location.origin+location.pathname};
      if(d.tel)body.tel=d.tel;if(d.message)body.message=d.message;if(MODULE)body.module=MODULE;
      try{const r=await fetch(`${await fbUrl()}/requests/${rid}.json`,{method:'PUT',body:JSON.stringify(body)});if(!r.ok)throw new Error(r.status);
        localStorage.setItem(RKEY,JSON.stringify({rid,mail:d.email,t:body.t,type:'inscription',ident:acc.ident}));showWaiting()}
      catch(x){b.textContent='Créer mon compte';b.disabled=false;e.textContent='Votre compte est créé mais la demande n\'a pas pu être envoyée ('+(x.message||'réseau')+'). Prévenez l\'administrateur : il verra votre inscription dans ses clients.'}};
  }
  window.licOuvrirInscription=function(){if(!canInscr())return;inscrDepuisApp=!overlay;shell();showInscription()};
  function showWaiting(info){const q=getReq();if(!q)return showRequestForm();
    box(`<div class="lic-st"><b><span class="lic-spin"></span>${q.type==='inscription'?'Inscription envoyée':'Demande envoyée'}</b>
        <p>Le ${new Date(q.t).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'})} pour <b style="display:inline">${esc(q.mail)}</b>${q.ident?` · identifiant <b style="display:inline">${esc(q.ident)}</b>`:''}.<br>${q.type==='inscription'?'Dès qu\'elle sera acceptée, l\'application s\'ouvrira automatiquement':'Dès qu\'elle sera accordée, votre licence s\'installera automatiquement'}. Vous pouvez laisser cette page ouverte ou revenir plus tard.</p></div>
      <div id="rw" class="lic-mini">${esc(info||'Vérification en cours…')}</div>
      <button id="rk" class="lic-ln">J'ai déjà une clé de licence</button>
      <button id="rc" class="lic-ln ko">Annuler la demande</button>`,null,'En attente de validation');
    overlay.querySelector('#rk').onclick=()=>{clearInterval(pollT);showKey()};
    overlay.querySelector('#rc').onclick=()=>{if(!confirm('Annuler cette demande ?'))return;localStorage.removeItem(RKEY);q.type==='inscription'&&canInscr()?showInscription():showRequestForm()};
    clearInterval(pollT);pollReq();pollT=setInterval(pollReq,10000);
  }
  async function pollReq(){const q=getReq();if(!q||!overlay)return clearInterval(pollT);if(pollBusy)return;pollBusy=true;const w=overlay.querySelector('#rw');
    try{const r=await (await fetch(`${await fbUrl()}/requests/${q.rid}.json?t=${Date.now()}`,{cache:'no-store'})).json();
      if(!r){localStorage.removeItem(RKEY);clearInterval(pollT);return showRequestForm('Votre demande a été clôturée. Vous pouvez en envoyer une nouvelle.')}
      if(r.statut==='refusee'){localStorage.removeItem(RKEY);clearInterval(pollT);const m='Votre demande a été refusée'+(r.motif?' : '+r.motif:'.')+' Vous pouvez contacter le vendeur.';return q.type==='inscription'&&canInscr()?showInscription(m):showRequestForm(m)}
      if(q.type==='inscription'&&r.statut==='accordee'&&!r.cle){clearInterval(pollT);localStorage.removeItem(RKEY);overlay.remove();overlay=null;inscrDepuisApp=false;try{window.licInscriptionOk&&window.licInscriptionOk(q.ident)}catch(e){}return}
      if(r.statut==='accordee'&&r.cle){clearInterval(pollT);if(w)w.textContent='✅ Licence accordée — installation…';
        Object.keys(localStorage).filter(x=>x.startsWith('licSlot_')).forEach(x=>localStorage.removeItem(x));
        const v=await verif(r.email||q.mail,r.cle);
        if(v.ok){save(r.email||q.mail,r.cle,v.expire);applyData(v.data);localStorage.removeItem(RKEY);overlay.remove();overlay=null;inscrDepuisApp=false;watch(v.expire);
          if(q.type==='inscription'){try{window.licInscriptionOk&&window.licInscriptionOk(q.ident)}catch(e){}return}
          licToast('✅ Licence '+PRODUIT+' activée');return}
        return showRefusInstall(r,q,v.msg)}
      if(w)w.textContent='Toujours en attente — dernière vérification à '+new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
    }catch(e){if(w)w.textContent='Hors ligne — nouvelle tentative dans quelques secondes'}
    finally{pollBusy=false}
  }
  // Licence accordée mais refusée à l'installation (ex. limite d'appareils) : écran fixe, réessai uniquement à la demande
  function showRefusInstall(r,q,msg){clearInterval(pollT);
    box(`<div class="lic-st ko"><b>⚠️ Licence accordée, mais non activée ici</b><p><b style="display:inline;color:var(--ko)">${esc(msg||'Validation impossible')}</b><br>Le vendeur doit autoriser cet appareil (ou augmenter le nombre d'appareils de la licence), puis appuyez sur « Réessayer ».</p></div>
      <button id="ry" class="lic-btn">Réessayer</button>
      <div id="rw" class="lic-mini"></div>
      <button id="rk" class="lic-ln">J'ai déjà une clé de licence</button>
      <button id="rn2" class="lic-ln ko">Faire une nouvelle demande</button>`,null,'Installation bloquée');
    overlay.querySelector('#ry').onclick=async()=>{const b=overlay.querySelector('#ry');b.textContent='Vérification…';b.disabled=true;
      Object.keys(localStorage).filter(x=>x.startsWith('licSlot_')).forEach(x=>localStorage.removeItem(x));
      const v=await verif(r.email||q.mail,r.cle);
      if(v.ok){save(r.email||q.mail,r.cle,v.expire);applyData(v.data);localStorage.removeItem(RKEY);overlay.remove();overlay=null;watch(v.expire);licToast('✅ Licence '+PRODUIT+' activée');return}
      b.textContent='Réessayer';b.disabled=false;overlay.querySelector('#rw').textContent='Toujours refusée : '+(v.msg||'')+' ('+new Date().toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})+')'};
    overlay.querySelector('#rk').onclick=()=>showKey();
    overlay.querySelector('#rn2').onclick=()=>{localStorage.removeItem(RKEY);showRequestForm()};
  }
  function licToast(t){licCss();const d=document.createElement('div');d.textContent=t;d.style.cssText='position:fixed;left:50%;top:max(18px,env(safe-area-inset-top));transform:translateX(-50%);z-index:2147483647;background:linear-gradient(135deg,#10b981,#06b6d4);color:#fff;padding:13px 20px;border-radius:16px;font:600 14px -apple-system,system-ui,sans-serif;box-shadow:0 14px 34px rgba(16,185,129,.4);max-width:calc(100vw - 32px);animation:licUp .4s';(document.body||document.documentElement).appendChild(d);setTimeout(()=>d.remove(),4000)}
  // Écran principal : saisie de la clé
  function showKey(msg){clearInterval(pollT);const s=get();
    box(`<p class="lic-lead">Saisissez l'e-mail et la clé reçus pour débloquer l'application sur cet appareil.</p>
      ${F('E-mail',`<input id="lm" class="lic-in" type="email" inputmode="email" autocapitalize="off" autocomplete="email" placeholder="vous@exemple.fr" value="${esc(s.mail||'')}">`)}
      ${F('Clé de licence','<input id="lk" class="lic-in lic-key" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX">')}
      <button id="lb" class="lic-btn">Activer la licence</button>
      <div id="le" class="lic-err">${esc(msg||'')}</div>
      <button id="li" class="lic-alt" style="display:none">🆕 Nouveau client ? Créer mon compte</button>
      <button id="lr" class="lic-ln" style="display:none">Pas encore de licence ? Faire une demande en ligne</button>`,'key','Activation de la licence');
    const g=id=>overlay.querySelector('#'+id);
    g('lr').onclick=()=>showRequestForm();g('li').onclick=()=>{inscrDepuisApp=false;showInscription()};
    if(!canInscr())addEventListener('load',()=>{if(overlay&&canInscr()&&g('lk'))showKey(g('le')&&g('le').textContent)},{once:true});
    const go=async()=>{const m=g('lm').value,k=g('lk').value,b=g('lb');if(!m.trim()||!k.trim())return g('le').textContent='Renseignez l\'e-mail et la clé';
      b.textContent='Vérification…';b.disabled=true;g('le').textContent='';Object.keys(localStorage).filter(x=>x.startsWith('licSlot_')).forEach(x=>localStorage.removeItem(x));const r=await verif(m,k);b.textContent='Activer la licence';b.disabled=false;
      if(r.ok){save(m,k,r.expire);try{localStorage.removeItem('licBak_'+PRODUIT)}catch(e){}clearInterval(lockPoll);applyData(r.data);overlay.remove();overlay=null;watch(r.expire);licToast('✅ Licence '+PRODUIT+' activée')}
      else if(!r.ipb&&g('le'))g('le').textContent=r.msg};
    g('lb').onclick=go;g('lk').addEventListener('keydown',e=>{if(e.key==='Enter')go()});
  }
  // Écran affiché si le logiciel est ouvert sur un domaine non autorisé (copie / piratage)
  function blocked(msg){if(IPBLOCKED&&overlay)return;navOff('block');IPBLOCKED=true;clearInterval(timer);licCss();if(overlay){overlay.remove();overlay=null}
    const o=document.createElement('div');o.id='lic-overlay';o.innerHTML=`<div class="lic-card" style="text-align:center">
      <div class="lic-logo" style="margin:0 auto 14px;background:linear-gradient(135deg,#e11d48,#f97316)">⛔</div>
      <h2 style="margin:0 0 6px">Accès suspendu</h2>
      <p class="lic-lead" style="text-align:center">L'accès à <b>${esc(PRODUIT)}</b>${MODULE?' · '+esc(MODULE):''} a été coupé à distance par l'administrateur pour ce poste.</p>
      ${msg?`<div class="lic-st ko" style="text-align:left"><p style="margin:0">${esc(msg)}</p></div>`:''}
      <p class="lic-mini">L'accès sera rétabli automatiquement dès que l'administrateur le réactivera. <span id="ibChk"></span></p>
      <div class="lic-ft">🔒 Contactez votre fournisseur si vous pensez qu'il s'agit d'une erreur</div></div>`;
    o.dataset.noscr='1';(document.body||document.documentElement).appendChild(o);overlay=o;try{document.body.style.overflow='hidden'}catch(e){}
    clearInterval(rlT);rlT=setInterval(()=>{if(RLFB)checkIpBlock(RLFB)},12000)}
  function pirate(){secuRep('copie',{hint:'Domaine : '+location.hostname});clearInterval(timer);licCss();if(overlay){overlay.remove();overlay=null}
    const o=document.createElement('div');o.id='lic-overlay';o.innerHTML=`<div class="lic-card" style="text-align:center">
      <div class="lic-logo" style="margin:0 auto 14px;background:linear-gradient(135deg,#e11d48,#f97316)">🛡️</div>
      <h2 style="margin:0 0 6px">Copie non autorisée</h2>
      <p class="lic-lead" style="text-align:center">Cette copie de <b>${esc(PRODUIT)}</b> s'exécute sur un domaine non autorisé (<b>${esc(location.hostname||'inconnu')}</b>).<br>Cette tentative (adresse IP, appareil, coordonnées de l'établissement) a été signalée à l'éditeur.<br>Le logiciel est protégé et ne peut fonctionner qu'à partir du site officiel de l'éditeur.</p>
      <div class="lic-ft" style="border:0">© ALIANDpro — tous droits réservés</div></div>`;
    o.dataset.noscr='1';(document.body||document.documentElement).appendChild(o);overlay=o;
    try{document.body.style.overflow='hidden'}catch(e){}}
  function lock(msg,skipReq){
    clearInterval(timer);navOff('lock');
    if(localStorage.getItem('licBak_'+PRODUIT)){clearInterval(lockPoll);lockPoll=setInterval(()=>{if(document.visibilityState==='visible')checkIpBlock()},10000);setTimeout(()=>checkIpBlock(),1500)}
    if(overlay)return;shell();
    if(!skipReq&&getReq())return showWaiting();
    showKey(msg);
  }

  // ── 🖥️ Écran de licence ouvert : signalé EN DIRECT à Licence Pro (présence + activation à distance, sans manipulation du client) ──
  // ecrans/<id> : id aléatoire (128 bits) propre à cet appareil ; seul l'admin liste les écrans, seul l'admin écrit « grant » (e-mail + clé).
  const SCRK='licScreen_'+PRODUIT;let scrN=0,scrBusy=false,scrWas=false,scrTry=0,scrNet=null;
  function scrId(){let w='';try{w=localStorage.getItem(SCRK)||''}catch(e){}
    if(!/^[0-9a-f]{32}$/.test(w)){w=[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');try{localStorage.setItem(SCRK,w)}catch(e){}}return w}
  function scrKind(){const q=x=>overlay&&overlay.querySelector(x);return q('#lk')?'cle':q('#rs')?'demande':q('#is')?'inscription':q('#ry')?'refus':q('#rw')?'attente':'autre'}
  const scrOn=()=>!!(overlay&&!overlay.dataset.noscr&&!IPBLOCKED&&!FRAMED&&document.documentElement.contains(overlay));
  async function scrTick(force){if(scrBusy)return;const on=scrOn();if(!on&&!scrWas)return;scrBusy=true;
    try{const base=`${await fbUrl()}/ecrans/${scrId()}`;
      if(!on){scrWas=false;await fetch(base+'.json',{method:'PATCH',body:JSON.stringify({etat:'ferme',t:Date.now()})});return}
      if(force||!scrWas||scrN%3===0){const s=get(),q=getReq(),id=identite();if(!scrNet)scrNet=await netInfo().catch(()=>({}))||{};
        const b={produit:PRODUIT,t:Date.now(),etat:'ouvert',ecran:scrKind(),ua:UA(),page:(location.origin+location.pathname).slice(0,200),scr:SCR,lang:LANG,tz:DEVTZ};
        if(!scrWas)b.debut=Date.now();if(MODULE)b.module=MODULE;const m=s.mail||(q&&q.mail)||'';if(m)b.mail=String(m).slice(0,120);if(q&&q.rid)b.rid=q.rid;
        if(scrNet.ip)b.ip=String(scrNet.ip).slice(0,60);if(scrNet.loc)b.loc=String(scrNet.loc).slice(0,120);
        Object.keys(id).forEach(k=>b['i_'+k]=id[k]);const msg=overlay.querySelector('.lic-err,#le');if(msg&&msg.textContent)b.msg=msg.textContent.slice(0,200);
        await fetch(base+'.json',{method:'PATCH',body:JSON.stringify(b)});scrWas=true}
      scrN++;
      const g=await (await fetch(base+'/grant.json?t='+Date.now(),{cache:'no-store'})).json();
      if(!g||!g.mail||!g.key||g.t===scrTry)return;scrTry=g.t;
      Object.keys(localStorage).filter(x=>x.startsWith('licSlot_')).forEach(x=>localStorage.removeItem(x));
      const v=await verif(g.mail,g.key);
      if(v.ok){save(g.mail,g.key,v.expire);try{localStorage.removeItem('licBak_'+PRODUIT);localStorage.removeItem(RKEY)}catch(e){}
        clearInterval(lockPoll);clearInterval(pollT);applyData(v.data);if(overlay){overlay.remove();overlay=null}inscrDepuisApp=false;watch(v.expire);scrWas=false;
        licToast('✅ Licence '+PRODUIT+' activée à distance par votre fournisseur');
        await fetch(base+'.json',{method:'PATCH',body:JSON.stringify({etat:'activee',t:Date.now(),fin:Date.now(),mail:g.mail})})}
      else await fetch(base+'.json',{method:'PATCH',body:JSON.stringify({etat:'echec',t:Date.now(),err:String(v.msg||'Validation impossible').slice(0,200)})})
    }catch(e){}finally{scrBusy=false}}
  setInterval(()=>scrTick(),10000);
  addEventListener('pagehide',()=>{if(scrWas&&fbBase)try{fetch(`${fbBase}/ecrans/${scrId()}.json`,{method:'PATCH',keepalive:true,body:JSON.stringify({etat:'ferme',t:Date.now()})})}catch(e){}});

  // ── Transfert de licence entre domaines (COVO Pro ⇄ satellites) ──
  const TRUST=/(^|\.)aliand0810\.github\.io$|(^|\.)covo-trv\.(store|fr)$/i;
  const enc=s=>btoa(unescape(encodeURIComponent(s))).replace(/=+$/,'');
  const dec=s=>decodeURIComponent(escape(atob(s)));
  // 1) À l'arrivée : lire #lic=… , l'enregistrer puis l'effacer de l'adresse
  (function(){const m=location.hash.match(/[#&]lic=([A-Za-z0-9+/_-]+)/);if(!m)return;
    try{const [mail,key]=dec(m[1]).split('|');if(mail&&key)save(mail,key,null)}catch(e){}
    const h=location.hash.replace(/[#&]lic=[^&]*/,'').replace(/^&/,'#');
    history.replaceState(null,'',location.pathname+location.search+(h==='#'?'':h));
  })();
  // 2) Au départ : ajouter la licence aux liens vers les autres domaines de confiance
  function withLic(url){try{const u=new URL(url,location.href);const s=get();
    if(!s.mail||u.origin===location.origin||!TRUST.test(u.hostname))return url;
    const t='lic='+enc(s.mail+'|'+s.key);u.hash=u.hash&&u.hash.length>1?u.hash+'&'+t:t;return u.href}catch(e){return url}}
  window.licenceLink=withLic;
  document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[href]');if(a&&!overlay){const o=a.href,n=withLic(o);if(n!==o){a.href=n;setTimeout(()=>a.href=o,500)}}},true);
  const _open=window.open;window.open=function(u,...r){return _open.call(window,u?withLic(String(u)):u,...r)};

  // ── Onglets non inclus dans la licence : grisés + 🔒 + « Demander l'accès » ──
  let TOFF=[],TNOMS={},tTimer=null;
  const tSel=id=>id==='__print'?'[onclick*="print" i],[onclick*="imprim" i],[data-action*="print" i]':['Tab','Mobile','View','Page','Section','Screen'].flatMap(f=>[`[onclick*="${f}('${id}'"]`,`[onclick*='${f}("${id}"']`]).concat([`[data-tab="${id}"]`,`[data-view="${id}"]`,`#tab-btn-${id}`]).join(',');
  const tName=id=>id==='__print'?'Imprimer':TNOMS[id]||id.replace(/^tab-/,'').replace(/[-_]/g,' ').replace(/^./,c=>c.toUpperCase());
  function tabLock(x){TOFF=(x&&Array.isArray(x.ongletsOff))?x.ongletsOff.filter(i=>/^[\w-]{1,60}$/.test(i)):[];TNOMS=(x&&x.ongletsNoms)||{};tabPaint()}
  function tabPaint(){if(!document.head)return setTimeout(tabPaint,200);
    let st=document.getElementById('licTabCss');if(!st){st=document.createElement('style');st.id='licTabCss';document.head.appendChild(st)}
    st.textContent=(TOFF.length?TOFF.map(id=>tSel(id)+'{filter:grayscale(1)!important;opacity:.5!important;position:relative!important;cursor:not-allowed!important}').join('\n'):'')+
      (TOFF.includes('__print')?'@media print{body>*{display:none!important}body::after{content:"🔒 L\'impression n\'est pas incluse dans votre licence '+PRODUIT.replace(/"/g,'')+'.";display:block;font:20px system-ui,sans-serif;padding:40px;text-align:center}}':'')+
      '.lic-lockb{position:absolute;top:-5px;right:-5px;font-size:10px;line-height:1;background:#111827;border:1px solid #475569;border-radius:99px;padding:2px 3px;pointer-events:none;z-index:3;filter:none}'+
      '.lic-tab-locked{position:relative!important;min-height:240px}.lic-tab-locked>*:not(.lic-tab-ov){filter:blur(4px) grayscale(1);pointer-events:none!important;user-select:none}'+
      '.lic-tab-ov{position:absolute;inset:0;z-index:60;display:flex;justify-content:center;align-items:flex-start;padding:60px 16px;font-family:system-ui,sans-serif}';
    document.querySelectorAll('.lic-lockb').forEach(b=>{if(!TOFF.some(id=>b.parentElement&&b.parentElement.matches(tSel(id))))b.remove()});
    document.querySelectorAll('.lic-tab-locked').forEach(c=>{if(!TOFF.includes(c.dataset.licTab)){c.classList.remove('lic-tab-locked');const o=c.querySelector(':scope>.lic-tab-ov');if(o)o.remove()}});
    TOFF.forEach(id=>{document.querySelectorAll(tSel(id)).forEach(b=>{if(!b.querySelector(':scope>.lic-lockb')){const s=document.createElement('span');s.className='lic-lockb';s.textContent='🔒';b.appendChild(s)}});
      const c=[document.getElementById(id),document.getElementById('tab-'+id)].find(e=>e&&!e.matches(tSel(id))&&!/^(BUTTON|A|LI)$/.test(e.tagName));
      if(c&&!c.querySelector(':scope>.lic-tab-ov')){c.classList.add('lic-tab-locked');c.dataset.licTab=id;const o=document.createElement('div');o.className='lic-tab-ov';
        o.innerHTML=`<div style="max-width:340px;text-align:center;background:#111827;color:#eef2ff;border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:22px;box-shadow:0 20px 50px rgba(0,0,0,.35)"><div style="font-size:30px">🔒</div><b style="display:block;margin:6px 0">« ${esc(tName(id))} » n'est pas inclus</b><div style="font-size:13px;color:#94a3b8;margin-bottom:14px">Cet onglet n'est pas compris dans votre licence ${esc(PRODUIT)}.</div><button type="button" style="padding:11px 16px;border:0;border-radius:12px;background:linear-gradient(135deg,#7c3aed,#06b6d4);color:#fff;font:700 14px system-ui,sans-serif;cursor:pointer">Demander l'accès</button></div>`;
        o.querySelector('button').onclick=()=>askTab(id);c.appendChild(o)}})}
  // Impression bloquée : window.print() et Ctrl/Cmd+P
  (function(){const _p=window.print;window.print=function(){if(TOFF.includes('__print'))return askTab('__print');return _p.apply(window,arguments)}})();
  addEventListener('keydown',e=>{if(TOFF.includes('__print')&&(e.ctrlKey||e.metaKey)&&(e.key==='p'||e.key==='P')){e.preventDefault();e.stopImmediatePropagation();askTab('__print')}},true);
  document.addEventListener('click',e=>{if(!TOFF.length||!e.target.closest)return;const t=e.target.closest('[onclick],[data-tab],[data-view],[data-action],[id^="tab-btn-"]');if(!t)return;
    const id=TOFF.find(i=>t.matches(tSel(i)));if(!id)return;e.preventDefault();e.stopImmediatePropagation();askTab(id)},true);
  try{new MutationObserver(()=>{if(!TOFF.length)return;clearTimeout(tTimer);tTimer=setTimeout(tabPaint,250)}).observe(document.documentElement,{childList:true,subtree:true})}catch(e){}
  function askTab(id){const s=get(),k='licTabReq_'+PRODUIT+'_'+id,sent=+(localStorage.getItem(k)||0),nm=tName(id);
    const ov=document.createElement('div');ov.style.cssText='position:fixed;inset:0;z-index:2147483646;background:rgba(7,11,22,.7);backdrop-filter:blur(4px);display:flex;align-items:flex-end;justify-content:center;font-family:system-ui,sans-serif';
    const inp='width:100%;box-sizing:border-box;padding:12px;border-radius:12px;border:1px solid #334155;background:#0b1220;color:#fff;font:16px system-ui,sans-serif;margin-top:8px';
    ov.innerHTML=`<div style="width:min(440px,100%);background:#111827;color:#eef2ff;border:1px solid rgba(255,255,255,.1);border-radius:22px 22px 0 0;padding:22px 20px calc(20px + env(safe-area-inset-bottom))">
      <div style="display:flex;gap:10px;align-items:center"><div style="font-size:28px">🔒</div><div style="flex:1"><b style="font-size:16px">${id==='__print'?'L\'impression n\'est pas incluse':'« '+esc(nm)+' » n\'est pas inclus'}</b><div style="font-size:12px;color:#8b93b0">${esc(PRODUIT)} · demande d'accès</div></div><button data-x style="background:rgba(255,255,255,.08);border:0;color:#fff;width:34px;height:34px;border-radius:10px;cursor:pointer">✕</button></div>
      ${sent&&Date.now()-sent<864e5?'<p style="margin:16px 0 0;font-size:14px;color:#6ee7b7">✔ Votre demande a déjà été envoyée. L\'accès se débloquera automatiquement dès qu\'il sera accordé.</p>':`
      <p style="font-size:13px;color:#cbd5e1;margin:14px 0 4px">Choisissez les accès à demander : ils se débloqueront automatiquement dès qu'ils seront ajoutés à votre licence.</p>
      <div data-l style="display:flex;flex-wrap:wrap;gap:6px;margin:8px 0">${TOFF.map(i=>`<label style="display:flex;align-items:center;gap:6px;padding:7px 11px;border-radius:999px;border:1px solid #334155;background:#0b1220;font-size:13px;cursor:pointer"><input type="checkbox" value="${esc(i)}" ${i===id?'checked':''} style="accent-color:#7c3aed">${i==='__print'?'🖨️ ':'🔒 '}${esc(tName(i))}</label>`).join('')}</div>
      <input data-n placeholder="Nom et prénom" maxlength="80" style="${inp}"><input data-t type="tel" placeholder="Téléphone (facultatif)" maxlength="30" style="${inp}">
      <textarea data-m rows="3" maxlength="1000" placeholder="Message (facultatif)" style="${inp};resize:vertical">Bonjour, je souhaite obtenir cet accès dans ${esc(PRODUIT)}.</textarea>
      <button data-go style="width:100%;margin-top:12px;padding:13px;border:0;border-radius:12px;background:linear-gradient(135deg,#7c3aed,#06b6d4);color:#fff;font:700 15px system-ui,sans-serif;cursor:pointer">Demander l'accès</button><div data-r style="margin-top:10px;font-size:13px;text-align:center"></div>`}</div>`;
    document.body.appendChild(ov);const q=x=>ov.querySelector(x);ov.onclick=e=>{if(e.target===ov)ov.remove()};q('[data-x]').onclick=()=>ov.remove();
    if(q('[data-go]'))q('[data-go]').onclick=async()=>{const ids=[...ov.querySelectorAll('[data-l] input:checked')].map(i=>i.value);
      if(!ids.length){q('[data-r]').style.color='#fda4af';q('[data-r]').textContent='Cochez au moins un accès.';return}
      q('[data-go]').disabled=true;q('[data-go]').textContent='Envoi…';
      try{for(const oid of ids){const rid=[...crypto.getRandomValues(new Uint8Array(12))].map(b=>b.toString(16).padStart(2,'0')).join('');
        const r=await fetch(`${await fbUrl()}/requests/${rid}.json`,{method:'PUT',body:JSON.stringify({email:s.mail||'',nom:q('[data-n]').value.trim().slice(0,80)||undefined,tel:q('[data-t]').value.trim().slice(0,30),produit:PRODUIT,module:MODULE||'',t:Date.now(),message:q('[data-m]').value.trim().slice(0,1000),onglet:oid,ongletNom:tName(oid),statut:'attente',ua:UA(),page:location.href.split('#')[0].slice(0,200)})});
        if(!r.ok)throw 0;localStorage.setItem('licTabReq_'+PRODUIT+'_'+oid,Date.now())}q('[data-r]').style.color='#6ee7b7';q('[data-r]').textContent='✔ Demande envoyée. L\'accès se débloquera automatiquement dès qu\'il sera accordé.';q('[data-go]').textContent='Envoyée'}
      catch(e){q('[data-r]').style.color='#fda4af';q('[data-r]').textContent='Envoi impossible pour le moment. Réessayez plus tard.';q('[data-go]').disabled=false;q('[data-go]').textContent='Réessayer'}}}
  window.licenceAskTab=askTab;

  // ── Service après-vente : bouton 🛟 visible uniquement si le SAV est inclus dans la licence ──
  // Conversation dans l'application (Firebase « support/<id>/msgs ») + WhatsApp / e-mail / téléphone
  let savBtn=null,savPanel=null,savPoll=null,savBg=null,savView='home',savTid=null;
  const SKEY='licSav_'+PRODUIT,myT=()=>{try{return JSON.parse(localStorage.getItem(SKEY)||'[]')}catch(e){return[]}},
    seen=t=>+(localStorage.getItem('licSavSeen_'+t)||0),markSeen=t=>localStorage.setItem('licSavSeen_'+t,Date.now());
  const waNum=v=>{let d=String(v||'').replace(/[^\d]/g,'');if(/^0\d{9}$/.test(d))d='33'+d.slice(1);return d};
  const fmt=t=>new Date(t).toLocaleString('fr-FR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
  async function getT(tid){try{return await (await fetch(`${await fbUrl()}/support/${tid}.json?t=${Date.now()}`,{cache:'no-store'})).json()}catch(e){return null}}
  // images jointes (captures d'écran) dans le SAV
  const IMGRX=/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;
  // pièces jointes SAV : images (compressées) + fichiers (PDF, Word, Excel, texte…, 2 Mo max chacun)
  const FILERX=/^data:[\w.+-]+\/[\w.+-]+;base64,[A-Za-z0-9+/=]+$/,FMAX=2*1024*1024;let SATT={img:[],files:[]};
  const fIcon=(n,t)=>/pdf/i.test(t+n)?'📕':/(word|\.docx?$|opendocument\.text)/i.test(t+n)?'📘':/(sheet|excel|\.xlsx?$|\.csv$)/i.test(t+n)?'📗':/(zip|rar|7z)/i.test(t+n)?'🗜️':/^video/.test(t)?'🎬':/^audio/.test(t)?'🎵':/^text/.test(t)?'📄':'📎';
  const fSize=b=>b<1024?b+' o':b<1048576?Math.round(b/1024)+' Ko':(b/1048576).toFixed(1)+' Mo';
  const fSafe=f=>f&&typeof f.d==='string'&&FILERX.test(f.d)?{n:String(f.n||'fichier').replace(/[\\/:*?"<>|]/g,'_').slice(0,80),t:String(f.t||''),s:+f.s||0,d:/^data:(text\/html|image\/svg|application\/(x-)?javascript)/i.test(f.d)?f.d.replace(/^data:[^;]+/,'data:application/octet-stream'):f.d}:null;
  const readData=f=>new Promise((ok,ko)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=ko;r.readAsDataURL(f)});
  async function savAddFile(f){if(SATT.img.length+SATT.files.length>=6)return alert('6 pièces jointes maximum par message');
    if(/^image\//.test(f.type)&&!/svg/.test(f.type)){SATT.img.push(await imgShrink(await readData(f)));return}
    if(f.size>FMAX)return alert('« '+f.name+' » dépasse 2 Mo — envoyez-le par e-mail ou WhatsApp.');
    SATT.files.push({n:f.name,t:f.type||'application/octet-stream',s:f.size,d:await readData(f)})}
  // pièces jointes archivées sur le Google Drive de l'éditeur (lien seul)
  const GDID=/^[\w-]{10,120}$/;
  function driveHTML(A){A=(Array.isArray(A)?A:[]).filter(x=>x&&GDID.test(x.id||''));
    return A.map(x=>x.img?`<a href="https://drive.google.com/file/d/${x.id}/view" target="_blank" rel="noopener"><img src="https://drive.google.com/thumbnail?id=${x.id}&sz=w800" referrerpolicy="no-referrer" loading="lazy" alt="Capture" style="display:block;margin-top:8px;max-width:220px;width:100%;min-height:60px;border-radius:10px;background:rgba(0,0,0,.2)"></a>`
      :`<a href="https://drive.google.com/file/d/${x.id}/view" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:8px;margin-top:8px;padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.25);color:inherit;text-decoration:none;font-size:13px"><span style="font-size:20px">${fIcon(x.n||'',x.t||'')}</span><span style="min-width:0;flex:1"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.n||'fichier')}</b><small style="opacity:.75">${fSize(+x.s||0)} · ouvrir</small></span>↗</a>`).join('')}
  function attHTML(k){const im=(Array.isArray(k.img)?k.img:[]).filter(u=>IMGRX.test(u)),fl=(Array.isArray(k.files)?k.files:[]).map(fSafe).filter(Boolean);
    return im.map(u=>`<img data-z src="${u}" style="display:block;margin-top:8px;max-width:220px;width:100%;border-radius:10px;cursor:zoom-in">`).join('')
      +fl.map(x=>`<a href="${x.d}" download="${esc(x.n)}" style="display:flex;align-items:center;gap:8px;margin-top:8px;padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.25);color:inherit;text-decoration:none;font-size:13px"><span style="font-size:20px">${fIcon(x.n,x.t)}</span><span style="min-width:0;flex:1"><b style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.n)}</b><small style="opacity:.75">${fSize(x.s)} · télécharger</small></span>⬇️</a>`).join('')+driveHTML(k.drive)}
  // zone « pièces jointes » (formulaire et conversation)
  function attZone(el,onChange){const draw=()=>{const all=[...SATT.img.map((u,i)=>({k:'img',i,h:`<img src="${u}" style="width:44px;height:34px;object-fit:cover;border-radius:6px">`})),...SATT.files.map((x,i)=>({k:'files',i,h:`<span style="font-size:18px">${fIcon(x.n,x.t)}</span><span style="max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.n)}</span>`}))];
      el.innerHTML=all.map(a=>`<span style="display:inline-flex;align-items:center;gap:6px;padding:4px 6px 4px 4px;border-radius:9px;background:#1f2937;font-size:12px">${a.h}<button data-rm="${a.k}:${a.i}" style="border:0;background:none;color:#fda4af;cursor:pointer;font-size:13px">✕</button></span>`).join('');el.style.display=all.length?'flex':'none';
      el.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{const[k,i]=b.dataset.rm.split(':');SATT[k].splice(+i,1);draw();onChange&&onChange()});onChange&&onChange()};draw();return draw}
  async function attPickFiles(draw){const i=document.createElement('input');i.type='file';i.multiple=true;i.accept='image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.odt,.ods,.zip';i.onchange=async()=>{for(const f of i.files)await savAddFile(f);draw()};i.click()}
  // 📸 capture : le panneau SAV se range, un bouton flottant permet de naviguer jusqu'à la bonne page puis de capturer
  let SHOTMODE=false,shotBar=null;
  const H2C='https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
  const loadH2C=()=>window.html2canvas?Promise.resolve(window.html2canvas):new Promise((ok,ko)=>{const sc=document.createElement('script');sc.src=H2C;sc.onload=()=>window.html2canvas?ok(window.html2canvas):ko(new Error('h2c'));sc.onerror=()=>ko(new Error('h2c'));document.head.appendChild(sc)});
  async function pageShot(){// capture de la page visible, sans autorisation (ordinateur et mobile)
    const h2c=await loadH2C();const cv=await h2c(document.documentElement,{x:scrollX,y:scrollY,width:innerWidth,height:innerHeight,windowWidth:innerWidth,windowHeight:innerHeight,scale:Math.min(devicePixelRatio||1,2),useCORS:true,logging:false,backgroundColor:getComputedStyle(document.body).backgroundColor||'#fff',ignoreElements:el=>!!(el.hasAttribute&&el.hasAttribute('data-licshot'))});
    return cv.toDataURL('image/jpeg',.9)}
  function shotFlash(){const f=document.createElement('div');f.setAttribute('data-licshot','');f.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#fff;opacity:.85;pointer-events:none;transition:opacity .45s';document.body.appendChild(f);requestAnimationFrame(()=>requestAnimationFrame(()=>{f.style.opacity='0'}));setTimeout(()=>f.remove(),500)}
  function shotEnd(){SHOTMODE=false;if(shotBar){shotBar.remove();shotBar=null}if(savPanel)savPanel.style.display='flex';if(savBtn)savBtn.style.display=''}
  function attShotAdd(draw){if(SATT.img.length+SATT.files.length>=6)return alert('6 pièces jointes maximum');
    SHOTMODE=true;if(savPanel)savPanel.style.display='none';if(savBtn)savBtn.style.display='none';
    loadH2C().catch(()=>{});// préchargement
    const b=shotBar=document.createElement('div');b.setAttribute('data-licshot','');
    b.style.cssText='position:fixed;left:50%;bottom:calc(18px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:2147483646;display:flex;flex-direction:column;align-items:center;gap:8px;font-family:system-ui,sans-serif;touch-action:none;max-width:calc(100vw - 24px)';
    b.innerHTML=`<div data-tip style="background:rgba(17,24,39,.92);color:#e5e7eb;font-size:12.5px;line-height:1.35;padding:8px 12px;border-radius:12px;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,.35)">Allez sur la page à montrer au SAV,<br>puis appuyez sur <b>📸 Capturer</b> <span style="opacity:.7">· déplaçable</span></div>
      <div style="display:flex;gap:8px;align-items:center"><button data-cap type="button" style="border:0;border-radius:999px;padding:13px 22px;background:linear-gradient(135deg,#7c3aed,#06b6d4);color:#fff;font:800 15px system-ui,sans-serif;white-space:nowrap;box-shadow:0 10px 30px rgba(124,58,237,.45);cursor:pointer;animation:licPulse 1.8s infinite">📸 Capturer cette page</button><button data-x type="button" title="Annuler" style="border:0;border-radius:999px;width:44px;height:44px;background:rgba(17,24,39,.92);color:#fda4af;font:700 16px system-ui;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.35)">✕</button></div>`;
    document.body.appendChild(b);
    // déplacement au doigt / à la souris
    let d=null,moved=false;b.addEventListener('pointerdown',e=>{const r=b.getBoundingClientRect();d={x:e.clientX-r.left,y:e.clientY-r.top,sx:e.clientX,sy:e.clientY};moved=false});
    addEventListener('pointermove',e=>{if(!d||!shotBar)return;if(!moved&&Math.hypot(e.clientX-d.sx,e.clientY-d.sy)<6)return;moved=true;b.style.transform='none';b.style.bottom='auto';
      b.style.left=Math.min(Math.max(e.clientX-d.x,4),innerWidth-b.offsetWidth-4)+'px';b.style.top=Math.min(Math.max(e.clientY-d.y,4),innerHeight-b.offsetHeight-4)+'px'});
    addEventListener('pointerup',()=>{d=null;setTimeout(()=>{moved=false},30)});
    b.querySelector('[data-x]').onclick=()=>{if(!moved)shotEnd()};
    b.querySelector('[data-cap]').onclick=async e=>{if(moved)return;const btn=e.currentTarget;btn.disabled=true;btn.textContent='⏳ Capture…';
      let u=null;try{b.style.visibility='hidden';await new Promise(r=>setTimeout(r,60));u=await pageShot()}catch(_){}
      if(!u&&canShotC()){try{u=await savShot()}catch(_){}}// secours : capture d'écran du navigateur
      b.style.visibility='';
      if(!u){btn.disabled=false;btn.textContent='📸 Capturer cette page';alert('Capture impossible sur cet appareil.\nFaites une capture avec le raccourci de votre appareil, puis joignez-la avec 📎.');return}
      shotFlash();try{SATT.img.push(await imgShrink(u))}catch(_){}shotEnd();draw()};
  }
  async function attPaste(e,draw){const it=[...(e.clipboardData||{}).items||[]].filter(x=>x.kind==='file');if(!it.length)return;e.preventDefault();for(const x of it)await savAddFile(x.getAsFile());draw()}
  const canShotC=()=>!!(navigator.mediaDevices&&navigator.mediaDevices.getDisplayMedia);
  const attBar=(BTN)=>`<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><button data-af type="button" style="${BTN};background:#1f2937;padding:8px 12px;font-size:13px">📎 Joindre un fichier</button><button data-as type="button" style="${BTN};background:#1f2937;padding:8px 12px;font-size:13px">📸 Capturer une page</button></div><div data-al style="display:none;flex-wrap:wrap;gap:6px;margin-top:8px"></div>`;
  function imgShrink(src){return new Promise((ok,ko)=>{const im=new Image();im.onload=()=>{const k=Math.min(1,1600/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=Math.round(im.width*k);c.height=Math.round(im.height*k);const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);let q=.8,u=c.toDataURL('image/jpeg',q);while(u.length>700000&&q>.4){q-=.1;u=c.toDataURL('image/jpeg',q)}ok(u)};im.onerror=ko;im.src=src})}
  async function savShot(){const st=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});const v=document.createElement('video');v.srcObject=st;v.muted=true;await v.play();await new Promise(r=>setTimeout(r,450));const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);st.getTracks().forEach(t=>t.stop());return c.toDataURL('image/png')}
  function imgZoom(u){if(!IMGRX.test(u))return;const o=document.createElement('div');o.style.cssText='position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.9);display:flex;align-items:center;justify-content:center;padding:16px;cursor:zoom-out';const i=document.createElement('img');i.src=u;i.style.cssText='max-width:100%;max-height:100%;border-radius:10px';o.appendChild(i);o.onclick=()=>o.remove();document.body.appendChild(o)}
  const msgsOf=t=>[{from:'client',text:t.message,t:t.t,img:t.img,files:t.files,drive:t.drive},...Object.values(t.msgs||{})].filter(m=>m&&m.text).sort((a,b)=>a.t-b.t);
  // ── ✍️ Assistant d'écriture : 🎤 dictée vocale, ✨ correction, 🪄 reformulation ──
  // waBind(textarea, conteneur, {role:'sav'|'client', btn:'style inline', cls:'classe', note:true})
  const WA_SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  // commandes vocales : « virgule », « point » (en fin de phrase), « point d'interrogation », « à la ligne »…
  const WL='(?<!\\p{L})',WR='(?!\\p{L})';
  const WA_CMD=[[`\\s*${WL}point (?:d'|d’)interrogation${WR}`,'?'],[`\\s*${WL}point (?:d'|d’)exclamation${WR}`,'!'],[`\\s*${WL}points? de suspension${WR}`,'…'],[`\\s*${WL}point[- ]virgule${WR}`,';'],[`\\s*${WL}deux[- ]points${WR}`,':'],[`\\s*${WL}virgule${WR}`,','],
    [`\\s*${WL}point (?:à la ligne|à la ligne suivante)${WR}\\s*`,'.\n'],[`\\s*${WL}(?:à la ligne|retour à la ligne|nouvelle ligne|nouveau paragraphe)${WR}\\s*`,'\n'],[`\\s*${WL}point(?: final)?\\s*$`,'.']].map(([r,v])=>[new RegExp(r,'giu'),v]);
  function waCmd(t){t=String(t||'');WA_CMD.forEach(([r,v])=>{t=t.replace(r,v)});return t}
  function waTidy(t){t=String(t||'').replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\s+([,.…])/g,'$1').replace(/\s*([?!:;])/g,' $1').replace(/([,.;:!?…])(?=[^\s\d.,!?…)»"'\n])/g,'$1 ')
      .replace(/(^|[.!?…]\s+|\n)([a-zàâçéèêëîïôûùüÿœ])/g,(m,a,b)=>a+b.toUpperCase()).replace(/\bi\b/g,'I').trim();
    t=t.replace(/ ([?!:;])/g,' $1');if(t&&!/[.!?…:)»"]$/.test(t))t+='.';return t}
  async function waLT(t){const r=await fetch('https://api.languagetool.org/v2/check',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'language=fr&text='+encodeURIComponent(t)});
    if(!r.ok)throw new Error('correcteur indisponible');const j=await r.json();let out=t,n=0;
    (j.matches||[]).filter(m=>m.replacements&&m.replacements.length).sort((a,b)=>b.offset-a.offset).forEach(m=>{out=out.slice(0,m.offset)+m.replacements[0].value+out.slice(m.offset+m.length);n++});return{t:out,n}}
  // ── 🪄 Reformulation : remplace les tournures familières par des phrases plus soignées (plusieurs versions) ──
  const WA_L='(?<!\\p{L})',WA_R='(?!\\p{L})';
  const WA_RW=[
   ["(?:ça|ca|sa) (?:ne )?(?:marche|fonctionne) (?:pas|plus)",["cela ne fonctionne pas","cela ne fonctionne plus correctement","le logiciel ne fonctionne pas comme prévu"]],
   ["(?:ça|ca) (?:bug|beug|bugue|plante|crash)e?",["le logiciel rencontre une erreur","l'application se bloque","une erreur se produit"]],
   ["(?:ça|ca) marche",["cela fonctionne","tout fonctionne correctement","c'est opérationnel"]],
   ["j'ai (?:un |une )?(?:petit |gros )?(?:souci|soucis|problème|probleme|pb|bug|beug)",["je rencontre un problème","je constate un dysfonctionnement","je fais face à une difficulté"]],
   ["(?:un |le )?(?:bug|beug)",["un dysfonctionnement","une anomalie","une erreur"]],
   ["est-ce que vous (?:pouvez|pourriez)|vous pouvez|tu peux|tu pourrais|pouvez-vous|peux-tu",["pourriez-vous","serait-il possible de","auriez-vous la possibilité de"]],
   ["je veux|je voudrais|j'veux",["je souhaiterais","j'aimerais","je voudrais"]],
   ["(?:il )?y(?: |')a",["il y a"]],
   ["(?<!il )faut",["il faut"]],["il faut(?! que)",["il faut","il est nécessaire de","je vous invite à"]],["ne fonctionne plus(?! correctement)",["ne fonctionne plus","a cessé de fonctionner","ne répond plus"]],["ne fonctionne pas(?! correctement| comme)",["ne fonctionne pas","ne fonctionne pas correctement","présente un dysfonctionnement"]],["je voudrais savoir|je veux savoir",["j'aimerais savoir","pourriez-vous m'indiquer","je souhaiterais savoir"]],["comment (?:faire|faut-il faire) pour",["comment procéder pour","quelle est la marche à suivre pour","comment faire pour"]],["merci pour",["merci pour","je vous remercie pour","un grand merci pour"]],["je n'arrive pas à",["je n'arrive pas à","je ne parviens pas à","il m'est impossible de"]],
   ["je (?:vais )?regarde(?:r)?(?: ça| ca)?",["je vais examiner cela","je m'en occupe","je vais vérifier cela"]],
   ["je vous tiens au jus",["je vous tiens informé","je reviens vers vous rapidement"]],
   ["c'est bon",["c'est réglé","le problème est résolu","tout est rentré dans l'ordre"]],
   ["pas de (?:souci|soucis|problème|probleme|pb)",["avec plaisir","bien entendu","aucun problème"]],
   ["(?:ok|okay|oki|d'acc|dac)",["d'accord,","très bien,","entendu,"]],
   ["(?:asap|au plus vite|vite fait)",["dans les plus brefs délais","dès que possible","rapidement"]],
   ["(?:super|top|génial|nickel)",["parfait","excellent","très bien"]],
   ["(?:le|ce) truc",["cet élément","cette fonction"]],
   ["désolée?",["je vous prie de nous excuser pour la gêne occasionnée","nous sommes désolés pour ce désagrément"],"sav"],
   ["désolée?|dsl",["je suis désolé","toutes mes excuses"],"client"],
   ["svp|stp|s'te plait|s'il te plaît",["s'il vous plaît"]],["merci beaucoup|merci bcp|mci",["je vous remercie","merci beaucoup"]],
   ["pk|pq",["pourquoi"]],["jsp|j'sais pas|je sais pas",["je ne sais pas"]],["bcp",["beaucoup"]],["pb",["problème"]],["rdv",["rendez-vous"]],["tt",["tout"]],["qd",["quand"]],["mtn|maintenant",["à présent","maintenant"]],["bisous|bises|biz",[""]],
   ["(?:je|j') (?:arrive|parviens) pas",["je n'arrive pas","je ne parviens pas"]],
   ["(?:ça|ca) s'(\\p{L}+) pas",["cela ne s'$1 pas"]],["(?:ça|ca) (\\p{L}+) pas",["cela ne $1 pas"]],
   ["(je|il|elle|on|ils|elles) (\\p{L}+) pas",["$1 ne $2 pas"]],["(?<!ne |n')s'(\\p{L}+) pas",["ne s'$1 pas"]],["(?<!ne |n'|s')(marche|fonctionne|imprime|affiche|ouvre|charge|démarre|répond|s'allume|enregistre|synchronise)(nt)? pas",["ne $1$2 pas"]],["(je|il|elle|on|ils|elles) s'(\\p{L}+) pas",["$1 ne s'$2 pas"]],
   ["(?:ça|ca)",["cela"]]].map(([r,a,role])=>[new RegExp(WA_L+'(?:'+r+')'+WA_R,'giu'),a,role]);
  const WA_OPENS={sav:["Bonjour,","Bonjour, et merci pour votre message.","Bonjour, merci de nous avoir contactés."],client:["Bonjour,","Bonjour, j'espère que vous allez bien.","Bonjour à l'équipe du SAV,"]};
  const WA_CLOSES={sav:["N'hésitez pas à revenir vers nous si besoin.\nCordialement,\nLe service après-vente","Nous restons à votre disposition pour toute question.\nBien cordialement,\nLe service après-vente","Je reste disponible si le problème persiste.\nCordialement,\nLe service après-vente"],
    client:["Merci d'avance pour votre aide.\nCordialement.","Je vous remercie par avance pour votre retour.\nBien cordialement.","Dans l'attente de votre réponse, je vous remercie.\nCordialement."]};
  // retire salutation / formule de fin déjà présentes (pour pouvoir proposer une autre version)
  function waStrip(t){t=t.trim();const O=[...WA_OPENS.sav,...WA_OPENS.client].sort((a,b)=>b.length-a.length);
    for(const o of O)if(t.startsWith(o)){t=t.slice(o.length).trim();break}
    t=t.replace(/^(bonjour|bonsoir|salut|hello|coucou)\s*[,!.]?\s*/i,'');
    for(const c of [...WA_CLOSES.sav,...WA_CLOSES.client]){const i=t.lastIndexOf(c.split('\n')[0]);if(i>=0&&i>t.length-c.length-5){t=t.slice(0,i).trim();break}}
    t=t.replace(/\n*\s*(cordialement|bien cordialement|bonne journée|bonne soirée|merci d'avance|merci par avance)[\s\S]{0,60}$/i,'').trim();return t}
  function waRephrase(t,role,v){let n=0;WA_RW.forEach(([r,a,rl])=>{if(rl&&rl!==role)return;t=t.replace(r,(m,...g)=>{n++;let out=a[v%a.length].replace(/\$(\d)/g,(_,k)=>g[k-1]||'');
      if(/^\p{Lu}/u.test(m)&&out)out=out[0].toUpperCase()+out.slice(1);return out})});
    t=t.replace(/(?<!\p{L})ne ([aeiouhéèêàâîôûy])/giu,"n'$1").replace(/\s{2,}/g,' ').replace(/ ([,.])/g,'$1').replace(/,\s*,/g,',').replace(/,\s*([.!?])/g,'$1')
      .replace(/[.,\s]*merci(?: beaucoup| bien)?\s*[.!]*\s*$/i,'').replace(/(problème|dysfonctionnement|difficulté) (je|j'|le|la|les|il|elle|mon|ma|mes|on|depuis|quand)(?!\p{L})/gu,'$1 : $2');
    t=t.split('\n').map(L=>L.split(/(?<=[.!?…])\s+/).map(x=>/^(pourriez-vous|serait-il possible|auriez-vous|est-ce que|pouvez-vous|avez-vous|savez-vous|comment|pourquoi|quand|où|quel|quelle|quels|quelles)(?!\p{L})/iu.test(x)?x.replace(/\s*[.!]?$/,'\u00a0?'):x).join(' ')).join('\n');return{t,n}}
  function waPolite(t,role,v){v=v||0;const R=role==='sav'?'sav':'client';return WA_OPENS[R][v%3]+'\n\n'+t.trim()+'\n\n'+WA_CLOSES[R][v%3]}
  function waBind(ta,host,o){if(!ta||!host)return;o=o||{};const role=o.role||'client';let rec=null,on=false,hist=[],wv=0,wsrc='',wlast=null;
      const grow=()=>{const mx=Math.round(innerHeight*(o.max||.5));ta.style.height='auto';const h=Math.max(ta.scrollHeight+2,o.min||0);ta.style.height=Math.min(h,mx)+'px';ta.style.overflowY=h>mx?'auto':'hidden'};
      ta.style.resize='none';ta.style.transition='height .15s';ta.addEventListener('input',grow);setTimeout(grow,0);
    const B=(k,ic,lb,tt)=>`<button type="button" data-wa="${k}" title="${tt}" ${o.cls?`class="${o.cls}"`:''} style="${o.btn||''}">${ic} <span>${lb}</span></button>`;
    host.innerHTML=`<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${WA_SR?B('mic','🎤','Dicter','Dicter le message à voix haute (dites « virgule », « point », « à la ligne »…)'):''}${B('fix','✨','Corriger','Corriger l\'orthographe, la grammaire et la ponctuation')}${B('pol','🪄','Formuler','Rendre le message poli et bien présenté')}${B('undo','↶','Annuler','Revenir au texte précédent')}<span data-wst style="font-size:12px;opacity:.8"></span></div>`;
    const q=k=>host.querySelector(`[data-wa="${k}"]`),st=host.querySelector('[data-wst]'),say=(m,c)=>{st.textContent=m||'';st.style.color=c||''};
    const push=()=>{hist.push(ta.value);if(hist.length>20)hist.shift();q('undo').style.display=''};q('undo').style.display='none';
    const set=v=>{ta.value=v;ta.dispatchEvent(new Event('input',{bubbles:true}));grow()};
    q('undo').onclick=()=>{if(!hist.length)return;set(hist.pop());if(!hist.length)q('undo').style.display='none';say('↶ Texte précédent rétabli')};
    if(WA_SR){const mic=q('mic'),bg0=mic.style.background,co0=mic.style.color;const stop=()=>{on=false;try{rec&&rec.stop()}catch(e){}mic.style.background=bg0;mic.style.color=co0;mic.querySelector('span').textContent='Dicter';mic.style.animation=''};
      mic.onclick=()=>{if(on){stop();set(waTidy(ta.value));say('✓ Dictée terminée');return}
        push();let base=ta.value.trim()?ta.value.replace(/\s*$/,' '):'',fin='';rec=new WA_SR();rec.lang='fr-FR';rec.continuous=true;rec.interimResults=true;
        rec.onresult=e=>{if(!ta.isConnected){stop();return}let tmp='';for(let i=e.resultIndex;i<e.results.length;i++){const r=e.results[i];if(r.isFinal)fin+=waCmd(r[0].transcript)+' ';else tmp+=r[0].transcript}
          set((base+fin+tmp).replace(/ {2,}/g,' '));ta.scrollTop=ta.scrollHeight};
        rec.onerror=e=>{if(e.error==='not-allowed'||e.error==='service-not-allowed'){stop();say('🎤 Micro refusé : autorisez le micro dans le navigateur','#f87171')}else if(e.error==='no-speech')say('Je n\'entends rien…')};
        rec.onend=()=>{if(on&&ta.isConnected){base=ta.value.replace(/\s*$/,' ');fin='';try{rec.start()}catch(e){stop()}}else if(on)stop()};
        try{rec.start();on=true;mic.style.background='#ef4444';mic.style.color='#fff';mic.style.animation='waRec 1.2s infinite';mic.querySelector('span').textContent='Arrêter';say('🔴 Parlez… (« virgule », « point », « à la ligne »)')}catch(e){say('Dictée impossible sur ce navigateur','#f87171')}}}
    q('fix').onclick=async()=>{const v=ta.value.trim();if(!v)return say('Écrivez ou dictez d\'abord un message');push();say('✨ Correction…');
      let t=waTidy(waCmd(v)),n=0;try{const r=await waLT(t);t=r.t;n=r.n}catch(e){say('Correction de base appliquée (correcteur en ligne indisponible)','#fbbf24');set(t);return}
      set(t);say(n?`✓ ${n} correction${n>1?'s':''}`:'✓ Aucune faute trouvée','#10b981')};
    q('pol').onclick=async()=>{const v=ta.value.trim();if(!v)return say('Écrivez ou dictez d\'abord un message');push();say('🪄 Reformulation…');
      if(v!==wlast)wsrc=v;const ver=wv++;let t=waTidy(waCmd(waStrip(wsrc)));const rr=waRephrase(t,role,ver);t=waTidy(rr.t);let ai=false;
      try{if(self.Rewriter&&(await Rewriter.availability({expectedInputLanguages:['fr'],outputLanguage:'fr'}))==='available'){const rw=await Rewriter.create({tone:'more-formal',length:'as-is',format:'plain-text',expectedInputLanguages:['fr'],outputLanguage:'fr',sharedContext:role==='sav'?'Réponse d\'un service après-vente à un client':'Message d\'un client au service après-vente d\'un logiciel'});t=(await rw.rewrite(t)).trim();ai=true;rw.destroy&&rw.destroy()}}catch(e){}
      try{t=(await waLT(t)).t}catch(e){}
      set(waPolite(t,role,ver));wlast=ta.value.trim();say(`✓ Version ${ver%3+1}/3${rr.n||ai?` · ${ai?'reformulé':rr.n+' tournure'+(rr.n>1?'s':'')+' améliorée'+(rr.n>1?'s':'')}`:''} — appuyez encore pour une autre version`,'#10b981')};
    if(!document.getElementById('waCss')){const s=document.createElement('style');s.id='waCss';s.textContent='@keyframes waRec{50%{box-shadow:0 0 0 6px rgba(239,68,68,.3)}}';document.head.appendChild(s)}}

  let UNR_LAST=0,UNR_TID=null;
  async function unread(){let n=0,last=0,lt=null;for(const tid of myT()){const t=await getT(tid);if(!t)continue;const M=msgsOf(t).filter(m=>m.from==='sav'&&m.t>seen(tid));n+=M.length;M.forEach(m=>{if(m.t>last){last=m.t;lt=tid}})}UNR_LAST=last;UNR_TID=lt;return n}
  // ── Réponse du SAV : bouton animé, puis au bout de 30 s alerte au centre de l'écran + signal sonore ──
  const ALKEY='licSavAlert_'+PRODUIT,ALDELAY=30000;let alTimer=null,alBox=null;
  const alSeen=()=>{try{return +localStorage.getItem(ALKEY)||0}catch(e){return 0}},alSet=t=>{try{localStorage.setItem(ALKEY,String(t))}catch(e){}};
  function savBeep(){try{const A=window.AudioContext||window.webkitAudioContext;if(!A)return;const c=new A();if(c.state==='suspended')c.resume();
      [[880,0],[1175,.18],[1568,.36],[1175,.9],[1568,1.08]].forEach(([f,d])=>{const o=c.createOscillator(),g=c.createGain();o.type='sine';o.frequency.value=f;o.connect(g);g.connect(c.destination);
        const t=c.currentTime+d;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.28,t+.02);g.gain.exponentialRampToValueAtTime(.001,t+.32);o.start(t);o.stop(t+.34)});
      setTimeout(()=>{try{c.close()}catch(e){}},2000)}catch(e){}
    try{navigator.vibrate&&navigator.vibrate([200,100,200])}catch(e){}}
  function savAlertClose(mark){if(alBox){alBox.remove();alBox=null}if(mark)alSet(UNR_LAST)}
  function savAlert(n){if(FRAMED||alBox||savPanel||SHOTMODE||!savBtn)return;
    alBox=document.createElement('div');alBox.setAttribute('data-licshot','');
    alBox.style.cssText='position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(7,11,22,.55);backdrop-filter:blur(3px);font-family:system-ui,sans-serif;animation:licFadeIn .25s both';
    alBox.innerHTML=`<div style="width:min(400px,100%);background:#111827;color:#eef2ff;border-radius:24px;border:1px solid rgba(255,255,255,.12);box-shadow:0 30px 80px rgba(0,0,0,.6);padding:26px 22px 20px;text-align:center;animation:licPop .45s cubic-bezier(.2,1.4,.4,1) both">
      <div style="width:84px;height:84px;margin:0 auto 14px;border-radius:26px;display:grid;place-items:center;font-size:42px;background:linear-gradient(135deg,#7c3aed,#06b6d4);box-shadow:0 0 0 0 rgba(124,58,237,.6);animation:licRing 1.4s infinite">🛟</div>
      <div style="font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#a5b4fc">Service après-vente</div>
      <div style="font-size:22px;font-weight:900;margin:6px 0 6px">🔔 Nouvelle information à prendre</div>
      <div style="font-size:14px;color:#cbd5e1;line-height:1.45">Le SAV a répondu à votre demande${n>1?` (${n} nouveaux messages)`:''}.<br>Ouvrez le SAV pour lire la réponse.</div>
      <button data-read type="button" style="margin-top:18px;width:100%;padding:14px;border:0;border-radius:14px;background:linear-gradient(135deg,#7c3aed,#06b6d4);color:#fff;font:800 16px system-ui,sans-serif;cursor:pointer">📖 Lire la réponse</button>
      <button data-later type="button" style="margin-top:8px;width:100%;padding:11px;border:1px solid rgba(255,255,255,.15);border-radius:14px;background:transparent;color:#cbd5e1;font:600 14px system-ui,sans-serif;cursor:pointer">Plus tard</button></div>`;
    document.body.appendChild(alBox);savBeep();
    alBox.querySelector('[data-read]').onclick=()=>{const tid=UNR_TID;savAlertClose(true);openSav(savBtn._x,tid?'thread':'home',tid||undefined)};
    alBox.querySelector('[data-later]').onclick=()=>savAlertClose(true);
    alBox.onclick=e=>{if(e.target===alBox)savAlertClose(true)}}
  function setBadge(n){if(!savBtn)return;
    savBtn.textContent=n?`🛟 SAV · ${n} nouveau${n>1?'x':''} message${n>1?'s':''}`:'🛟 SAV';
    savBtn.style.animation=n?'licSavShake 2.4s ease-in-out infinite, licSavGlow 1.2s ease-in-out infinite':'';
    savBtn.style.background=n?'linear-gradient(135deg,#ef4444,#f59e0b)':'linear-gradient(135deg,#7c3aed,#06b6d4)';
    if(!n){clearTimeout(alTimer);alTimer=null;savAlertClose(false);return}
    // nouvelle réponse pas encore signalée : alerte au centre si le client n'a pas ouvert le SAV au bout de 30 s
    if(UNR_LAST>alSeen()&&!alTimer&&!alBox)alTimer=setTimeout(async()=>{alTimer=null;const k=await unread();setBadge(k);if(k&&UNR_LAST>alSeen()&&!savPanel)savAlert(k)},ALDELAY)}
  // Bouton déplaçable (doigt ou souris), aimanté au bord le plus proche, position mémorisée par logiciel
  const PKEY='licSavPos_'+PRODUIT;
  function placeSav(b,p){const w=innerWidth,h=innerHeight,bw=b.offsetWidth||90,bh=b.offsetHeight||38,m=8;
    const y=Math.min(Math.max(p.y*h,m),h-bh-m);b.style.bottom='auto';b.style.top=y+'px';
    if(p.side==='r'){b.style.left='auto';b.style.right=m+'px'}else{b.style.right='auto';b.style.left=m+'px'}}
  function dragSav(b){let pos=null;try{pos=JSON.parse(localStorage.getItem(PKEY)||'null')}catch(e){}
    if(pos)placeSav(b,pos);addEventListener('resize',()=>{if(pos)placeSav(b,pos)});
    b.style.touchAction='none';b.title='Service après-vente — maintenez et glissez pour déplacer';
    let sx,sy,ox,oy,moved=false,down=false;
    b.addEventListener('pointerdown',e=>{down=true;moved=false;b._drag=false;sx=e.clientX;sy=e.clientY;const r=b.getBoundingClientRect();ox=sx-r.left;oy=sy-r.top;try{b.setPointerCapture(e.pointerId)}catch(_){}});
    b.addEventListener('pointermove',e=>{if(!down)return;if(!moved&&Math.hypot(e.clientX-sx,e.clientY-sy)<6)return;
      moved=true;b._drag=true;b.style.transition='none';b.style.opacity='.75';b.style.right='auto';b.style.bottom='auto';
      b.style.left=Math.min(Math.max(e.clientX-ox,0),innerWidth-b.offsetWidth)+'px';b.style.top=Math.min(Math.max(e.clientY-oy,0),innerHeight-b.offsetHeight)+'px'});
    const up=e=>{if(!down)return;down=false;b.style.opacity='.95';if(!moved)return;
      const r=b.getBoundingClientRect();pos={side:r.left+r.width/2>innerWidth/2?'r':'l',y:r.top/innerHeight};
      b.style.transition='left .25s,right .25s,top .25s';placeSav(b,pos);try{localStorage.setItem(PKEY,JSON.stringify(pos))}catch(_){}
      setTimeout(()=>{b._drag=false},50)};
    b.addEventListener('pointerup',up);b.addEventListener('pointercancel',up)}
  function savUI(x){const on=x&&x.sav;
    if(!on){clearInterval(savBg);if(savBtn){savBtn.remove();savBtn=null}if(savPanel){savPanel.remove();savPanel=null}return}
    if(savBtn){savBtn._x=x;return}
    const mount=()=>{if(!document.body)return setTimeout(mount,200);
      if(!document.getElementById('licSavCss')){const st=document.createElement('style');st.id='licSavCss';st.textContent='@keyframes licPulse{50%{box-shadow:0 0 0 8px rgba(124,58,237,.25)}}@keyframes licSavShake{0%,62%,100%{transform:none}66%{transform:rotate(-8deg) scale(1.08)}70%{transform:rotate(8deg) scale(1.12)}74%{transform:rotate(-6deg) scale(1.1)}78%{transform:rotate(5deg) scale(1.06)}82%{transform:none}}@keyframes licSavGlow{0%,100%{box-shadow:0 8px 24px rgba(0,0,0,.35),0 0 0 0 rgba(239,68,68,.55)}50%{box-shadow:0 8px 24px rgba(0,0,0,.35),0 0 0 12px rgba(239,68,68,0)}}@keyframes licRing{0%{box-shadow:0 0 0 0 rgba(124,58,237,.6)}100%{box-shadow:0 0 0 26px rgba(124,58,237,0)}}@keyframes licPop{from{transform:scale(.6);opacity:0}to{transform:none;opacity:1}}@keyframes licFadeIn{from{opacity:0}to{opacity:1}}';document.head.appendChild(st)}
      savBtn=document.createElement('button');savBtn._x=x;savBtn.type='button';savBtn.textContent='🛟 SAV';savBtn.title='Service après-vente';
      savBtn.style.cssText='position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:2147483600;padding:9px 14px;border:0;border-radius:999px;background:linear-gradient(135deg,#7c3aed,#06b6d4);color:#fff;font:700 13px system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35);cursor:pointer;opacity:.95';
      savBtn.onclick=e=>{if(savBtn._drag){e.preventDefault();return}openSav(savBtn._x)};document.body.appendChild(savBtn);dragSav(savBtn);
      const bg=async()=>{if(document.visibilityState==='hidden')return;setBadge(await unread())};bg();clearInterval(savBg);savBg=setInterval(bg,20000);document.addEventListener('visibilitychange',bg)};mount()}
  const IN='width:100%;box-sizing:border-box;padding:12px;border-radius:12px;border:1px solid #334155;background:#0b1220;color:#fff;font:16px system-ui,sans-serif;margin-top:6px';
  const BTN='padding:12px;border:0;border-radius:12px;font:700 14px system-ui,sans-serif;cursor:pointer;color:#fff';
  function openSav(x,view,tid){clearTimeout(alTimer);alTimer=null;savAlertClose(false);if(UNR_LAST)alSet(UNR_LAST);savView=view||'home';savTid=tid||null;if(savPanel)savPanel.remove();clearInterval(savPoll);
    savPanel=document.createElement('div');savPanel._x=x;
    savPanel.style.cssText='position:fixed;inset:0;z-index:2147483646;background:rgba(7,11,22,.7);backdrop-filter:blur(4px);display:flex;align-items:flex-end;justify-content:center;font-family:system-ui,sans-serif';
    savPanel.innerHTML='<div data-box style="width:min(480px,100%);height:min(88vh,760px);display:flex;flex-direction:column;background:#111827;color:#eef2ff;border:1px solid rgba(255,255,255,.1);border-radius:22px 22px 0 0;box-shadow:0 -20px 60px rgba(0,0,0,.5);overflow:hidden"></div>';
    savPanel.onclick=e=>{if(e.target===savPanel)closeSav()};document.body.appendChild(savPanel);renderSav()}
  function closeSav(){clearInterval(savPoll);if(SHOTMODE)shotEnd();if(savPanel){savPanel.remove();savPanel=null}unread().then(setBadge)}
  async function renderSav(){if(!savPanel)return;const x=savPanel._x,c=(x.sav&&x.sav.contact)||{},box=savPanel.querySelector('[data-box]'),until=x.sav.until?new Date(x.sav.until).toLocaleDateString('fr-FR'):'';
    const head=(title,back)=>`<div style="display:flex;align-items:center;gap:10px;padding:16px 18px;border-bottom:1px solid rgba(255,255,255,.08)">${back?'<button data-back style="background:rgba(255,255,255,.08);border:0;color:#fff;width:34px;height:34px;border-radius:10px;font-size:16px;cursor:pointer">←</button>':'<div style="font-size:26px">🛟</div>'}<div style="flex:1;min-width:0"><b style="font-size:16px">${title}</b><div style="font-size:12px;color:#8b93b0">${esc(PRODUIT)}${until?' · SAV inclus jusqu\'au '+until:' · SAV inclus'}</div></div><button data-x style="background:rgba(255,255,255,.08);border:0;color:#fff;width:34px;height:34px;border-radius:10px;font-size:16px;cursor:pointer">✕</button></div>`;
    const wa=waNum(c.whatsapp),ch=(ic,t,h)=>`<a href="${h}" target="_blank" rel="noopener" style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 6px;border-radius:12px;background:rgba(255,255,255,.06);color:#eef2ff;text-decoration:none;font-size:12px"><span style="font-size:20px">${ic}</span>${t}</a>`;
    const chans=`<div style="display:flex;gap:6px">${wa?ch('💬','WhatsApp','https://wa.me/'+wa+'?text='+encodeURIComponent('Bonjour, je vous contacte au sujet du SAV '+PRODUIT+'.')):''}${c.tel?ch('📞','Appeler','tel:'+String(c.tel).replace(/\s/g,'')):''}${c.email?ch('✉️','E-mail','mailto:'+c.email+'?subject='+encodeURIComponent('SAV '+PRODUIT)):''}</div>`;
    if(savView==='home'){const ids=myT(),list=[];for(const tid of ids){const t=await getT(tid);if(t)list.push({tid,...t})}list.sort((a,b)=>b.t-a.t);
      box.innerHTML=head('Service après-vente')+`<div style="flex:1;overflow:auto;padding:16px 18px">
        ${c.message?`<p style="font-size:13px;color:#cbd5e1;line-height:1.5;margin:0 0 12px;white-space:pre-wrap">${esc(c.message)}</p>`:''}${chans}${c.horaires?`<div style="font-size:12px;color:#8b93b0;margin-top:8px;text-align:center">🕘 ${esc(c.horaires)}</div>`:''}
        <button data-new style="${BTN};width:100%;margin-top:16px;background:linear-gradient(135deg,#7c3aed,#06b6d4)">✍️ Nouvelle demande d'assistance</button>
        ${list.length?`<div style="margin-top:18px;font-size:12px;color:#8b93b0;text-transform:uppercase;letter-spacing:.06em;font-weight:600">Mes échanges</div>`+list.map(t=>{const m=msgsOf(t),last=m[m.length-1],nu=m.filter(k=>k.from==='sav'&&k.t>seen(t.tid)).length;
          return `<button data-open="${t.tid}" style="display:block;width:100%;text-align:left;margin-top:8px;padding:12px;border-radius:14px;border:1px solid ${nu?'#7c3aed':'rgba(255,255,255,.08)'};background:${nu?'rgba(124,58,237,.15)':'rgba(255,255,255,.04)'};color:#eef2ff;cursor:pointer;font-family:inherit">
            <div style="display:flex;justify-content:space-between;gap:8px"><b style="font-size:14px">${esc(t.sujet||'Demande')}</b><span style="font-size:11px;color:${t.statut==='traite'?'#6ee7b7':t.statut==='repondu'?'#67e8f9':'#fcd34d'}">${t.statut==='traite'?'Résolue':t.statut==='repondu'?'Réponse reçue':'En cours'}</span></div>
            <div style="font-size:12px;color:#8b93b0;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${last.from==='sav'?'🛟 ':'Vous : '}${esc(last.text)}</div>
            <div style="font-size:11px;color:#64748b;margin-top:2px">${fmt(last.t)}${nu?` · <b style="color:#c4b5fd">${nu} nouveau${nu>1?'x':''}</b>`:''}</div></button>`}).join(''):''}</div>`}
    else if(savView==='new'){box.innerHTML=head('Nouvelle demande',1)+`<div style="flex:1;overflow:auto;padding:16px 18px">
        <select data-s style="${IN}"><option>Problème technique</option><option>Question d'utilisation</option><option>Facturation / licence</option><option>Autre demande</option></select>
        <textarea data-m rows="7" maxlength="2000" placeholder="Décrivez votre demande… (ou appuyez sur 🎤 Dicter)" style="${IN};resize:vertical"></textarea><div data-wa1 style="margin-top:6px"></div>
        <div style="font-size:12px;color:#8b93b0;margin:2px 0 0">Pièces jointes : captures d'écran, PDF, Word, Excel… (2 Mo max par fichier)</div>${attBar(BTN)}
        <input data-t type="tel" placeholder="Téléphone / WhatsApp (facultatif)" style="${IN}">
        <button data-go style="${BTN};width:100%;margin-top:12px;background:linear-gradient(135deg,#7c3aed,#06b6d4)">Envoyer au SAV</button><div data-r style="margin-top:10px;font-size:13px;text-align:center"></div></div>`}
    else{const t=await getT(savTid);if(!t){savView='home';return renderSav()}const m=msgsOf(t);markSeen(savTid);
      box.innerHTML=head(esc(t.sujet||'Demande SAV'),1)+`<div data-th style="flex:1;overflow:auto;padding:14px 14px 6px;display:flex;flex-direction:column;gap:8px">
        ${m.map(k=>{const me=k.from==='client';return `<div style="align-self:${me?'flex-end':'flex-start'};max-width:82%"><div style="padding:9px 12px;border-radius:${me?'14px 14px 4px 14px':'14px 14px 14px 4px'};background:${me?'linear-gradient(135deg,#7c3aed,#4f46e5)':'#1f2937'};font-size:14px;line-height:1.45;white-space:pre-wrap;word-break:break-word">${esc(k.text)}${attHTML(k)}</div><div style="font-size:10.5px;color:#64748b;margin:3px 4px;text-align:${me?'right':'left'}">${me?'Vous':'🛟 SAV'}${k.via&&k.via!=='app'?' · via '+({whatsapp:'WhatsApp','e-mail':'e-mail'}[k.via]||esc(k.via)):''} · ${fmt(k.t)}</div></div>`}).join('')}
        ${t.statut==='traite'?'<div style="text-align:center;font-size:12px;color:#6ee7b7;margin:6px 0">✓ Demande marquée comme résolue — vous pouvez répondre pour la rouvrir</div>':''}</div>
        <div data-al style="display:none;flex-wrap:wrap;gap:6px;padding:8px 12px 0;border-top:1px solid rgba(255,255,255,.08)"></div>
        <div data-wa2 style="padding:8px 12px 0;border-top:1px solid rgba(255,255,255,.08)"></div>
        <div style="display:flex;gap:6px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));border-top:1px solid rgba(255,255,255,.08)"><button data-af title="Joindre un fichier (image, PDF, Word, Excel…)" style="${BTN};background:#1f2937;padding:0 11px">📎</button><button data-as title="Capture d'écran" style="${BTN};background:#1f2937;padding:0 11px">📸</button><textarea data-rep rows="1" maxlength="2000" placeholder="Votre message…" style="${IN};margin:0;resize:none;max-height:120px"></textarea><button data-send style="${BTN};background:linear-gradient(135deg,#7c3aed,#06b6d4);padding:0 16px">➤</button></div>`;
      const th=box.querySelector('[data-th]');th.scrollTop=th.scrollHeight;
      th.querySelectorAll('[data-z]').forEach(i=>i.onclick=()=>imgZoom(i.src));
      const draw=attZone(box.querySelector('[data-al]'));box.querySelector('[data-af]').onclick=()=>attPickFiles(draw);if(box.querySelector('[data-as]'))box.querySelector('[data-as]').onclick=()=>attShotAdd(draw);
      box.querySelector('[data-rep]').addEventListener('paste',e=>attPaste(e,draw));waBind(box.querySelector('[data-rep]'),box.querySelector('[data-wa2]'),{role:'client',btn:'padding:7px 11px;border:0;border-radius:10px;background:#1f2937;color:#e5e7eb;font:600 12.5px system-ui,sans-serif;cursor:pointer'});
      box.querySelector('[data-send]').onclick=async()=>{const ta=box.querySelector('[data-rep]'),imgs=SATT.img.slice(),fls=SATT.files.slice(),v=ta.value.trim()||(imgs.length||fls.length?'📎 Pièce jointe':'');if(!v)return;ta.disabled=true;
        const mid='m'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),fb=await fbUrl();
        try{const r=await fetch(`${fb}/support/${savTid}/msgs/${mid}.json`,{method:'PUT',body:JSON.stringify({from:'client',text:v.slice(0,2000),t:Date.now(),via:'app',...(imgs.length?{img:imgs}:{}),...(fls.length?{files:fls}:{})})});if(!r.ok)throw 0;SATT={img:[],files:[]};
          fetch(`${fb}/support/${savTid}/statut.json`,{method:'PUT',body:'"nouveau"'}).catch(()=>{});renderSav()}catch(e){ta.disabled=false;alert('Envoi impossible, réessayez.')}};
      clearInterval(savPoll);savPoll=setInterval(async()=>{const n=await getT(savTid);if(n&&msgsOf(n).length!==m.length&&savView==='thread'&&!SHOTMODE&&!box.querySelector('[data-rep]').value&&!SATT.img.length&&!SATT.files.length)renderSav()},10000)}
    const q=k=>box.querySelector(k);q('[data-x]').onclick=closeSav;if(q('[data-back]'))q('[data-back]').onclick=()=>{clearInterval(savPoll);savView='home';renderSav()};
    if(q('[data-new]'))q('[data-new]').onclick=()=>{SATT={img:[],files:[]};savView='new';renderSav()};
    if(savView==='new'&&q('[data-al]')){const draw=attZone(q('[data-al]'));q('[data-af]').onclick=()=>attPickFiles(draw);if(q('[data-as]'))q('[data-as]').onclick=()=>attShotAdd(draw);q('[data-m]').addEventListener('paste',e=>attPaste(e,draw));waBind(q('[data-m]'),q('[data-wa1]'),{role:'client',btn:'padding:7px 11px;border:0;border-radius:10px;background:#1f2937;color:#e5e7eb;font:600 12.5px system-ui,sans-serif;cursor:pointer'})}
    box.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>{savView='thread';savTid=b.dataset.open;renderSav()});
    if(q('[data-go]'))q('[data-go]').onclick=async()=>{const s=get(),msg=q('[data-m]').value.trim();if(msg.length<5){q('[data-r]').style.color='#fda4af';q('[data-r]').textContent='Merci de décrire votre demande.';return}
      q('[data-go]').disabled=true;q('[data-go]').textContent='Envoi…';const tid=[...crypto.getRandomValues(new Uint8Array(12))].map(b=>b.toString(16).padStart(2,'0')).join('');
      try{const r=await fetch(`${await fbUrl()}/support/${tid}.json`,{method:'PUT',body:JSON.stringify({email:s.mail||'',produit:PRODUIT,module:MODULE||'',t:Date.now(),sujet:q('[data-s]').value,message:msg.slice(0,2000),tel:q('[data-t]').value.trim().slice(0,30),ua:UA(),page:location.href.split('#')[0].slice(0,200),statut:'nouveau',...(SATT.img.length?{img:SATT.img}:{}),...(SATT.files.length?{files:SATT.files}:{})})});
        if(!r.ok)throw 0;SATT={img:[],files:[]};localStorage.setItem(SKEY,JSON.stringify([tid,...myT()].slice(0,30)));markSeen(tid);savView='thread';savTid=tid;renderSav()}
      catch(e){q('[data-r]').style.color='#fda4af';q('[data-r]').textContent='Envoi impossible. Contactez-nous par WhatsApp, téléphone ou e-mail.';q('[data-go]').disabled=false;q('[data-go]').textContent='Réessayer'}}}

  (async()=>{
    const s=get();
    const chk=await (await fetch(SRC+'?t='+Date.now(),{cache:'no-store'}).catch(()=>({json:async()=>({})}))).json().catch(()=>({}));
    if(!hostOK(chk.domaines))return pirate();
    if(s.mail){const r=await verif(s.mail,s.key);if(r.ok){save(s.mail,s.key,r.expire);applyData(r.data);return watch(r.expire)}if(r.dom)return pirate();if(r.ipb)return;lock(r.msg)}
    else lock();
  })();
})();