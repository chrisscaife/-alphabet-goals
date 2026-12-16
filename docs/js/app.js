
const LETTERS="ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const norm=s=>String(s).normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/ø/g,"o").trim();
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const ls={get(k){try{return localStorage.getItem(k)}catch(e){return null}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};

/* ---------- rooms ---------- */
const CFG=window.AG_CONFIG||{};
const NATIVE=!!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform());
let ROOM=null,NET=null,PRACTICE=false;
const newRoomId=()=>{const a="abcdefghjkmnpqrstuvwxyz23456789";let s="";const r=new Uint32Array(10);(window.crypto||{getRandomValues:x=>x.map(()=>Math.random()*4e9)}).getRandomValues(r);for(const v of r)s+=a[v%a.length];return s};
const validRoom=r=>typeof r==="string"&&/^[a-z0-9]{6,16}$/.test(r);
const publicBase=()=>(CFG.PUBLIC_URL||location.href.split("?")[0].split("#")[0]);
const inviteLink=()=>publicBase()+"?g="+ROOM;

let ME=ls.get("ag-device");if(!ME){ME="d"+newRoomId();ls.set("ag-device",ME)}
const savedName=ls.get("ag-name")||"";
$("myName").value=savedName;$("homeName").value=savedName;

const blank=()=>({phase:"lobby",mode:"all",game:"high",players:[],li:0,pi:0,turns:[],skipped:[],used:[],rev:0,ts:0});
let S=blank();
const seats={}; // id -> {name,t,guest}

/* ---------- connection ---------- */
function connStatus(up,msg){
  $("dot").className="dot"+(up||PRACTICE?" live":"");
  $("connText").textContent=msg||(!ROOM?"Ready":PRACTICE?"Practice on this phone":up?"Live: moves show on every phone":"Connecting…");
}
function send(topic,obj){return NET?NET.publish(topic,obj):false}
function onState(g){
  if(!g||!Array.isArray(g.players))return;
  if(g.rev>S.rev||(g.rev===S.rev&&g.ts>S.ts)){S=g;settleTurn(S);render()}
}
function onSeat(id,v){
  if(!v){if(seats[id]){delete seats[id];render()}return}
  if(!v.name)return;
  const cur=seats[id];
  if(!cur||(v.u||0)>=(cur.u||0)){seats[id]=v;render()}
}
function enterRoom(room,practice){
  leaveRoom(true);
  ROOM=room;PRACTICE=!!practice;S=blank();lastTurnKey=undefined;
  NET=practice?AGNet.local():AGNet.online();
  NET.join(room,{onState,onSeat,onStatus:connStatus});
  if(!practice){ls.set("ag-room",room);try{history.replaceState(null,"","?g="+room)}catch(e){}}
  connStatus(NET.connected);render();window.scrollTo(0,0);
}
function leaveRoom(quiet){
  if(NET)NET.leave();NET=null;ROOM=null;PRACTICE=false;
  for(const k of Object.keys(seats))delete seats[k];
  S=blank();
  if(!quiet){try{history.replaceState(null,"",location.pathname)}catch(e){}connStatus(false);render()}
}
function commit(mutate){
  const next=JSON.parse(JSON.stringify(S));
  const err=mutate(next);
  if(err){flash(err,"err");return false}
  next.rev=(S.rev||0)+1;next.ts=Date.now();
  if(!send("state",next)){flash("Not connected right now. Give it a moment and try again.","err");return false}
  const before=S;S=next;render();notifyNext(before,next);return true;
}
function flash(t,cls){const el=S.phase==="lobby"?$("lobbyMsg"):$("msg");el.textContent=t||"";el.className="msg "+(cls||"")}

/* ---------- rules ---------- */
/* "Everyone answers": whose go it is is worked out from the turns actually played, so it can't
   drift out of step (even if a phone is on an older version). The first player is random, and who
   goes first moves round one place on each new letter. Any letter someone missed is gone back to. */
function letterDead(g,li){
  if(isPairs(g))return false;
  const L=LETTERS[li];
  return (g.game==="keepers"&&NO_KEEPER.includes(L))||(g.dropped||[]).includes(L)||(isCtry(g)&&g.countries&&!g.countries[li])||(isClubs(g)&&g.clubs&&!g.clubs[li]);
}
function letterDone(g,li){
  if(letterDead(g,li))return true;
  const ts=g.turns.filter(t=>t.li===li);
  if(ts.some(t=>t.skip))return true;
  return new Set(ts.map(t=>t.pi)).size>=g.players.length;
}
function settleTurn(g){
  if(g.mode!=="all"||g.phase==="lobby"||!g.players.length)return;
  const n=g.players.length,R=roundsOf(g);
  let li=0;while(li<R&&letterDone(g,li)){if(letterDead(g,li)&&!g.skipped.includes(LETTERS[li]))g.skipped.push(LETTERS[li]);li++}
  if(li>=R){g.phase="over";g.li=R;return}
  g.phase="playing";g.li=li;
  const played=new Set(g.turns.filter(t=>t.li<li).map(t=>t.li)).size;
  const start=((g.first||0)+played)%n;
  const done=new Set(g.turns.filter(t=>t.li===li).map(t=>t.pi));
  for(let k=0;k<n;k++){const i=(start+k)%n;if(!done.has(i)){g.pi=i;return}}
}
const turnNo=g=>new Set(g.turns.filter(t=>t.li===g.li).map(t=>t.pi)).size+1;
function advance(g){
  if(g.mode==="all"){if(letterDone(g,g.li))freeIfAllPassed(g,g.li);settleTurn(g);return}
  else{g.li++;g.pi=(g.pi+1)%g.players.length}
  skipDead(g);
  if(g.li>=roundsOf(g))g.phase="over";
}
// If nobody can name a player for a letter, everyone's pass on it is free (every mode)
function freeIfAllPassed(g,li){
  if(g.mode!=="all"||g.players.length<2)return;
  const ts=g.turns.filter(t=>t.li===li);
  if(ts.length<g.players.length||!ts.every(t=>t.pass&&!t.skip&&!t.wrong))return;
  for(const t of ts){if(t.pts){g.players[t.pi].score-=t.pts;t.pts=0}t.free=true}
}
// letters with no goalkeeper in our list are skipped in Goalkeepers mode
const NO_KEEPER=["Q","U","X","Y"];
// relay through A–Z: drop the hardest letters so everyone gets the same number of turns
const DROP_ORDER=["X","Z","Q","Y","U","V","J","K","I","O","E"];
function relayDrops(game,n){
  if(game==="pairs"||game==="intl2"||n<2)return [];
  const dead=game==="keepers"?NO_KEEPER:[];
  let left=26-dead.length;const out=[];
  for(const L of DROP_ORDER){if(left%n===0)break;if(!dead.includes(L)){out.push(L);left--}}
  return out;
}
function skipDead(g){
  if(isPairs(g))return;
  const dead=(g.game==="keepers"?NO_KEEPER:[]).concat(g.dropped||[]);
  const noCtry=li=>(isCtry(g)&&g.countries&&!g.countries[li])||(isClubs(g)&&g.clubs&&!g.clubs[li]);
  while(g.li<26&&(dead.includes(LETTERS[g.li])||noCtry(g.li))){if(!g.skipped.includes(LETTERS[g.li]))g.skipped.push(LETTERS[g.li]);g.li++}
}
// ---- player lookup ----
const K=x=>norm(x).replace(/['’`]/g,"").replace(/[-.]/g," ").replace(/\s+/g," ").trim();
const SURNAME_FIRST=new Set(["son","park","ki","lee","hwang","seol","kim","li","sun","zheng","dong","jung","ji"]);
const POSN={D:"Defender",M:"Midfielder",F:"Striker",G:"Goalkeeper"};
const posWords=ps=>[...ps].filter(x=>POSN[x]).map(x=>POSN[x].toLowerCase()).join(" / ");
const LOW_PENALTY=15;
const isLow=g=>(g||S).game==="low";
const isKeep=g=>(g||S).game==="keepers";
const isIntl=g=>String((g||S).game||"").startsWith("intl");
const isCtry=g=>(g||S).game==="intlc";
const isClubs=g=>(g||S).game==="clubs";
const isPairs=g=>{const x=(g||S).game;return x==="pairs"||x==="intl2"};
const PAIR_ROUNDS=10;
const roundsOf=g=>isPairs(g)?(g.pairs||[]).length:26;
const pairOf=(g,li)=>(g.pairs||[])[li]||["?","?"];
const labelAt=(g,li)=>isPairs(g)?pairOf(g,li).join("").toUpperCase():LETTERS[li];
const unit=n=>isPairs()||isIntl()?(n===1?"point":"points"):isKeep()?(n===1?"clean sheet":"clean sheets"):(n===1?"goal":"goals");
const ptsFor=(g,goals)=>isLow(g)&&goals===0?LOW_PENALTY:goals;
const ptsOf=t=>t.pts!=null?t.pts:t.goals;
// The same in every mode: a pass costs 15, a wrong player costs 25 and your go.
// Both are taken off your score, or added on when fewest wins.
const passPts=g=>isLow(g)?LOW_PENALTY:-LOW_PENALTY;
const WRONG_PENALTY=25;
const wrongPts=g=>isLow(g)?WRONG_PENALTY:-WRONG_PENALTY;
const signed=n=>n<0?"−"+(-n):"+"+n;
const ranked=()=>S.players.map((p,i)=>({...p,i})).sort((a,b)=>isLow()?a.score-b.score:b.score-a.score);
const curPos=()=>isPairs()||isCtry()||isClubs()?null:isKeep()?"G":(S.positions?S.positions[S.li]:null);
// International: countries. Each letter names a country; the player must have played for it.
const CTRY_NAME={"Korea, South":"South Korea","Korea, North":"North Korea","Hongkong":"Hong Kong","Cote d'Ivoire":"Ivory Coast",
  "St. Vincent & Grenadinen":"St Vincent & the Grenadines","St. Kitts & Nevis":"St Kitts & Nevis","Bosnia-Herzegovina":"Bosnia and Herzegovina"};
const ctryOf=p=>p&&p.country?(CTRY_NAME[p.country]||p.country):"";
const curCtry=()=>isCtry()&&S.countries?S.countries[S.li]:null;
// Countries that no longer exist aren't drawn: a modern player named for "Czechoslovakia"
// or "Yugoslavia" would be marked wrong country, which reads as a bug.
const OLD_CTRY=new Set(["Czechoslovakia","Yugoslavia","Soviet Union","East Germany","Serbia and Montenegro","CIS","Netherlands Antilles","Dutch East Indies"]);
// avoid: countries from recent games, so each game gets a fresh set where it can
function drawCountries(set,avoid){
  avoid=new Set(avoid||[]);
  const by={},size={};
  for(const p of set.idx){const c=ctryOf(p);if(!c||c.includes("(")||OLD_CTRY.has(c))continue;size[c]=(size[c]||0)+1;
    for(const l of p.letters)(by[l]=by[l]||{})[c]=(by[l][c]||0)+1}
  // favour the bigger footballing nations so letters stay gettable
  const top=new Set(Object.keys(size).sort((a,b)=>size[b]-size[a]).slice(0,60)),used=new Set();
  return LETTERS.map(L=>{const m=by[L.toLowerCase()]||{};
    for(const [need,onlyTop] of [[6,true],[3,true],[3,false],[1,false]]){
      let c=Object.keys(m).filter(c=>m[c]>=need&&(!onlyTop||top.has(c)));
      const notUsed=c.filter(x=>!used.has(x));if(notUsed.length)c=notUsed;
      const fresh=c.filter(x=>!avoid.has(x));if(fresh.length)c=fresh;
      if(c.length){const pick=c[Math.floor(Math.random()*c.length)];used.add(pick);return pick}}
    return null});
}
// Clubs (English edition): each letter names a club; the player must have played for it.
// docs/clubs.txt: "Player Name|Club,Club" built by tools/build_clubs.py
let CLUBS_OF=null,clubsLoading=null;
function loadClubs(){
  if(CLUBS_OF)return Promise.resolve(CLUBS_OF);
  if(clubsLoading)return clubsLoading;
  return clubsLoading=fetch("clubs.txt").then(r=>{if(!r.ok)throw new Error("load");return r.text()}).then(txt=>{
    const m={};for(const line of txt.split("\n")){const [n,c]=line.split("|");if(n&&c)m[K(n)]=c.split(",")}
    return CLUBS_OF=m}).catch(e=>{clubsLoading=null;throw e});
}
const clubsOf=p=>(CLUBS_OF&&p&&CLUBS_OF[p.key])||[];
const curClub=()=>isClubs()&&S.clubs?S.clubs[S.li]:null;
// favour clubs with plenty of players for the letter; no club twice in a game; avoid recent games' clubs
function drawClubs(avoid){
  avoid=new Set(avoid||[]);
  const by={},size={};
  for(const p of IDX)for(const c of clubsOf(p)){size[c]=(size[c]||0)+1;for(const l of p.letters)(by[l]=by[l]||{})[c]=(by[l][c]||0)+1}
  const top=new Set(Object.keys(size).sort((a,b)=>size[b]-size[a]).slice(0,30)),used=new Set();
  // hardest letters first, so they get the pick of the clubs
  const order=LETTERS.map((L,i)=>[i,Object.keys(by[L.toLowerCase()]||{}).length]).sort((a,b)=>a[1]-b[1]).map(x=>x[0]);
  const out=Array(26).fill(null);
  for(const i of order){const m=by[LETTERS[i].toLowerCase()]||{};
    for(const reuse of [false,true]){let done=false;
      for(const [need,onlyTop] of [[8,true],[4,true],[3,false],[1,false]]){
        let c=Object.keys(m).filter(c=>m[c]>=need&&(!onlyTop||top.has(c))&&(reuse||!used.has(c)));
        const fresh=c.filter(x=>!avoid.has(x));if(fresh.length)c=fresh;
        if(c.length){const pick=c[Math.floor(Math.random()*c.length)];used.add(pick);out[i]=pick;done=true;break}}
      if(done)break}}
  return out;
}
const randPositions=()=>LETTERS.map(()=>"DMF"[Math.floor(Math.random()*3)]);
const mkIdx=(list,defPos)=>list.map(([name,goals,pos,alias])=>{
  const t=norm(name).replace(/['’.]/g,"").split(/\s+/).filter(Boolean);
  const sur=t.length>1?t.slice(1):t;
  const letters=new Set(sur.map(x=>x[0]));
  const sf=t.length>1&&SURNAME_FIRST.has(t[0]);
  if(sf)letters.add(t[0][0]);
  const aliasK=alias?K(alias):"";if(aliasK)letters.add(aliasK[0]);
  return {name,goals,aliasK,pos:pos||defPos||"",key:K(name),key2:sf?K(sur.join(" ")+" "+t[0]):"",alt:sf?K(t[0]):"",first:t.length>1?K(t[0]):"",surK:K(sur.join(" ")),lastK:K(t[t.length-1]),letters};
});
const IDX=mkIdx(PL),KIDX=mkIdx(KP,"G");
const pool=()=>isIntl()?((curSet()||{}).idx||[]):isKeep()?KIDX:IDX;
function genericLetterOK(q,L){
  const w=K(q).split(" ").filter(Boolean),l=L.toLowerCase();
  if(!w.length)return false;
  if(w.length===1)return w[0][0]===l;
  return w.slice(1).some(x=>x[0]===l);
}
function candidates(q,idx){idx=idx||pool();
  const k=K(q);if(!k)return [];
  const exact=idx.filter(p=>p.key===k||p.key2===k||(p.aliasK&&p.aliasK===k));
  if(exact.length){
    // one word that is both a one-name player and a surname (Ronaldo) -> offer both
    if(!k.includes(" ")){const more=idx.filter(p=>!exact.includes(p)&&(p.surK===k||p.lastK===k));if(more.length)return exact.concat(more)}
    return exact;
  }
  const qt=k.split(" ");
  let m=idx.filter(p=>p.surK===k||p.lastK===k||p.alt===k);
  if(qt.length>1){
    const rest=qt.slice(1).join(" "),last=qt[qt.length-1];
    const same=idx.filter(p=>(p.surK===rest||p.lastK===last)&&p.first);
    const by3=same.filter(p=>p.first.slice(0,3)===qt[0].slice(0,3));if(by3.length)return by3;
    const byFirst=same.filter(p=>p.first[0]===qt[0][0]);if(byFirst.length)return byFirst;
    if(!m.length)m=idx.filter(p=>p.surK===rest||p.lastK===last);
  }
  return m;
}
// A typed first name that isn't his ("Gary Kane" for Harry Kane): ask, never assume
function looseName(q,p){
  const k=K(q),t=k.split(" ");
  if(t.length<2||!p.first)return false;
  if([p.key,p.key2,p.aliasK,p.surK,p.lastK,p.alt].includes(k))return false;
  return t[0].length>1&&p.first.slice(0,3)!==t[0].slice(0,3);
}
function lev(a,b){if(Math.abs(a.length-b.length)>3)return 9;const d=[...Array(b.length+1).keys()];
  for(let i=1;i<=a.length;i++){let prev=d[0];d[0]=i;for(let j=1;j<=b.length;j++){const t=d[j];d[j]=Math.min(d[j]+1,d[j-1]+1,prev+(a[i-1]===b[j-1]?0:1));prev=t}}return d[b.length]}
function fuzzy(q,L){const idx=pool();
  const k=K(q),l=L.toLowerCase();if(k.replace(/ /g,"").length<4)return [];
  const len=k.replace(/ /g,"").length,lim=len>=9?3:len>=5?2:1;let best=9,hits=[];
  const lastT=k.split(" ").pop();
  for(const p of idx){if(!p.letters.has(l))continue;
    const d=Math.min(lev(k,p.key),lev(k,p.surK),lev(k,p.lastK),lev(lastT,p.lastK)+(k.includes(" ")?1:0),p.alt?lev(k,p.alt):9,p.aliasK?lev(k,p.aliasK):9);
    if(d<best){best=d;hits=[p]}else if(d===best)hits.push(p)}
  return best<=lim?hits:[];
}
const canPlay=(g,dev)=>{const p=g.players[g.pi];return !!p&&(p.guest||p.dev===dev)};
const seatList=()=>Object.entries(seats).map(([id,v])=>({id,...v})).sort((a,b)=>a.t-b.t);

/* ---------- render ---------- */
let viewTable=false,lastKey="";
function render(){
  const ph=S.phase,inRoom=!!ROOM;
  if(ph!=="over")viewTable=false;
  $("home").hidden=inRoom;$("leaveBtn").hidden=!inRoom;
  if(!inRoom){["lobby","game","result","alerts"].forEach(id=>$(id).hidden=true);renderHome();return}
  $("lobby").hidden=ph!=="lobby";
  $("game").hidden=!(ph==="playing"||(ph==="over"&&viewTable));
  $("result").hidden=!(ph==="over"&&!viewTable);
  if(ph==="lobby")renderLobby();
  else if(ph==="over"&&!viewTable)renderResult();
  else renderGame();
  $("alerts").hidden=PRACTICE||!(seats[ME]||S.players.some(p=>p.dev===ME));
  $("ntfyStep").hidden=false;
  renderAlerts();
  checkMyTurn();
}
function renderLobby(){
  const list=seatList(),box=$("seats");box.innerHTML="";
  if(!list.length)box.innerHTML='<div class="waiting">Nobody\'s in yet. Type your name and tap Join.</div>';
  list.forEach(p=>{
    const d=document.createElement("div");d.className="seat";
    const n=document.createElement("div");n.innerHTML='<div class="nm"></div><div class="tag"></div>';
    n.querySelector(".nm").textContent=p.name;
    n.querySelector(".tag").textContent=p.id===ME?"You":(p.guest?"Shares a phone":"On their phone");
    d.appendChild(n);
    const b=document.createElement("button");b.type="button";b.textContent=p.id===ME?"Leave":"Remove";
    b.onclick=()=>{send("seat/"+p.id,null);delete seats[p.id];render()};d.appendChild(b);
    box.appendChild(d);
  });
  $("joinBox").hidden=!!seats[ME];
  $("modeAll").checked=S.mode!=="relay";$("modeRelay").checked=S.mode==="relay";
  GAME_RADIOS.forEach(id=>$(id).checked=$(id).value===(S.game||"high"));
  $("start").disabled=!list.length;
  $("start").textContent=list.length<2?"Kick off":"Kick off with "+list.length+" players";
  $("soloHint").hidden=PRACTICE||list.length>1;
  $("inviteBox").hidden=PRACTICE;$("practiceNote").hidden=!PRACTICE;
  $("guestRow").hidden=PRACTICE;$("clearRow").hidden=PRACTICE;
  $("waShare").href="https://wa.me/?text="+encodeURIComponent(inviteText());
  $("shareBtn").hidden=!(navigator.share||NATIVE);
  if(PRACTICE)$("start").textContent="Kick off";
}
const myTurn=()=>canPlay(S,ME);
function renderGame(){
  const PR=isPairs(),pr=pairOf(S,S.li).map(x=>x.toUpperCase());
  if((PR||isIntl())&&!(curSet()||{}).idx)loadFor(S).then(render).catch(()=>{});
  if(isClubs()&&!CLUBS_OF)loadClubs().then(render).catch(()=>{});
  const over=S.phase==="over",L=over?"FT":PR?pr.join(" "):LETTERS[S.li];
  $("big").classList.toggle("pair",PR&&!over);
  const strip=$("strip");strip.innerHTML="";
  if(PR){(S.pairs||[]).forEach((_,i)=>{const d=document.createElement("div");d.textContent=String(i+1);
      if(i<S.li)d.className=S.skipped.includes(labelAt(S,i))?"done skip":"done";else if(i===S.li&&!over)d.className="now";strip.appendChild(d)})}
  else LETTERS.forEach((x,i)=>{const d=document.createElement("div");d.textContent=x;
    if(i<S.li)d.className=S.skipped.includes(x)?"done skip":"done";
    if(i===S.li&&!over)d.className="now";strip.appendChild(d)});
  const key=S.li+":"+S.pi+":"+S.phase,big=$("big");big.textContent=L;
  if(key!==lastKey){big.classList.remove("pop");void big.offsetWidth;big.classList.add("pop");$("pname").value="";hideChoices();$("msg").textContent="";lastKey=key}
  const cur=S.players[S.pi];
  const inGame=S.players.some(p=>p.dev===ME);
  if(over){$("onball").textContent="Full time";$("onball").className="label";$("who").textContent="Match over";$("hint").textContent="Start a new game to play again."}
  else{const mine=myTurn();$("onball").textContent=mine?"Your turn":"On the ball";$("onball").className="label"+(mine?" yourturn":"");
    $("who").textContent=cur?cur.name:"";$("hint").textContent=(PR?"First name "+pr[0]+", surname "+pr[1]+" · round "+(S.li+1)+" of "+roundsOf(S):(curClub()?"A player who played for "+curClub()+" whose surname begins with ":curCtry()?"A player from "+curCtry()+" whose surname begins with ":curPos()?"A "+POSN[curPos()].toLowerCase()+" whose surname begins with ":"Surname beginning with ")+L)+(S.mode==="all"&&S.players.length>1?" · turn "+turnNo(S)+" of "+S.players.length:"")}
  $("pass").textContent="Pass ("+signed(passPts(S))+")";
  const P=!over&&(curClub()||curCtry()||curPos());$("posPill").hidden=!P;if(P)$("posPill").textContent=curClub()||curCtry()||POSN[P];
  const canAct=!over&&myTurn();
  $("controls").hidden=!canAct;$("waiting").hidden=canAct||over;
  if(!canAct&&!over&&cur)$("waiting").textContent=(inGame?"":"You're watching this match and can join the next one. ")+"Waiting for "+cur.name+(PR?" to name a player with initials "+pr[0]+" "+pr[1]+"…":(curClub()?" to pick a "+curClub()+" player beginning with "+L+"…":curCtry()?" to pick a player from "+curCtry()+" beginning with "+L+"…":" to pick a "+(curPos()?POSN[curPos()].toLowerCase():"player")+" beginning with "+L+"…"));
  renderTable();renderLog();renderAway();
}
function renderTable(){
  const order=ranked();
  $("scoreHead").textContent=isPairs()||isIntl()?"Points":isKeep()?"Clean sheets":"Goals";
  $("tableLabel").textContent=isPairs()||isIntl()?"Table · most points wins":isKeep()?"Table · most clean sheets wins":isLow()?"Table · fewest goals wins":"Table · most goals wins";
  $("table").innerHTML=order.map((p,k)=>`<tr class="${S.phase==="playing"&&p.i===S.pi?"active":""}"><td class="pos">${k+1}</td><td>${esc(p.name)}${p.dev===ME?' <span class="tag">You</span>':""}</td><td class="r">${p.count}</td><td class="pts">${p.score}</td></tr>`).join("");
}
function renderLog(){
  const nm=i=>S.players[i]?S.players[i].name:"?";
  const items=[...S.turns].reverse();
  $("log").innerHTML=items.length?items.map(t=>`<div><span class="L">${t.letter}${t.club?'<span class="pt">'+esc(t.club)+'</span>':t.ctry?'<span class="pt">'+esc(t.ctry)+'</span>':t.pos?'<span class="pt">'+t.pos.replace("F","ST").replace("D","DEF").replace("M","MID")+'</span>':""}</span><span class="n ${t.pass?"pass":""}">${esc(nm(t.pi))}: ${t.skip?"skipped "+t.letter+" for everyone":t.pass?("passed"+(t.by?" (by "+esc(t.by)+", while away)":"")+(t.free?" (nobody had one, so it's free)":"")):t.wrong?esc(t.name)+" ("+(t.why||(t.club?"wrong club":"wrong country"))+")":esc(t.name)}</span><span class="gl">${t.wrong||t.pass?(t.pts?signed(t.pts):"–"):ptsOf(t)!==t.goals?"0 → "+signed(ptsOf(t)):"+"+t.goals}</span></div>`).join(""):'<div><span class="L">–</span><span class="n pass">No turns yet.</span><span></span></div>';
}
function renderResult(){
  const order=ranked();
  if(!order.length){$("winner").textContent="Full time";$("winSub").textContent="";return}
  if(order.length===1){$("winner").textContent="You scored "+order[0].score;$("winSub").textContent=PRACTICE?"Practice complete. Start a new game to take on your mates.":"";return}
  const top=order.filter(p=>p.score===order[0].score);
  $("winner").textContent=top.length>1?"Draw: "+top.map(p=>p.name).join(" & "):order[0].name+" wins";
  $("winSub").textContent=order.map(p=>p.name+" "+p.score).join(" · ");
}

/* ---------- lobby actions ---------- */
function joinMe(){
  const name=$("myName").value.trim();
  if(!name){flash("Type your name first.","err");$("myName").focus();return}
  ls.set("ag-name",name);
  const v={...(seats[ME]||{}),name,t:seats[ME]?seats[ME].t:Date.now(),u:Date.now()};
  if(!send("seat/"+ME,v)){flash("Still connecting. Try again in a moment.","err");return}
  seats[ME]=v;flash("You're in. Kick off when everyone's here.","ok");render();
}
$("join").onclick=joinMe;
$("myName").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();joinMe()}});
$("addGuest").onclick=()=>{
  const name=$("guestName").value.trim();if(!name)return;
  const id="g"+Math.random().toString(36).slice(2,9),v={name,t:Date.now(),u:Date.now(),guest:true};
  if(!send("seat/"+id,v)){flash("Still connecting. Try again in a moment.","err");return}
  seats[id]=v;$("guestName").value="";render();
};
const GAME_RADIOS=["gameHigh","gameLow","gameKeep","gameClubs","gameEuro","gameIntl1","gameIntlC","gameIntl2"];
const pickedGame=()=>{const r=GAME_RADIOS.find(id=>$(id).checked);return r?$(r).value:"high"};
GAME_RADIOS.forEach(id=>$(id).onchange=()=>commit(g=>{g.game=pickedGame()}));
["modeAll","modeRelay"].forEach(id=>$(id).onchange=()=>commit(g=>{g.mode=$("modeRelay").checked?"relay":"all"}));
$("clearSquad").onclick=()=>$("clearConfirm").hidden=false;
$("clearNo").onclick=()=>$("clearConfirm").hidden=true;
$("clearYes").onclick=()=>{Object.keys(seats).forEach(id=>{send("seat/"+id,null);delete seats[id]});$("clearConfirm").hidden=true;render()};
$("start").onclick=async()=>{
  const list=seatList();
  if(!list.length){flash("Someone needs to join first.","err");return}
  let pairs=null,countries=null,clubs=null;
  const gm=pickedGame();
  if(gm==="clubs"){
    flash("Loading clubs…","");
    try{await loadClubs()}catch(e){flash("Couldn't load the club list. Check your internet and try again.","err");return}
    let recent=[];try{recent=JSON.parse(ls.get("ag-recent-clubs")||"[]")}catch(e){}
    clubs=drawClubs(recent.concat(S.clubs||[]));
    try{ls.set("ag-recent-clubs",JSON.stringify(clubs.filter(Boolean).concat(recent).slice(0,40)))}catch(e){}
    flash("");
  }
  if(gm==="pairs"||gm.startsWith("intl")){
    flash(gm.startsWith("intl")?"Loading international players…":"Loading European players…","");
    let set;try{set=await loadFor({game:gm})}catch(e){flash("Couldn't load the player list. Check your internet and try again.","err");return}
    if(gm==="intlc"){
      let recent=[];try{recent=JSON.parse(ls.get("ag-recent-countries")||"[]")}catch(e){}
      countries=drawCountries(set,recent.concat(S.countries||[]));
      try{ls.set("ag-recent-countries",JSON.stringify(countries.filter(Boolean).concat(recent).slice(0,78)))}catch(e){}
    }
    else if(gm!=="intl1"){
      // every player gets their own two letters each turn, PAIR_ROUNDS turns each
      const n=list.length,relay=$("modeRelay").checked;
      pairs=drawPairs(relay&&n>1?Math.ceil(PAIR_ROUNDS/n)*n:PAIR_ROUNDS,set);if(relay&&n>1&&pairs.length%n)pairs=pairs.slice(0,pairs.length-pairs.length%n);
    }
    flash("");
  }
  commit(g=>{
    g.phase="playing";g.game=pickedGame();g.pairs=pairs;g.countries=countries;g.clubs=clubs;g.positions=randPositions();g.mode=$("modeRelay").checked?"relay":"all";g.li=0;g.turns=[];g.skipped=[];g.used=[];
    g.first=Math.floor(Math.random()*list.length);g.pi=g.first; // random first player
    g.players=list.map(p=>({name:p.name,dev:p.guest?null:p.id,guest:!!p.guest,score:0,count:0}));
    g.dropped=g.mode==="relay"?relayDrops(g.game,list.length):[];skipDead(g);
  });
};

/* ---------- turn actions ---------- */
$("pname").addEventListener("input",()=>{flash("");hideChoices()});
$("pname").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();submit()}});
function turnGuard(g,li,pi){if(g.phase!=="playing"||g.li!==li||g.pi!==pi)return "That turn has moved on.";if(!canPlay(g,ME))return "It's not your turn.";return null}
function hideChoices(){$("choices").hidden=true;$("choices").innerHTML=""}
function showChoices(text,opts){
  const box=$("choices");box.innerHTML="";
  const p=document.createElement("p");p.textContent=text;box.appendChild(p);
  const row=document.createElement("div");row.className="opts";
  opts.forEach(([label,fn,primary])=>{const b=document.createElement("button");b.type="button";b.textContent=label;if(primary)b.className="primary";b.onclick=fn;row.appendChild(b)});
  box.appendChild(row);box.hidden=false;
}
function play(name,key,goals,reveal){
  const li=S.li,pi=S.pi,L=labelAt(S,li);
  hideChoices();
  if(S.used.includes(key)){flash(name+" has already been named this game.","err");return}
  if(commit(g=>{const e=turnGuard(g,li,pi);if(e)return e;if(g.used.includes(key))return name+" has already been named this game.";
    const pts=ptsFor(g,goals);
    g.turns.push({letter:L,pos:!isPairs(g)&&!isCtry(g)&&!isClubs(g)&&g.positions?g.positions[li]:"",ctry:isCtry(g)&&g.countries?g.countries[li]:"",club:isClubs(g)&&g.clubs?g.clubs[li]:"",pi,name,key,goals,pts,pass:false,li});g.used.push(key);
    g.players[pi].score+=pts;g.players[pi].count++;advance(g)})){
    const m=$("msg");m.className="msg ok";m.innerHTML="";const r=document.createElement("span");r.className="reveal";
    if(window.agHaptic)window.agHaptic();
    r.textContent=reveal||(name+": "+goals+" "+unit(goals)+(isLow()&&goals===0?". That's +"+LOW_PENALTY+"!":""));m.appendChild(r);
  }
}
const retry=()=>{hideChoices();$("pname").focus();$("pname").select()};
// A real player who doesn't fit: costs 25 and your go. why: short reason for the match log
function chargeWrong(p,why,text){
  const li=S.li,pi=S.pi;
  if(S.used.includes(uidOf(p))){flash(p.name+" has already been named this game.","err");return}
  if(commit(g=>{const e=turnGuard(g,li,pi);if(e)return e;
    const pts=wrongPts(g);
    g.turns.push({letter:labelAt(g,li),pos:!isCtry(g)&&!isClubs(g)&&g.positions?g.positions[li]:"",ctry:isCtry(g)&&g.countries?g.countries[li]:"",club:isClubs(g)&&g.clubs?g.clubs[li]:"",pi,name:p.name,goals:0,pts,pass:false,wrong:true,why,li});
    g.players[pi].score+=pts;advance(g)}))
    flash(text+" "+signed(wrongPts(S))+" points.","err");
}
function submit(){
  if(isPairs())return submitPairs();
  const q=$("pname").value.trim(),L=LETTERS[S.li],l=L.toLowerCase();
  hideChoices();
  if(!q){flash("Type a player's name first, or pass.","err");return}
  const found=candidates(q),loose=found.filter(p=>looseName(q,p)),all=found.filter(p=>!loose.includes(p));
  if(isKeep()&&!found.length){
    const out=candidates(q,IDX).filter(p=>p.letters.has(l)&&!looseName(q,p));
    // only charge for a name we're sure of: a surname alone could be a keeper we don't have
    const sure=out.find(p=>[p.key,p.key2,p.aliasK].includes(K(q)));
    if(sure){chargeWrong(sure,"not a keeper",sure.name+" isn't a goalkeeper.");return}
    if(out.length){flash("Can't find a goalkeeper called "+q+". Type his full name, or pass.","err");return}
  }
  const fit=all.filter(p=>p.letters.has(l));
  if(all.length&&!fit.length){flash(all[0].name+"'s surname doesn't start with "+L+".","err");return}
  const P=curPos(),want=P?POSN[P].toLowerCase():"",C=curCtry(),CL=curClub();
  if(CL&&!CLUBS_OF){flash("Still loading the clubs. Try again in a second.","");loadClubs().then(render).catch(()=>{});return}
  if(CL&&fit.length&&!fit.some(p=>clubsOf(p).includes(CL))){
    const known=fit.filter(p=>clubsOf(p).length);
    if(!known.length){flash("We don't have club records for "+fit[0].name+". Try someone else, or pass.","err");return}
    const cs=clubsOf(known[0]);
    chargeWrong(known[0],"wrong club",known[0].name+" never played for "+CL+(cs.length<=4?" (his clubs: "+cs.join(", ")+")":"")+".");
    return}
  if(C&&fit.length&&!fit.some(p=>ctryOf(p)===C)){
    const cs=[...new Set(fit.map(ctryOf))].join(" / ");
    chargeWrong(fit[0],"wrong country",fit[0].name+" played for "+cs+", not "+C+".");
    return}
  const posFit=CL?fit.filter(p=>clubsOf(p).includes(CL)):C?fit.filter(p=>ctryOf(p)===C):P?fit.filter(p=>!p.pos||p.pos.includes(P)):fit;
  if(fit.length&&!posFit.length){
    chargeWrong(fit.find(p=>!S.used.includes(uidOf(p)))||fit[0],"wrong position",fit.length===1?fit[0].name+" is listed as a "+posWords(fit[0].pos)+", not a "+want+".":"None of the players called "+q+" are listed as a "+want+".");
    return}
  if(posFit.length){
    const free=posFit.filter(p=>!S.used.includes(uidOf(p)));
    if(!free.length){flash(fit[0].name+" has already been named this game.","err");return}
    if(free.length===1){playOne(free[0]);return}
    const list=[...free].sort((a,b)=>a.name.localeCompare(b.name)).slice(0,16);
    showChoices("Which one do you mean?",list.map(p=>[plabel(p),()=>playOne(p)]).concat([["None of these",retry]]));
    return;
  }
  if(!genericLetterOK(q,L)){flash(q+"'s surname doesn't start with "+L+".","err");return}
  const fz=(loose.length?loose.filter(p=>p.letters.has(l)):fuzzy(q,L)||[]).filter(p=>!S.used.includes(uidOf(p))&&(!P||!p.pos||p.pos.includes(P))&&(!C||ctryOf(p)===C)&&(!CL||clubsOf(p).includes(CL))).sort((a,b)=>a.name.localeCompare(b.name)).slice(0,8);
  if(fz.length){
    showChoices(fz.length===1?"Did you mean "+fz[0].name+"?":"Did you mean one of these?",
      fz.map(p=>[fz.length===1?"Yes, "+plabel(p):plabel(p),()=>playOne(p),fz.length===1]).concat([["No, let me retype",retry]]));
    return;
  }
  flash("Can't find "+(isKeep()?"a goalkeeper":CL?"a player from "+CL:C?"a player from "+C:isIntl()?"an international player":"a player")+" called "+q+" in our list. Check the spelling and try again, or pass.","err");
}
$("submit").onclick=submit;
function passTurn(g,li,pi,by){
  const pts=passPts(g),t={letter:labelAt(g,li),pos:!isPairs(g)&&!isCtry(g)&&!isClubs(g)&&g.positions?g.positions[li]:"",ctry:isCtry(g)&&g.countries?g.countries[li]:"",club:isClubs(g)&&g.clubs?g.clubs[li]:"",pi,pass:true,goals:0,pts,li};
  if(by)t.by=by;
  g.turns.push(t);g.players[pi].score+=pts;advance(g);
}
$("pass").onclick=()=>{const li=S.li,pi=S.pi;commit(g=>{const e=turnGuard(g,li,pi);if(e)return e;passTurn(g,li,pi)})};
/* ---------- someone's disappeared: anyone in the match can pass for them ----------
   After 2 minutes on the same go. If they were passed for last time and haven't been back
   since, 15 seconds is enough. Built here, not in index.html, so it can't clash with an older cached page. */
const AWAY_MS=120000,STILL_AWAY_MS=15000;
let awayKey="",awaySince=0,awayAsk=false;
const awayBox=document.createElement("div");awayBox.id="awayBox";awayBox.className="row";awayBox.hidden=true;awayBox.style.marginTop="12px";awayBox.style.justifyContent="center";
$("waiting").after(awayBox);
const awayTurnKey=()=>S.phase==="playing"?ROOM+":"+S.li+":"+S.pi+":"+S.turns.length:"";
function awayReady(){
  const p=S.players[S.pi];
  if(S.phase!=="playing"||!p||p.guest||p.dev===ME||!S.players.some(x=>x.dev===ME))return false;
  const last=S.turns.filter(t=>t.pi===S.pi).pop();
  return Date.now()-awaySince>=(last&&last.by?STILL_AWAY_MS:AWAY_MS);
}
function renderAway(){
  const k=awayTurnKey();if(k!==awayKey){awayKey=k;awaySince=Date.now();awayAsk=false}
  const show=awayReady(),state=show?k+awayAsk:"";
  awayBox.hidden=!show;
  if(awayBox.dataset.state===state)return; // don't swap buttons under someone's finger
  awayBox.dataset.state=state;awayBox.innerHTML="";
  if(!show)return;
  const p=S.players[S.pi],li=S.li,pi=S.pi;
  const btn=(label,fn,primary)=>{const b=document.createElement("button");b.type="button";b.textContent=label;if(primary)b.className="primary";b.onclick=fn;awayBox.appendChild(b)};
  if(!awayAsk){btn("Pass for "+p.name+" ("+signed(passPts(S))+")",()=>{awayAsk=true;renderAway()});return}
  const q=document.createElement("span");q.textContent="Pass for "+p.name+"? It costs them 15 points, like any pass.";awayBox.appendChild(q);
  btn("Yes, pass",()=>{
    const me=S.players.find(x=>x.dev===ME);
    const ok=commit(g=>{if(awayTurnKey()!==k||g.phase!=="playing"||g.li!==li||g.pi!==pi)return "That turn has moved on.";passTurn(g,li,pi,me?me.name:"a mate")});
    if(ok)flash("Passed for "+p.name+".","ok");
  },true);
  btn("Keep waiting",()=>{awayAsk=false;awaySince=Date.now();renderAway()});
}
setInterval(()=>{if(ROOM&&S.phase==="playing")renderAway()},1000);
const toLobby=()=>commit(g=>{g.phase="lobby";g.li=0;g.pi=0;g.turns=[];g.skipped=[];g.used=[];g.players=[]});
$("restart").onclick=()=>$("confirmRow").hidden=false;
$("noRestart").onclick=()=>$("confirmRow").hidden=true;
$("yesRestart").onclick=()=>{$("confirmRow").hidden=true;toLobby()};
$("again").onclick=toLobby;
$("seeTable").onclick=()=>{viewTable=true;render()};

/* ---------- Two letters (Europe) and International edition ---------- */
const SETS={};
const DATA_V="1.2.0"; // change when the player lists change
const setFile=g=>isIntl(g)?"intl.txt":"europe.txt";
const curSet=()=>SETS[setFile(S)];
const uidOf=p=>p.uid||p.key;
const plabel=p=>p.country?p.name+" ("+p.country+")":p.name;
const STAT_WORD={g:"career goals",a:"career assists",cs:"career clean sheets",pg:"top-flight goals in England",pa:"top-flight assists in England",pcs:"top-flight clean sheets in England",dcs:"top-flight clean sheets in England",ecs:"career clean sheets (estimated)",xg:"career goals (approx.)",ea:"career assists (estimated)",xcs:"career clean sheets (estimated)",ig:"international goals",caps:"international caps"};
function loadFor(g){
  const file=setFile(g);
  if(SETS[file]&&SETS[file].idx)return Promise.resolve(SETS[file]);
  if(SETS[file]&&SETS[file].loading)return SETS[file].loading;
  const st=SETS[file]={};
  st.loading=fetch(file+"?v="+DATA_V).then(r=>{if(!r.ok)throw new Error("load");return r.text()}).then(txt=>{
    const list=[],extra=[];
    for(const line of txt.split("\n")){if(!line)continue;const [name,pos,b,country]=line.split("|");
      const m=b?b.match(/^(\d+)(g|a|cs|pg|pa|pcs|dcs|ecs|xg|xcs|ea|ig|caps)$/):null;list.push([name,m?+m[1]:0,pos||""]);extra.push([m?m[2]:"",country||""])}
    st.idx=mkIdx(list);
    st.idx.forEach((p,i)=>{p.type=extra[i][0];if(extra[i][1]){p.country=extra[i][1];p.uid=p.key+"|"+K(p.country)}});
    st.pairs={};for(const p of st.idx){if(!p.first)continue;const k=p.first[0]+p.lastK[0];if(/^[a-z]{2}$/.test(k))(st.pairs[k]=st.pairs[k]||[]).push(p)}
    return st;
  }).catch(e=>{delete SETS[file];throw e});
  return st.loading;
}
function drawPairs(n,set){
  const ok=Object.keys(set.pairs).filter(k=>set.pairs[k].length>=15),out=[];
  while(out.length<n&&ok.length){const k=ok.splice(Math.floor(Math.random()*ok.length),1)[0];out.push([k[0],k[1]])}
  return out;
}
const pairPool=(f,s)=>((curSet()||{}).idx||[]).filter(p=>p.first&&p.first[0]===f&&p.letters.has(s));
// International edition, one letter: forwards score international goals, everyone else caps
function playOne(p){
  if(!isIntl()){play(p.name,p.key,p.goals);return}
  const n=p.goals||0,w=STAT_WORD[p.type]||"points";
  play(p.name,uidOf(p),n,plabel(p)+": "+n+" "+(n===1?w.replace(/s$/,""):w));
}
function playPair(p){
  const pts=10+(p.goals||0);
  const reveal=p.type?plabel(p)+": 10 + "+(p.goals||0)+" "+STAT_WORD[p.type]+" = "+pts+" points":p.name+": 10 points";
  play(p.name,uidOf(p),pts,reveal);
}
function submitPairs(){
  const q=$("pname").value.trim();hideChoices();
  if(!q){flash("Type a player's name first, or pass.","err");return}
  const SET=curSet();
  if(!SET||!SET.idx){flash("Still loading the player list. Try again in a second.","");loadFor(S).then(render).catch(()=>{});return}
  const [f,s2]=pairOf(S,S.li),F=f.toUpperCase(),S2=s2.toUpperCase();
  const found=candidates(q,SET.idx),loose=found.filter(p=>looseName(q,p)),all=found.filter(p=>!loose.includes(p));
  const fit=all.filter(p=>p.first&&p.first[0]===f&&p.letters.has(s2));
  const tw=K(q).split(" "),typedFits=tw.length>=2&&tw[0][0]===f&&tw.slice(1).some(x=>x[0]===s2);
  if(all.length&&!fit.length&&!typedFits){flash((all.length===1?all[0].name:q)+" doesn't match "+F+" "+S2+". First name must start with "+F+" and surname with "+S2+".","err");return}
  if(fit.length){
    const free=fit.filter(p=>!S.used.includes(uidOf(p)));
    if(!free.length){flash(fit[0].name+" has already been named this game.","err");return}
    if(free.length===1){playPair(free[0]);return}
    const list=[...free].sort((a,b)=>a.name.localeCompare(b.name)).slice(0,16);
    showChoices("Which one do you mean?",list.map(p=>[plabel(p),()=>playPair(p)]).concat([["None of these",retry]]));
    return;
  }
  const w=K(q).split(" ");
  if(w.length<2){flash("Type his first name and surname.","err");return}
  if(w[0][0]!==f||!w.slice(1).some(x=>x[0]===s2)){flash(q+" doesn't match "+F+" "+S2+".","err");return}
  const k=K(q),len=k.replace(/ /g,"").length,lim=len>=9?3:len>=5?2:1;let best=9,hits=[];
  for(const p of pairPool(f,s2)){if(S.used.includes(uidOf(p)))continue;
    const d=Math.min(lev(k,p.key),lev(w[w.length-1],p.lastK)+1);
    if(d<best){best=d;hits=[p]}else if(d===best)hits.push(p)}
  const nearBy=loose.filter(p=>p.first&&p.first[0]===f&&p.letters.has(s2)&&!S.used.includes(uidOf(p)));
  if(nearBy.length){hits=nearBy;best=0}
  if(best<=lim&&hits.length){hits=hits.sort((a,b)=>a.name.localeCompare(b.name)).slice(0,8);
    showChoices(hits.length===1?"Did you mean "+hits[0].name+"?":"Did you mean one of these?",
      hits.map(p=>[hits.length===1?"Yes, "+plabel(p):plabel(p),()=>playPair(p),hits.length===1]).concat([["No, let me retype",retry]]));return}
  flash("Can't find "+(isIntl()?"an international player":"a player")+" called "+q+(isIntl()?" in our list":" in England or Europe's top leagues")+". Check the spelling and try again, or pass.","err");
}

/* ---------- turn alerts ---------- */
const NTFY="https://ntfy.sh/";
const topicFor=dev=>"alphabetgoals-"+ROOM+"-"+dev;
const gameLink=()=>ROOM&&!PRACTICE?inviteLink():publicBase();
const isIOS=/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
let swReg=null,audioCtx=null,myLastMove=0,lastTurnKey=null,flashTimer=null;
if(!NATIVE&&"serviceWorker" in navigator){navigator.serviceWorker.register("sw.js").then(r=>swReg=r).catch(()=>{})}
const notifOK=()=>"Notification" in window&&Notification.permission==="granted";
function unlockAudio(){try{audioCtx=audioCtx||new (window.AudioContext||window.webkitAudioContext)();if(audioCtx.state==="suspended")audioCtx.resume()}catch(e){}}
document.addEventListener("pointerdown",unlockAudio,{once:true});
function chime(){try{if(!audioCtx)return;const t=audioCtx.currentTime;
  [[880,0],[1175,.18]].forEach(([f,d])=>{const o=audioCtx.createOscillator(),g=audioCtx.createGain();o.type="sine";o.frequency.value=f;
    g.gain.setValueAtTime(0.0001,t+d);g.gain.exponentialRampToValueAtTime(0.3,t+d+.02);g.gain.exponentialRampToValueAtTime(0.0001,t+d+.35);
    o.connect(g).connect(audioCtx.destination);o.start(t+d);o.stop(t+d+.4)})}catch(e){}}
function turnText(g){if(isPairs(g)){const pr=pairOf(g,g.li).map(x=>x.toUpperCase());return "Your turn: name a player with initials "+pr[0]+" "+pr[1];}
  const L=LETTERS[g.li],P=isKeep(g)?"G":(g.positions?g.positions[g.li]:null);
  if(isClubs(g)&&g.clubs)return "Your turn: a "+g.clubs[g.li]+" player beginning with "+L;
  if(isCtry(g)&&g.countries)return "Your turn: a player from "+g.countries[g.li]+" beginning with "+L;
  return "Your turn: "+(P?"a "+POSN[P].toLowerCase():"a player")+" beginning with "+L;}
function flashTitle(){if(flashTimer)return;const base=document.title;let on=false;
  flashTimer=setInterval(()=>{document.title=(on=!on)?"🔔 Your turn!":base},1000);
  const stop=()=>{if(!document.hidden){clearInterval(flashTimer);flashTimer=null;document.title=base;document.removeEventListener("visibilitychange",stop)}};
  document.addEventListener("visibilitychange",stop);}
function alertMyTurn(){
  chime();if(window.agHaptic)window.agHaptic();
  try{navigator.vibrate&&navigator.vibrate([200,100,200])}catch(e){}
  if(document.hidden){
    flashTitle();
    if(notifOK()){const body=turnText(S),opts={body,tag:"ag-turn",renotify:true,icon:"icon-192.png",badge:"icon-192.png"};
      if(swReg&&swReg.showNotification)swReg.showNotification("Alphabet Goals ⚽",opts).catch(()=>{});
      else{try{new Notification("Alphabet Goals ⚽",opts)}catch(e){}}}
  }
}
function checkMyTurn(){
  const mine=S.phase==="playing"&&S.players.length>1&&S.players[S.pi]&&S.players[S.pi].dev===ME;
  const key=mine?S.li+":"+S.pi+":"+S.turns.length:null;
  if(mine&&key!==lastTurnKey&&lastTurnKey!==undefined&&Date.now()-myLastMove>1500)alertMyTurn();
  lastTurnKey=key;
}
lastTurnKey=undefined; // no alert for the state that loads with the page
setTimeout(()=>{if(lastTurnKey===undefined)lastTurnKey=null},4000);
function notifyNext(before,g){
  myLastMove=Date.now();
  if(g.phase!=="playing")return;
  const p=g.players[g.pi];if(!p||!p.dev||p.dev===ME)return;
  if(before.phase==="playing"&&before.li===g.li&&before.pi===g.pi)return; // turn didn't move on
  const seat=seats[p.dev];if(!seat||!seat.ntfy)return;
  fetch(NTFY+topicFor(p.dev),{method:"POST",body:turnText(g),headers:{Title:"Alphabet Goals - your go!",Tags:"soccer",Priority:"high",Click:gameLink()}}).catch(()=>{});
}
function renderAlerts(){
  const pop=notifOK(),lock=!!(seats[ME]&&seats[ME].ntfy);
  const st=$("alertState");st.textContent=[pop?"pop-ups on":"",lock?"lock screen on":""].filter(Boolean).join(" · ")||"off";
  st.className="astate"+(pop||lock?" on":"");
  $("ntfyTopic").value=topicFor(ME);
  $("ntfyDeep").href="ntfy://ntfy.sh/"+topicFor(ME);
  $("stepAndroid").hidden=isIOS;$("stepIosLead").textContent=isIOS?"Copy your alert code":"If that button does nothing, copy your alert code";
  $("alertOn").textContent=pop?"Alerts are on ✓":"Turn on alerts";
}
function setNtfyFlag(){if(!seats[ME])return;const v={...seats[ME],ntfy:true,u:Date.now()};if(send("seat/"+ME,v))seats[ME]=v;renderAlerts()}
$("alertOn").onclick=async()=>{
  unlockAudio();chime();
  const m=$("alertOnMsg");
  if(!("Notification" in window)){m.className="msg";m.textContent=isIOS?"Sound and buzz are on. For pop-ups on iPhone, add the game to your Home Screen first (Share → Add to Home Screen), open it from there and tap this again.":"Sound is on. This browser doesn't do pop-up notifications.";return}
  try{const r=await Notification.requestPermission();
    m.className="msg "+(r==="granted"?"ok":"err");
    m.textContent=r==="granted"?"Done. You'll get a pop-up when it's your go.":"Notifications are blocked. Allow them for this site in your browser settings, then tap again.";
  }catch(e){m.textContent="Couldn't turn on pop-ups in this browser."}
  renderAlerts();
};
$("copyTopic").onclick=()=>{const v=$("ntfyTopic").value;
  (navigator.clipboard?navigator.clipboard.writeText(v):Promise.reject()).then(()=>{$("ntfyMsg").className="msg ok";$("ntfyMsg").textContent="Copied. Now paste it in ntfy."}).catch(()=>{$("ntfyTopic").select()});
  setNtfyFlag();};
$("ntfyDeep").addEventListener("click",()=>setNtfyFlag());
$("ntfyTest").onclick=()=>{
  setNtfyFlag();const m=$("ntfyMsg");m.className="msg";m.textContent="Sending…";
  fetch(NTFY+topicFor(ME),{method:"POST",body:"Test alert. This is what you'll see when it's your go.",headers:{Title:"Alphabet Goals - test",Tags:"soccer",Click:gameLink()}})
    .then(r=>{m.className="msg "+(r.ok?"ok":"err");m.textContent=r.ok?"Sent. Check your phone. If nothing arrives, make sure you subscribed in ntfy.":"Couldn't send just now. Try again in a moment."})
    .catch(()=>{m.className="msg err";m.textContent="Couldn't send. Check your internet and try again."});
};

/* ---------- home, invites, leaving ---------- */
function inviteText(){return "⚽ Alphabet Goals: name a footballer for every letter, best score wins. Tap to join my game:\n"+inviteLink()}
function renderHome(){
  const last=ls.get("ag-room");$("backGame").hidden=!validRoom(last);
}
function homeName(){
  const n=$("homeName").value.trim();
  if(!n){$("homeMsg").className="msg err";$("homeMsg").textContent="Type your name first.";$("homeName").focus();return null}
  ls.set("ag-name",n);$("myName").value=n;$("homeMsg").textContent="";return n;
}
function seatMe(name){
  const v={...(seats[ME]||{}),name,t:seats[ME]?seats[ME].t:Date.now(),u:Date.now()};
  if(send("seat/"+ME,v)){seats[ME]=v;render();return true}
  return false;
}
function seatWhenReady(name,tries){
  tries=tries||0;
  if(seatMe(name))return;
  if(tries<40&&ROOM)setTimeout(()=>seatWhenReady(name,tries+1),250);
}
$("newGame").onclick=()=>{const n=homeName();if(!n)return;enterRoom(newRoomId(),false);seatWhenReady(n)};
$("practice").onclick=()=>{const n=homeName();if(!n)return;enterRoom("practice",true);seatWhenReady(n)};
$("backGame").onclick=()=>{const r=ls.get("ag-room");if(validRoom(r))enterRoom(r,false)};
$("homeName").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();$("newGame").click()}});
$("leaveBtn").onclick=()=>{if(ROOM&&S.phase==="lobby"&&seats[ME]&&!PRACTICE){send("seat/"+ME,null)}leaveRoom(false)};
$("howBtn").onclick=()=>{const d=$("howto");if(d.showModal)d.showModal();else d.setAttribute("open","")};
$("howto").addEventListener("click",e=>{if(e.target===$("howto"))$("howto").close()});
$("copyLink").onclick=()=>{const v=inviteLink(),m=$("inviteMsg");
  (navigator.clipboard?navigator.clipboard.writeText(v):Promise.reject()).then(()=>{m.className="msg ok";m.textContent="Link copied. Paste it to your mates."}).catch(()=>{m.className="msg";m.textContent=v})};
$("shareBtn").onclick=async()=>{
  const data={title:"Alphabet Goals",text:"⚽ Join my Alphabet Goals game",url:inviteLink()};
  try{
    if(NATIVE&&window.Capacitor.Plugins&&window.Capacitor.Plugins.Share)await window.Capacitor.Plugins.Share.share({...data,dialogTitle:"Invite your mates"});
    else if(navigator.share)await navigator.share(data);
  }catch(e){}
};
if(NATIVE){
  const PL=window.Capacitor.Plugins||{};
  window.agHaptic=()=>{try{PL.Haptics&&PL.Haptics.impact({style:"MEDIUM"})}catch(e){}};
  try{PL.StatusBar&&PL.StatusBar.setStyle({style:"DARK"})}catch(e){}
  // Android back button: close the guide, then go home, then leave the app
  if(PL.App)PL.App.addListener("backButton",()=>{
    const d=$("howto");if(d.open){d.close();return}
    if(ROOM){$("leaveBtn").click();return}
    PL.App.exitApp();
  });
  // coming back to the app: reconnect quickly
  if(PL.App)PL.App.addListener("resume",()=>connStatus(NET&&NET.connected));
}
window.addEventListener("online",()=>connStatus(NET&&NET.connected));
window.addEventListener("offline",()=>connStatus(false,PRACTICE?null:"You're offline. Moves will send when you're back."));

(function boot(){
  const g=new URLSearchParams(location.search).get("g");
  if(validRoom(g)){enterRoom(g,false);return}
  render();
})();
