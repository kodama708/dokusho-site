'use strict';
// 読書記録の画面。設計メモは Notion「日常 / 自作アプリ / 読書記録（仮）」
{
const $=i=>document.getElementById(i),esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const key=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const ago=n=>{const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()-n);return key(d)},today=()=>ago(0);

// ---------- スマホの中の保存場所 ----------
const dbP=new Promise((ok,ng)=>{const q=indexedDB.open('dokusho',1);q.onupgradeneeded=()=>{q.result.createObjectStore('kv');q.result.createObjectStore('photos')};q.onsuccess=()=>ok(q.result);q.onerror=()=>ng(q.error)});
const get=async(st,k)=>{const q=(await dbP).transaction(st).objectStore(st).get(k);return new Promise((ok,ng)=>{q.onsuccess=()=>ok(q.result);q.onerror=()=>ng(q.error)})};
// ops：[場所, 名前, 値]。値が undefined なら消す。全部できるか、全部やめるか
const put=async ops=>{const t=(await dbP).transaction(['kv','photos'],'readwrite');for(const[st,k,v]of ops)v===undefined?t.objectStore(st).delete(k):t.objectStore(st).put(v,k);return new Promise((ok,ng)=>{t.oncomplete=ok;t.onerror=t.onabort=()=>ng(t.error)})};
// 記録の形：books の1冊は id・isbn・t 題名・k 題名の読み・a 著者（、区切り）・ak 最初の著者の読み・p 出版社・s 棚（want unread read done）
// days 読んだ日・ink 日ごとのハンコ（c 色 r 傾き s かすれ o 濃さ）・page 今のページ・total 全ページ・done 読み終えた日（''は不明、null はまだ）
// sr 手で付けたシリーズ名・img Google の表紙・ph 自分で撮った表紙の写真 id・was と prev 今日のハンコを取り消すための控え
let books=[],front=null,cfg={gkey:'',token:'',repo:'kodama708/dokusho-data',who:'main'},ready=false,last='',queue=Promise.resolve();
// u は本を直した時刻（控えと合わせるとき、新しいほうを残す）。del は消した本。bk は控えの管理：rev 今の版・done 控え済みの版・sha 控えの目印・up 送った写真・at 最後に控えた時刻
let del={},bk={rev:0,done:0,sha:null,up:{},at:0};const snap=new Map(),bj=b=>JSON.stringify({...b,u:0});
const state=()=>({v:1,books,del,ink,sort,front:front?.id||''});
function save(){
 if(!ready)return;let ch=false;const ids=new Set(books.map(b=>b.id));
 for(const b of books){const x=bj(b);if(snap.get(b.id)!==x){b.u=Date.now();snap.set(b.id,x);ch=true}}
 for(const id of[...snap.keys()])if(!ids.has(id)){snap.delete(id);del[id]=Date.now();ch=true}
 const j=JSON.stringify(state());if(j===last)return;last=j;if(ch)bk.rev++;
 const v=JSON.parse(j),m={...bk,up:{...bk.up}};queue=queue.then(()=>put([['kv','state',v],['kv','bk',m]])).then(()=>{$('warn').hidden=true},e=>{console.warn(e);last='';$('warn').hidden=false});
 if(ch){status();later()}
}
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);

// ---------- 表紙 ----------
const photos=new Map();
const loadPhoto=async id=>{if(!photos.has(id)){const v=await get('photos',id);if(v)photos.set(id,v)}return photos.get(id)};
const PAL=[['#1f4e79','#fff'],['#7b2f3a','#fff'],['#2e6b57','#fff'],['#8a5a1f','#fff'],['#4d3f78','#fff'],['#e8dcbc','#4a2c19'],['#40566b','#fff'],['#a8452f','#fff']];
const hs=s=>[...s].reduce((a,c)=>(a*31+c.codePointAt(0))>>>0,7);
const okImg=u=>/^https:\/\/books\.google\.[a-z.]+\//.test(u||'');
const cov=b=>{const[g,c]=PAL[hs(b.t||'本')%PAL.length],pic=b.data||(b.ph&&photos.get(b.ph));
 return`<span class="cv" style="background:${g};color:${c}"><u></u><b>${esc(b.t||'')}</b><i>${esc(lead(b))}</i>${pic?`<img alt="" src="${esc(pic)}">`:b.ph?`<img alt="" data-ph="${esc(b.ph)}">`:okImg(b.img)?`<img alt="" src="${esc(b.img)}">`:''}</span>`};
const fill=()=>{for(const i of document.querySelectorAll('img[data-ph]')){const id=i.dataset.ph;i.removeAttribute('data-ph');loadPhoto(id).then(v=>{v?i.src=v:i.remove()}).catch(()=>i.remove())}};
const badCover=i=>{if(okImg(i.src)&&self.caches)caches.open('dokusho-covers').then(c=>c.delete(i.src)).catch(()=>{});i.remove()};
document.addEventListener('error',e=>{if(e.target.matches?.('.cv img'))badCover(e.target)},true);
document.addEventListener('load',e=>{if(e.target.matches?.('.cv img')&&e.target.naturalWidth<10)badCover(e.target)},true);
const readImg=async f=>{const u=URL.createObjectURL(f);try{const im=new Image();im.src=u;await im.decode();return im}finally{setTimeout(()=>URL.revokeObjectURL(u),0)}};
const shrink=im=>{const W=im.naturalWidth,H=im.naturalHeight,k=Math.min(1,560/Math.max(W,H)),c=document.createElement('canvas');c.width=Math.round(W*k);c.height=Math.round(H*k);c.getContext('2d').drawImage(im,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.82)};

// ---------- 本の情報を調べる ----------
const half=s=>String(s||'').replace(/[Ａ-Ｚａ-ｚ０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)).replace(/　/g,' ').trim();
const person=s=>{const q=half(s).split(/[,，]/).map(x=>x.trim()).filter(x=>x&&!/^\d{3,4}\s*-/.test(x));return/^[\x20-\x7e]+$/.test(q.join(''))?q.reverse().join(' '):q.join('').replace(/\s+/g,'')};
const title=s=>half(s).split(/ [:：] /)[0].replace(/\s*[.．]\s*(?=(?:巻?\d+巻?|上|中|下)(?:巻)?$)/,' ').trim();
const toH=s=>String(s||'').normalize('NFKC').replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
const json=async u=>{const q=await fetch(u,{signal:AbortSignal.timeout?.(9000)}),j=await q.json().catch(()=>null);if(!q.ok)throw Object.assign(Error('http'),{code:q.status});return j};
async function openbd(isbn){
 const o=(await json('https://api.openbd.jp/v1/get?isbn='+isbn))?.[0];if(!o)return null;
 const D=o.onix?.DescriptiveDetail||{},T=D.TitleDetail?.TitleElement?.TitleText||{},m=o.summary||{};
 const C=[].concat(D.Contributor||[]).map(c=>[person(c.PersonName?.content),person(c.PersonName?.collationkey)]).filter(x=>x[0]);
 let t=title(T.content||m.title);const v=half(m.volume);if(v&&/^(巻?\d+巻?|上|中|下)$/.test(v)&&!t.endsWith(v))t+=' '+v;
 const seen=new Set(),A=C.filter(([n])=>!seen.has(n)&&seen.add(n));
 return{t,k:toH(String(T.collationkey||'').split(/ [:：] /)[0]).replace(/\s+/g,''),a:A.length?A.map(x=>x[0]).join('、'):half(m.author).split(/\s+(?=\S+,)/).map(person).join('、'),ak:toH(A[0]?.[1]),p:half(m.publisher)};
}
async function google(isbn,k=cfg.gkey){
 if(!k)return null;
 const g=(await json(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&country=JP&key=${encodeURIComponent(k)}`))?.items||[];
 const L=[...g.filter(x=>x.volumeInfo?.industryIdentifiers?.some(y=>y.identifier===isbn)),...g].map(x=>x.volumeInfo||{});if(!L.length)return null;
 const m=L.find(x=>x.imageLinks)?.imageLinks,u=(m?.thumbnail||m?.smallThumbnail||'').replace(/^http:/,'https:').replace('&edge=curl','');
 return{t:title(L[0].title),a:(L[0].authors||[]).map(half).join('、'),p:half(L[0].publisher),total:+L.find(x=>x.pageCount)?.pageCount||0,img:okImg(u)?u:''};
}
async function lookup(isbn){
 const[o,g]=await Promise.allSettled([openbd(isbn),google(isbn)]),a=o.value||{},b=g.value||{};
 return{isbn,t:a.t||b.t||'',k:a.k||'',a:a.a||b.a||'',ak:a.ak||'',p:a.p||b.p||'',total:b.total||0,img:b.img||'',
  note:o.status==='rejected'&&g.status==='rejected'?'電波が届かないようです。手で入れるか、あとでもう一度読んでください。':!a.t&&!b.t?'本の情報が見つかりませんでした。手で入れてください。':o.status==='rejected'?'一部の情報を取れませんでした。':g.status==='rejected'?'表紙とページ数を取れませんでした。':!cfg.gkey?'右上の「≡」で Google の鍵を入れると、表紙とページ数も入ります。':''};
}
const shop=b=>/^97[89]\d{10}$/.test(b.isbn||'')?`<a class="shop" target="_blank" rel="noopener" href="https://www.kinokuniya.co.jp/f/dsg-01-${b.isbn}">本屋のページで確かめる</a>`:'';
let tab='unread',view='S',mon=new Date();mon.setDate(1);
let lateK='',cur=null,mode='',buf='',before=0,fresh=false,form=null,opener=null;
const ST=[['want','買いたい'],['unread','未読'],['read','読んでる'],['done','読了']];
const peek=b=>`<span class="pk${b.days.includes(today())?' on':''}" style="--dot:${INK[b.ink?.[today()]?.c||0][1]}"></span>`;
// 著者が何人もいるときは、最初の人の棚に並べる
const lead=b=>(b.a||'').split('、')[0];
const nm=x=>String(x||'').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96)).replace(/[\s・、。]/g,'');
const col=new Intl.Collator('ja'),tk=b=>nm(b.k||ser0(b)||b.t),byT=(x,y)=>col.compare(tk(x),tk(y))||vol(x)-vol(y);
const hit=(b,q)=>[b.t,b.a,ser(b),b.k,b.ak].some(x=>nm(x).includes(q));
let find=false,fq='';
// シリーズ：手で入れた名前が優先。なければ「○○ 上」「○○ 2」のような題名から推測する
const VOL=/^(.+?)[\s　（(]+(?:第?巻?(\d+)巻?|(上|中|下)巻?)[）)]?$/;
const ser0=b=>b.t.match(VOL)?.[1]||'',ser=b=>b.sr||ser0(b),vol=b=>{const m=b.t.match(VOL);return m?+m[2]||'上中下'.indexOf(m[3])+1:0};
const pack=(L,tag)=>{let h='';for(let i=0;i<L.length;i+=4){const q=L.slice(i,i+4);h+=`<div class="row">${q.map(b=>`<button data-open="${books.indexOf(b)}" aria-label="${esc(b.t)}">${cov(b)}</button>`).join('')}</div><div class="board tg">${tag(q)}</div>`}return h};
const byAuthor=L=>{
 const g=new Map();for(const b of L){const a=lead(b)||'作者なし';g.set(a,[...(g.get(a)||[]),b])}
 const yk=v=>nm(v.find(b=>b.ak)?.ak||lead(v[0]));
 const many=[...g].filter(([,v])=>v.length>1).sort((x,y)=>col.compare(yk(x[1]),yk(y[1]))),one=[...g].filter(([,v])=>v.length<2).flatMap(([,v])=>v).sort((x,y)=>col.compare(yk([x]),yk([y])));
 return many.map(([a,v])=>{
  const n=k=>v.filter(b=>ser(b)===k).length,sk=k=>v.filter(b=>ser(b)===k).map(tk).sort(col.compare)[0],S=b=>n(ser(b))>1?ser(b):'';
  v=[...v].sort((x,y)=>S(x)===S(y)?S(x)?vol(x)-vol(y)||(x.done<y.done?-1:1):byT(x,y):!S(x)?1:!S(y)?-1:col.compare(sk(S(x)),sk(S(y)))||(S(x)<S(y)?-1:1));
  return`<div class="plate"><span>${esc(a)}</span>${v.length}冊</div>`+pack(v,q=>{let o='';for(let i=0;i<q.length;){const k=S(q[i]);let j=i+1;while(k&&j<q.length&&S(q[j])===k)j++;o+=k?`<span style="grid-column:span ${j-i}">${esc(k)}</span>`:'<i></i>';i=j}return o})}).join('')
  +(one.length?'<div class="plate"><span>1冊ずつの作者</span></div>'+pack(one,q=>q.map(b=>`<span>${esc(lead(b)||'作者なし')}</span>`).join('')):'')};
let sort='kana';
const pct=b=>b.total?Math.min(100,Math.round(b.page/b.total*100)):0;
const prog=b=>b.total?`${b.page} / ${b.total}ページ${b.page>b.total?'（全ページ数より大きい）':`（${pct(b)}％）`}`:b.page?`${b.page}ページまで`:'';
// 月ごとのハンコの絵（24×22、f=インク k=紙の色）
const spin=(n,h)=>Array.from({length:n},(_,i)=>`<g transform="rotate(${360/n*i} 12 11)">${h}</g>`).join('');
const MON=[['だるま','<path d="M12 .5c7 0 10.500 5 10.500 11.500S18.500 21.500 12 21.500 1.500 18 1.500 12 5 .5 12 .5z"/><ellipse class="k" cx="12" cy="9.500" rx="7" ry="5.500"/><circle cx="9" cy="9.500" r="1.600"/><circle cx="15" cy="9.500" r="1.600"/><path class="s" d="M10.500 12.800h3"/><path class="ks" d="M6 17.500c2 1.500 4 2 6 2s4-.5 6-2"/>'],
['雪うさぎ','<path d="M1 21C1 12 6 8.500 12.500 8.500S23 13 23 21z"/><ellipse cx="7" cy="5.500" rx="2.300" ry="5.500" transform="rotate(-28 7 5.500)"/><ellipse cx="13.500" cy="4.800" rx="2.300" ry="5" transform="rotate(-8 13.500 4.800)"/><circle class="k" cx="8" cy="14.500" r="1.500"/><circle class="k" cx="15" cy="14.500" r="1.500"/>'],
['つくし','<ellipse cx="8" cy="5" rx="3.800" ry="5"/><path d="M6.800 9h2.400v13H6.800zM5 14h6l-1.500 3h-3zM16 14h2.200v8H16z"/><ellipse cx="17" cy="11" rx="3.200" ry="4"/><path class="ks" d="M4.500 4h7M4.500 7h7M14 10h6M14 12.800h6"/>'],
['桜',spin(5,'<path style="stroke:var(--paper);stroke-width:.9" d="M12 11.500C5.500 9.500 5 3.500 9.500 .3L12 2.800 14.500 .3C19 3.500 18.500 9.500 12 11.500z"/>')+'<circle class="k" cx="12" cy="11" r="1.900"/>'],
['こいのぼり','<path d="M1 1h1.800v21H1z"/><path d="M4 6c5-3.500 11-3 15 0l4.500-3-1.500 8 1.500 8-4.500-3c-4 3-10 3.500-15 0z"/><circle class="k" cx="7.500" cy="9" r="1.700"/><path class="ks" d="M11 6c2 3 2 7 0 10M15 6c2 3 2 7 0 10"/>'],
['あじさい','<circle cx="12" cy="9" r="9"/><path d="M1 21c1-5 5-6 9-4-2 4-5 5-9 4zM23 21c-1-5-5-6-9-4 2 4 5 5 9 4z"/>'+[[8,6],[15.500,5.500],[12,11],[6.500,11.500],[17.500,11.500]].map(([x,y])=>`<path class="ks" d="M${x-1.600} ${y-1.600}l3.200 3.200M${x+1.600} ${y-1.600}l-3.200 3.200"/>`).join('')],
['風鈴','<path class="s" d="M12 0v2M12 7v8"/><path d="M7 12.500A6.800 6.800 0 1 1 17 12.500z"/><path class="ks" d="M7 6.500c1.700-1.500 3.300 1.500 5 0s3.300 1.500 5 0M7.500 10h9"/><path d="M9.800 14.800h4.400V22H9.800z"/>'],
['ひまわり',spin(12,'<ellipse cx="12" cy="2.800" rx="2" ry="3.200"/>')+'<circle cx="12" cy="11" r="6.500"/><circle class="k" cx="12" cy="11" r="5.600"/><circle cx="12" cy="11" r="4.500"/><path class="ks" d="M9 9l6 4M9 13l6-4M12 7.500v7" style="stroke-width:.8"/>'],
['月見だんご','<circle cx="12" cy="4" r="3.700"/><circle cx="8" cy="10" r="3.700"/><circle cx="16" cy="10" r="3.700"/><path d="M2 14.500h20v2H2zM6 17h12l1.500 5h-15z"/><circle class="k" cx="12" cy="19.500" r="1.300"/>'],
['落ち葉','<path d="M12 15C6 15 2 12 .8 6.500 4 2.500 8 1 11 1.200L12 6l1-4.800c3-.2 7 1.300 10.200 5.300C22 12 18 15 12 15z"/><path class="s" d="M12 14c0 3 .5 5.500 3 7.500"/><path class="ks" d="M12 14L6 5.500M12 14l6-8.500"/>'],
['どんぐり','<path d="M11 0h2v3h-2zM2.500 9C2.500 4.500 7 2.500 12 2.500S21.500 4.500 21.500 9z"/><path d="M4.500 10.300h15c0 6-3.500 9.700-7.500 11.700-4-2-7.500-5.700-7.500-11.700z"/><path class="ks" d="M6 6.500h12M8 12.500c0 2.500 1 4.500 2.300 5.800"/>'],
['雪の結晶',spin(6,'<path class="s" d="M12 11V.8M12 5L9 2.500M12 5l3-2.500M12 8l-2-1.700M12 8l2-1.700"/>')]];
const INK=[['朱色','#bd2f2a'],['藍色','#234f86'],['深緑','#2c6a45'],['紫','#6c3f87'],['桃色','#c9487c'],['こげ茶','#6a4326']];let ink=0,inkOpen=false;
const tin=(i,at)=>`<button class="tin" ${at} aria-label="${INK[i][0]}"><span style="background:${INK[i][1]}"></span></button>`;
const inkOf=(b,k,i)=>b.ink?.[k]||{c:[0,0,1,0,2,0,3,0][i%8],r:[-9,5,-3,8,-6,3][i%6],s:i*7+3,o:.88};
const hanko=(k,last,q)=>{const[y,m,d]=k.split('-');let z=q.s;const rnd=()=>(z=(z*9301+49297)%233280)/233280;
 const dust=Array.from({length:11},()=>`<ellipse cx="${rnd()*70|0}" cy="${rnd()*70|0}" rx="${(rnd()*2.2+.5).toFixed(1)}" ry="${(rnd()+.4).toFixed(1)}"/>`).join('');return`<svg viewBox="0 0 70 70" role="img" aria-label="${+m}月${+d}日" style="rotate:${q.r}deg;opacity:${q.o};color:${INK[q.c||0][1]}"><g fill="none" stroke="currentColor"><circle cx="35" cy="35" r="32" stroke-width="2.5"/><path d="M7 20h56M4 39h62" stroke-width="2"/></g><g fill="currentColor" text-anchor="middle" font-weight="700" font-family="Zen Maru Gothic,sans-serif"><text x="35" y="16.500" font-size="10">${y}</text><text x="35" y="36" font-size="18">${+m}.${+d}</text>${last?'<text x="35" y="57" font-size="16">読了</text>':''}</g>${last?'':`<svg class="mon" x="23" y="41.500" width="24" height="22" viewBox="0 0 24 22">${MON[m-1][1]}</svg>`}<g fill="#f6ebd0">${dust}</g></svg>`};
const inMon=(k,d)=>k.startsWith(key(d).slice(0,7));
const stat=d=>[new Set(books.flatMap(b=>b.days.filter(k=>inMon(k,d)))).size,books.filter(b=>b.done&&inMon(b.done,d)).length];
function draw(){
 $('vShelf').hidden=view!=='S';$('vCal').hidden=view!=='C';
 $('nS').setAttribute('aria-pressed',view==='S');$('nC').setAttribute('aria-pressed',view==='C');
 const now=new Date(),[n]=stat(now);$('sum').innerHTML=`${now.getMonth()+1}月 読んだ日 <strong>${n}</strong>日`;
 const rd=books.filter(b=>b.s==='read');if(!rd.includes(front))front=rd[0]||null;
 $('hero').innerHTML=front?`<button data-open="${books.indexOf(front)}" aria-label="${esc(front.t)}の読書カードを開く">${peek(front)}${cov(front)}</button><div class="r"><h2>${esc(front.t)}</h2><span style="font-size:14px">${prog(front)}</span>${front.total?`<div class="track"><div style="width:${pct(front)}%"></div></div>`:''}<div class="others">${rd.filter(b=>b!==front).map(b=>`<button data-front="${books.indexOf(b)}" aria-label="${esc(b.t)}に切り替える">${peek(b)}${cov(b)}</button>`).join('')}</div></div>`:books.length?'<p class="none">読んでる本はありません。未読の本を開いてハンコを押すと、ここに出ます。</p>':'<div class="hello"><h2>最初の1冊を入れましょう</h2><button class="big" data-do="scan">バーコードを読む</button><button class="lnk" data-do="hand">手で入れる</button></div>';
 $('tabs').innerHTML=ST.map(([k,l])=>`<button data-tab="${k}" aria-pressed="${tab===k}">${l} ${books.filter(b=>b.s===k).length}</button>`).join('');
 const L=books.filter(b=>b.s===tab);let h='';$('hero').hidden=$('tabs').hidden=$('sort').hidden=find;$('fbar').hidden=!find;
 for(const x of $('sort').querySelectorAll('[data-sort]')){x.hidden=tab!=='done';x.setAttribute('aria-pressed',x.dataset.sort===sort)}$('ord').textContent=tab==='want'?'あいうえお順':'';
 if(tab==='done'||tab==='want')L.sort(byT);
 const q=nm(fq),R=find&&q?books.filter(b=>hit(b,q)).sort(byT):[];
 if(find)h=R.length?pack(R,c=>c.map(b=>`<span>${ST.find(x=>x[0]===b.s)[1]}</span>`).join('')):`<p>${q?'見つかりませんでした。':'題名・作者・シリーズ名の一部を入れると、全部の棚から探します。ひらがなでも探せます。'}</p>`;
 else if(tab==='done'&&sort==='by'&&L.length)h=byAuthor(L)+'<div class="row"></div><div class="board"></div>';else
 for(let i=0;i<Math.max(3,Math.ceil(L.length/4));i++)h+=`<div class="row">${L.slice(i*4,i*4+4).map(b=>`<button data-open="${books.indexOf(b)}" aria-label="${esc(b.t)}">${cov(b)}</button>`).join('')}</div><div class="board"></div>`;
 $('shelf').innerHTML=h;
 const y=mon.getFullYear(),m=mon.getMonth(),[a,c]=stat(mon);$('mt').textContent=`${y}年${m+1}月`;
 $('ms').innerHTML=`<span>読んだ日<b>${a}</b>日</span><span>読了<b>${c}</b>冊</span>`;
 h='<span></span>'.repeat(new Date(y,m,1).getDay());
 for(let d=1;d<=new Date(y,m+1,0).getDate();d++){const k=key(new Date(y,m,d)),bs=books.filter(b=>b.days.includes(k));
  h+=`<button data-day="${k}" ${k>today()?'disabled style="opacity:.45"':''} aria-label="${m+1}月${d}日 ${bs.length}冊"><span class="${k===today()?'t':''}">${d}</span><span class="c">${bs.slice(0,2).map(cov).join('')}</span>${bs.some(b=>b.done===k)?'<em>了</em>':''}</button>`}
 $('days').innerHTML=h;fill();save();
}
const show=(h,full)=>{if($('ov').hidden)opener=document.activeElement;$('card').className='card'+(full?' full':'');$('card').innerHTML=h;$('ov').hidden=false;if(!h.includes('id="cam"'))stopCam();fill();save()};
const close=()=>{stopCam();$('ov').hidden=true;$('card').innerHTML='';cur=null;mode='';lateK='';form=null;draw();if(hold||left())later();opener?.isConnected&&opener.focus()};
const top=(t,x='')=>`<div class="top"><h2>${t}</h2>${x}<button data-do="close" aria-label="閉じる">×</button></div>`;
function drawCard(){
 const b=cur,has=b.days.includes(today()),days=[...b.days].sort();
 let foot='';
 if(mode)foot=`<div class="disp"><span>${mode==='total'?'全部で':lateK&&lateK!==today()?'いま':'今日は'}</span><b id="num">${buf||(mode==='total'?b.total||'':b.page||'')}</b><span>${mode==='total'?'ページ':'ページまで'}</span></div><div class="pad">${[1,2,3,4,5,6,7,8,9].map(n=>`<button data-n="${n}">${n}</button>`).join('')}<button data-n="x" aria-label="1文字消す">⌫</button><button data-n="0">0</button><button class="ok" data-do="${mode==='total'?'tdone':'close'}">${mode==='total'?'決める':'閉じる'}</button></div>`;
 else if(b.s==='unread'&&has)foot='<button class="big" data-do="again">また読む</button>';
 else if(b.s==='want')foot='<button class="big" data-do="buy">買った</button>';
 const links=[];
 if(mode==='page'&&fresh)links.push('<button class="lnk" data-do="undo">ハンコを取り消す</button>');
 if(b.s==='read'&&b.days.length)links.push(`<button class="lnk fin${full(b)?' on':''}" id="fin" data-do="fin">読み終わった</button>`);
 if(b.s==='read'&&mode!=='total')links.push(`<button class="lnk" id="tot" data-do="total"${b.total&&b.page<=b.total?' hidden':''}>${b.total?'全ページ数を直す':'全ページ数を入れる'}</button>`);
 if(fresh==='wait'&&mode!=='total')foot=inkOpen?`<div class="tins" role="group" aria-label="インクの色">${INK.map((_,i)=>tin(i,`data-ink="${i}" aria-pressed="${i===ink}"`)).join('')}</div>`:`<div class="tins one">${tin(ink,'data-do="inks" title="インク台"')}<span>インク台</span></div>`;
 links.push(`<button class="lnk" data-do="series">${ser(b)?'シリーズ：'+esc(ser(b)):'シリーズ名を入れる'}</button>`);
 if(mode==='page')links.pop();
 const n=Math.max(12,Math.ceil((days.length+1)/4)*4);
 show(top('読書カード','<button class="ed" data-do="edit">編集</button>')+`<div class="bk"><div>${cov(b)}</div><div class="x"><h2>${esc(b.t)}</h2>${esc(b.a)}<br>${esc(b.p)} ${shop(b)}<div id="pr">${prog(b)}</div>${b.total?`<div class="track"><div id="tk" style="width:${pct(b)}%"></div></div>`:''}</div></div><div class="st" id="st">${Array.from({length:n},(_,i)=>`<div>${days[i]?`<button class="sb" data-st="${days[i]}">${hanko(days[i],b.done===days[i],inkOf(b,days[i],i))}</button>`:''}</div>`).join('')}</div>${links.length?`<div class="foot">${links.join('')}</div>`:''}${foot}`,true);
 const s=$('st'),i=lateK?days.indexOf(lateK):has?days.length-1:days.length;if(lateK||has||fresh==='wait')s.scrollTop=Math.max(0,Math.floor(i/4)*76-Math.max(0,s.clientHeight-76));
 if(fresh==='wait'&&mode!=='total')wait(b,s,i);
}
// 振動：iPhone は switch 付きのチェックを本物の指で切り替えると震える。透明の label を重ね、離した後もしばらく残して click を受ける
// ハンコの道具：指を置くと沈み、離すと日付が残る。長く押すほど濃い
function wait(b,s,i){
 const cell=s.children[i],h=document.createElement('div'),[,m,d]=today().split('-');h.id='han';
 h.innerHTML=`<svg class="shade" viewBox="0 0 104 150"><ellipse cx="52" cy="122" rx="38" ry="15" fill="#33210f"/></svg><svg class="tool" viewBox="0 0 104 150"><defs><linearGradient id="wd"><stop stop-color="#e0a467"/><stop offset=".35" stop-color="#c98546"/><stop offset="1" stop-color="#7f4722"/></linearGradient></defs>
<path d="M18 112v8c0 20 68 20 68 0v-8z" fill="${INK[ink][1]}"/><path d="M16 84v28c0 20 72 20 72 0V84z" fill="url(#wd)"/><ellipse cx="52" cy="84" rx="36" ry="13" fill="#e6b27a"/>
<path d="M41 84c0-20-13-30-13-49a24 24 0 0 1 48 0c0 19-13 29-13 49 0 5-22 5-22 0z" fill="url(#wd)"/><path d="M36 34c0-8 4-13 9-15" stroke="#ffe3bd" stroke-width="4" stroke-linecap="round" fill="none"/>
<text x="52" y="116" text-anchor="middle" font-size="16" font-weight="700" fill="#fff3dd" font-family="Zen Maru Gothic,sans-serif">${+m}.${+d}</text></svg><label><input type="checkbox" switch id="tick" aria-label="ハンコを押す"></label>`;
 const place=()=>{const c=$('card').getBoundingClientRect(),q=cell.getBoundingClientRect();h.style.left=q.left-c.left+q.width/2-52+'px';h.style.top=q.top-c.top+q.height/2-122+'px'};
 $('card').append(h);place();s.addEventListener('scroll',place);
 let t0=0,used=false;
 const down=()=>{if(!used){t0=performance.now();h.classList.add('dn')}};
 const up=()=>{if(used||!t0)return;used=true;const held=performance.now()-t0;setTimeout(()=>{
  if(!h.isConnected||cur!==b)return;const q={c:ink,r:Math.round(Math.random()*26-13),s:Math.random()*9999|0,o:Math.min(1,.7+held/1600)};(b.ink??={})[today()]=q;fresh=true;b.days.push(today());b.was=b.s;b.prev=b.page;b.s='read';front=b;draw();
  cell.innerHTML=hanko(today(),false,q);s.classList.add('hit');h.classList.replace('dn','up');setTimeout(()=>{h.remove();if(cur===b&&s.isConnected){mode='page';buf='';before=b.page;drawCard()}},480)},Math.max(0,130-held))};
 h.addEventListener('pointerdown',down);h.addEventListener('pointerup',up);
 for(const v of['pointercancel','pointerleave'])h.addEventListener(v,()=>{if(!used){t0=0;h.classList.remove('dn')}});
 h.addEventListener('contextmenu',e=>e.preventDefault());h.addEventListener('click',e=>{if(!e.detail){down();up()}});
}
const full=b=>b.total>0&&b.page===b.total;
const open=b=>{lateK='';inkOpen=false;const on=b.days.includes(today());cur=b;buf='';before=b.page;mode=on&&b.s==='read'?'page':'';fresh=on?!!b.was:(b.s==='read'||b.s==='unread')&&'wait';drawCard()};
function type(n){
 buf=n==='x'?buf.slice(0,-1):(buf+n).replace(/^0+/,'').slice(0,4);const b=cur;
 if(mode==='total')b.total=+buf||0;else b.page=buf?+buf:before;
 $('num').textContent=buf;$('pr').textContent=prog(b);if($('tk'))$('tk').style.width=pct(b)+'%';$('fin')?.classList.toggle('on',full(b));if($('tot')&&b.total)$('tot').hidden=b.page<=b.total;save();
}

// ---------- 本を追加 ----------
const blank=()=>({isbn:'',t:'',k:'',a:'',ak:'',p:'',total:0,img:'',s:'unread',d:'',note:''});
const seg=(at,v,L)=>`<div class="seg" style="grid-template-columns:repeat(${L.length},1fr)">${L.map(([k,l])=>`<button data-${at}="${k}" aria-pressed="${v===k}">${l}</button>`).join('')}</div>`;
const pick=(id,l)=>`<label class="pick">${l}<input type="file" accept="image/*" id="${id}"></label>`;
function drawForm(){const f=form;show(top('本を追加')+`<div class="scr"><button class="scan" data-do="scan"><svg viewBox="0 0 130 44"><g fill="#fff">${[0,5,9,16,20,27,33,36,44,49,56,60,67,73,77,85,90,97,102,109,113,120,126].map((x,i)=>`<path d="M${x} 0h${i%3+1.5}v44h-${i%3+1.5}z"/>`).join('')}</g><path d="M0 22h130" stroke="#ff5b4f" stroke-width="3"/></svg>バーコードを読む</button>
${f.note?`<p class="note">${esc(f.note)}</p>`:''}<div class="cvr"><div>${cov(f)}</div><div>${pick('fpic',f.data?'表紙を撮り直す':'表紙を撮る')}${shop(f)}</div></div>
<label>タイトル<input id="ft" value="${esc(f.t)}"></label><label>題名の読み（並び順に使う）<input id="fk" value="${esc(f.k)}"></label><label>著者<input id="fa" value="${esc(f.a)}"></label><div class="two"><label>出版社<input id="fp" value="${esc(f.p)}"></label><label>全ページ数<input id="fn" inputmode="numeric" value="${f.total||''}"></label></div>
${seg('fs',f.s,ST)}${f.s==='done'?`<label>読み終えた日（分からなければ空でOK）<input id="fd" type="date" max="${today()}" value="${esc(f.d)}"></label>`:''}<p id="fe" role="status"></p><button class="big" data-do="add">棚に入れる</button></div>`)}
const num=i=>+String($(i)?.value||'').normalize('NFKC').replace(/\D/g,'')||0;
const keep=()=>{if(!form||!$('ft'))return;const a=$('fa').value.trim();if(a!==form.a)form.ak='';Object.assign(form,{t:$('ft').value.trim(),a,k:$('fk').value.trim(),p:$('fp').value.trim(),total:num('fn')});if($('fd'))form.d=$('fd').value};
const stampOf=()=>({c:ink,r:Math.random()*24-12|0,s:Math.random()*9999|0,o:.9});
async function addBook(f){
 const d=f.s==='done'&&f.d&&f.d<=today()?f.d:'',b={id:newId(),isbn:f.isbn,t:f.t,k:f.k,a:f.a,ak:f.ak,p:f.p,img:f.img,s:f.s,days:d?[d]:[],ink:d?{[d]:stampOf()}:{},page:f.s==='done'?f.total||0:0,total:f.total||0,done:f.s==='done'?d:null};
 if(f.data){b.ph=newId();await put([['photos',b.ph,f.data]]);photos.set(b.ph,f.data)}
 books.push(b);if(b.s==='read')front=b;return b;
}
// ---------- バーコードを読む ----------
let zx,cam=null,scanMode='one',scanTo='unread',scanLog=[],seen=new Map(),busy=false;
const loadZx=()=>zx||=new Promise((ok,ng)=>{const s=document.createElement('script');s.src='lib/zxing-reader.js';s.onload=()=>{ZXingWASM.prepareZXingModule({overrides:{locateFile:(p,d)=>p.endsWith('.wasm')?new URL('lib/'+p,location.href).href:d+p}});ok(ZXingWASM)};s.onerror=()=>{zx=null;ng(Error('zxing'))};document.head.append(s)});
const isIsbn=x=>/^97[89]\d{10}$/.test(x);
const codes=async D=>(await(await loadZx()).readBarcodes(D,{formats:['EAN13'],tryHarder:true,maxNumberOfSymbols:4})).map(x=>x.text);
function stopCam(){if(cam){cam.on=false;cam.stream?.getTracks().forEach(t=>t.stop());cam=null}}
function drawScan(){
 const many=scanMode==='many';
 show(top('バーコードを読む')+`<div class="scr"><div class="cam" id="cam"><video id="vid" playsinline muted autoplay></video><span></span></div><p id="sm" role="status">カメラを準備しています…</p>
 ${seg('sm',scanMode,[['one','1冊ずつ'],['many','続けて読む']])}${many?`<p>読んだ本を、次の棚にどんどん入れます。</p>${seg('sto',scanTo,ST)}<div id="slog">${logHtml()}</div>`:''}
 <div class="foot">${pick('spic','写真から読む')}<button class="lnk" data-do="hand">${many?'おわる':'手で入れる'}</button></div></div>`);startCam();
}
const logHtml=()=>scanLog.length?`<p><strong>${scanLog.filter(x=>x.ok).length}冊</strong>入れました</p>`+scanLog.slice(-4).reverse().map(x=>`<p class="lg">${esc(x.m)}</p>`).join(''):'';
const say=m=>{if($('sm'))$('sm').textContent=m};
async function startCam(){
 stopCam();const me=cam={on:true};
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error('nocam');
  const st=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'environment',width:{ideal:1280},height:{ideal:720}}});
  if(!me.on){st.getTracks().forEach(t=>t.stop());return}me.stream=st;const v=$('vid');v.srcObject=st;await v.play().catch(()=>{});await loadZx();if(!me.on)return;
  say('裏表紙の、上の段のバーコード（978…）を写してください。');const c=document.createElement('canvas'),x=c.getContext('2d',{willReadFrequently:true});
  while(me.on){
   if(v.videoWidth&&!busy){const W=v.videoWidth,H=v.videoHeight,k=Math.min(1,1280/Math.max(W,H));c.width=W*k|0;c.height=H*k|0;x.drawImage(v,0,0,c.width,c.height);
    const L=await codes(x.getImageData(0,0,c.width,c.height));if(!me.on)return;const n=L.find(isIsbn);
    if(n)await found(n);else if(L.some(y=>y.startsWith('19')))say('それは下の段です。上の段（978…）を写してください。')}
   await new Promise(ok=>setTimeout(ok,120));
  }
 }catch(e){if(!me.on)return;console.warn(e);stopCam();$('cam')?.classList.add('off');
  say(e.name==='NotAllowedError'?'カメラを使う許可がありません。「写真から読む」を使ってください。':e.message==='zxing'?'読み取りの部品を読み込めませんでした。電波のよい所で開き直してください。':'カメラを使えませんでした。「写真から読む」を使ってください。')}
}
async function found(n){
 if(scanMode==='many'){if(Date.now()-(seen.get(n)||0)<6000){seen.set(n,Date.now());return}seen.set(n,Date.now())}
 busy=true;try{
  const own=books.find(b=>b.isbn===n);
  if(scanMode==='one'){stopCam();if(own)return drawDup(dup=own,n);say('本の情報を調べています…');const s=form?.s||'unread',d=await lookup(n);if($('ov').hidden||!$('sm'))return;form={...blank(),...d,s};dup=d.t&&same(d.t,d.a);dup?drawDup(dup,n):drawForm();return}
  let m,ok=false;
  if(own){if(own.s==='want'&&scanTo!=='want'){move(own,scanTo);m=`「${own.t}」を買いたい本から移しました`;ok=true}else m=`「${own.t}」はもう持っています`}
  else{say('調べています…');const d=await lookup(n);if(!d.t)m=`${n}：${d.note}`;else if(same(d.t,d.a))m=`「${d.t}」はもう持っています`;else{await addBook({...blank(),...d,s:scanTo});m=`「${d.t}」を入れました`;ok=true}}
  scanLog.push({m,ok});if($('slog'))$('slog').innerHTML=logHtml();say('次の本をかざしてください。');draw();
 }catch(e){console.warn(e);say('うまくいきませんでした。もう一度かざしてください。')}finally{busy=false}
}
const move=(b,s)=>{b.s=s;b.done=s==='done'?b.done||'':null;if(s==='read')front=b};
async function fromPhoto(file){
 stopCam();say('写真を読んでいます…');
 try{const im=await readImg(file),W=im.naturalWidth,H=im.naturalHeight;let low=false;
  for(const[max,q]of[[1600,1.4],[1100,1.8],[2300,1.4],[2300,1],[3200,1.6],[800,1.4]]){const k=Math.min(1,max/Math.max(W,H)),c=document.createElement('canvas');c.width=W*k|0;c.height=H*k|0;const x=c.getContext('2d');x.drawImage(im,0,0,c.width,c.height);
   const D=x.getImageData(0,0,c.width,c.height),p=D.data;for(let i=0;i<p.length;i+=4)p[i]=p[i+1]=p[i+2]=(p[i]*.3+p[i+1]*.59+p[i+2]*.11-128)*q+128;
   const L=await codes(D),n=L.find(isIsbn);if(n){seen.delete(n);await found(n);if(scanMode==='many')startCam();return}low||=L.length>0}
  say(low?'上の段のバーコード（978…）が写るように撮ってください。':'バーコードを読めませんでした。明るい所で、大きく写してください。');
 }catch(e){console.warn(e);say('この写真は読み込めませんでした。')}
}

// ---------- 控え（GitHub の非公開の場所） ----------
const b64=t=>{const b=new TextEncoder().encode(t);let o='';for(let i=0;i<b.length;i+=32768)o+=String.fromCharCode.apply(null,b.subarray(i,i+32768));return btoa(o)};
const unb64=t=>new TextDecoder().decode(Uint8Array.from(atob(t),c=>c.charCodeAt(0)));
const at=f=>(cfg.who==='test'?'test/':'')+f;
const api=(q,o={})=>fetch(`https://api.github.com/repos/${cfg.repo}${q}`,{cache:'no-store',signal:AbortSignal.timeout?.(30000),...o,headers:{Authorization:`Bearer ${cfg.token}`,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'}});
const why=q=>q.status===401?'控えの鍵が使えません。期限が切れたか、写し間違いかもしれません。':q.status===403||q.status===404?'控えの鍵の許可が足りないようです。':`控えに失敗しました（${q.status}）。あとでもう一度試します。`;
class Say extends Error{}
async function readGh(f){const q=await api(`/contents/${at(f)}?t=${Date.now()}`);if(q.status===404)return{sha:null,raw:''};if(!q.ok)throw new Say(why(q));let j=await q.json();const sha=j.sha;
 if(!j.content&&j.size){const z=await api(`/git/blobs/${sha}`);if(!z.ok)throw new Say(why(z));j=await z.json()}return{sha,raw:(j.content||'').replace(/\n/g,'')}}
const writeGh=(f,content,message,sha)=>api(`/contents/${at(f)}`,{method:'PUT',body:JSON.stringify({message,content,...(sha?{sha}:{})})});
const packBk=()=>JSON.stringify({version:1,books:[...books].sort((a,b)=>a.id<b.id?-1:1),del},null,1);
const whole=b=>({k:'',a:'',ak:'',p:'',isbn:'',img:'',page:0,total:0,done:null,u:0,...b,t:String(b.t||''),days:b.days||[],ink:b.ink||{}});
// 控えと合わせる。同じ本は新しいほうを残す。片方が空でも、もう片方は消えない。変わったら true
function merge(o){
 let ch=false;for(const[k,v]of Object.entries(o.del||{}))if(!(del[k]>=v)){del[k]=v;ch=true}
 const my=new Map(books.map(b=>[b.id,b]));
 for(const x of(o.books||[]).map(whole)){const b=my.get(x.id);if(!b){books.push(x);ch=true}else if(x.u>(b.u||0)){for(const k in b)delete b[k];Object.assign(b,x);ch=true}}
 const n=books.length;books=books.filter(b=>!(del[b.id]>=(b.u||0)));if(n!==books.length)ch=true;
 snap.clear();for(const b of books)snap.set(b.id,bj(b));return ch;
}
const photoIds=()=>new Set(books.map(b=>b.ph).filter(Boolean));
const keepBk=()=>{const v=JSON.parse(JSON.stringify(state())),m={...bk,up:{...bk.up}};last=JSON.stringify(state());queue=queue.then(()=>put([['kv','state',v],['kv','bk',m]])).then(()=>{$('warn').hidden=true},e=>{last='';$('warn').hidden=false;throw e});const q=queue;queue=queue.catch(()=>{});return q};
let syncing=false,again=false,hold=false,bkErr='',timer;
const later=(ms=4000)=>{clearTimeout(timer);timer=setTimeout(sync,ms)};
const left=()=>bk.rev!==bk.done||[...photoIds()].some(x=>!bk.up[x]);
async function sync(){
 clearTimeout(timer);if(!ready)return false;if(!cfg.token||!navigator.onLine){status();return false}if(syncing){again=true;return false}
 syncing=true;hold=false;bkErr='';status();let ok=false;
 try{
  for(const id of photoIds())if(!bk.up[id]){const v=await get('photos',id);if(!v)continue;const q=await writeGh(`photos/${id}.jpg`,v.split(',')[1],'表紙の写真の控え');if(!q.ok&&q.status!==422)throw new Say(why(q));bk.up[id]=1;await keepBk()}
  for(let i=0;;i++){
   const q=await readGh('books.json');
   if(q.raw&&q.sha!==bk.sha){let o;try{o=JSON.parse(unb64(q.raw));if(!Array.isArray(o.books))throw 0}catch{throw new Say('控えの中身を読めませんでした。上書きせずに止めています。')}
    if(cur||form||cam){hold=true;break} // 本を開いている間は、中身を入れ替えない
    if(merge(o))draw();bk.rev++}
   const rev=bk.rev;if(q.sha&&q.sha===bk.sha&&bk.done===rev){ok=true;break}
   const t=packBk();if(q.raw&&unb64(q.raw).trim()===t){bk.sha=q.sha;bk.done=rev;ok=true;break}
   const w=await writeGh('books.json',b64(t+'\n'),'読書記録の控え',q.sha);if((w.status===409||w.status===422)&&i<2)continue;if(!w.ok)throw new Say(why(w));
   bk.sha=(await w.json()).content?.sha||null;bk.done=rev;ok=true;break;
  }
  if(ok){let got=false;for(const id of photoIds())if(!await get('photos',id)){const q=await readGh(`photos/${id}.jpg`);if(!q.raw)continue;await put([['photos',id,'data:image/jpeg;base64,'+q.raw]]);bk.up[id]=1;got=true}
   bk.at=Date.now();await keepBk();if(got&&$('ov').hidden)draw()}
 }catch(e){console.warn(e);bkErr=e instanceof Say?e.message:'ネットにつながりませんでした。あとでもう一度試します。'}
 syncing=false;status();if(again){again=false;later()}else if(bkErr)later(60000);return ok;
}
const bkText=()=>{const d=new Date(bk.at);return bkErr||(!cfg.token?'まだ控えていません。記録は、このスマホの中だけにあります。':bk.at?`最後に控えたのは、${d.getMonth()+1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2,'0')} です。`:'まだ控えていません。')};
function status(){
 const t=!cfg.token?'控えなし':syncing?'控え中…':bkErr?'控えできません':left()?'控え待ち':'控えOK';$('bk').textContent=t;$('bk').classList.toggle('bad',!cfg.token||!!bkErr);if($('bm')&&!syncing)$('bm').textContent=bkText();
}
// ハンコを取り消す（どの日でも）。from が 'day' ならカレンダーの日に、そうでなければカードに戻る
let rm=null;
function askRm(b,k,from){const[,m,d]=k.split('-');rm={b,k,from};cur=b;mode='';lateK='';
 show(top('ハンコを取り消す')+`<div class="scr"><div class="rm"><span>${cov(b)}</span>${hanko(k,b.done===k,b.ink[k]||inkOf(b,k,0))}</div><p>「${esc(b.t)}」の、${+m}月${+d}日のハンコを取り消しますか？ページ数はそのまま残ります。${b.done===k?'読み終えた日も変わります。':''}</p><div class="two ask2"><button data-do="rmno">やめる</button><button class="del" data-do="rmok">取り消す</button></div></div>`)}
const rmBack=()=>{const{b,k,from}=rm;rm=null;if(from==='day'){cur=null;draw();drawDay(k)}else{draw();open(b)}};
function drawDay(k,all){const[,m,d]=k.split('-'),on=books.filter(b=>b.days.includes(k)),rd=books.filter(b=>b.s==='read'&&!b.days.includes(k)),etc=books.filter(b=>(b.s==='unread'||b.s==='done')&&!b.days.includes(k)).sort((x,y)=>(x.s==='done')-(y.s==='done')||byT(x,y)),off=all||!rd.length&&!on.length?[...rd,...etc]:rd,more=off===rd&&etc.length;
 show(top(`${+m}月${+d}日`)+`<div class="scr">${on.map(b=>`<div class="dr"><button class="li" data-open="${books.indexOf(b)}"><span>${cov(b)}</span><span>${esc(b.t)}<small>${b.done===k?'この日に読了':'読んだ'}</small></span></button><button class="lnk" data-rm="${books.indexOf(b)}" data-k="${k}">取り消す</button></div>`).join('')||'<p>この日の記録はありません。</p>'}${off.map(b=>`<button class="li" data-late="${books.indexOf(b)}" data-k="${k}"><span style="opacity:.45">${cov(b)}</span><span>${esc(b.t)}<small>${b.s==='read'?'':ST.find(x=>x[0]===b.s)[1]+'の棚　'}この日に読んだら、押して足す</small></span></button>`).join('')}${more?`<button class="lnk" data-more="${k}">ほかの本から選ぶ</button>`:''}</div>`)}
const same=(t,a)=>books.find(b=>nm(b.t)===nm(t)&&(!a||!b.a||nm(lead(b))===nm(a.split('、')[0])));
function drawDup(b,n=''){const w=b.s==='want';if(n&&!form)form={...blank(),isbn:n};show(top(w?'買いたい本に入っています':'もう持っています')+`<div class="scr"><button class="li" data-open="${books.indexOf(b)}"><span>${cov(b)}</span><span>${esc(b.t)}<small>${esc(b.a)}　${ST.find(x=>x[0]===b.s)[1]}の棚</small></span></button>${w?`<button class="big" data-do="got">買った（未読の棚へ）</button>`:`<button class="big" data-do="close">わかった</button>`}<button class="lnk" data-do="force">それでも追加する</button></div>`)}
let dup=null;
const DO={close,
 edit(){const b=cur;show(top('編集')+`<div class="scr"><div class="cvr"><div>${cov(b)}</div><div>${pick('epic','表紙を撮る')}${b.ph?'<button class="lnk" data-do="unpic">撮った表紙をやめる</button>':''}${shop(b)}</div></div>
 <label>タイトル<input id="et" value="${esc(b.t)}"></label><label>題名の読み（並び順に使う）<input id="ek" value="${esc(b.k)}"></label><div class="two"><label>著者<input id="ea" value="${esc(b.a)}"></label><label>著者の読み<input id="eak" value="${esc(b.ak)}"></label></div><div class="two"><label>出版社<input id="ep" value="${esc(b.p)}"></label><label>全ページ数<input id="en" inputmode="numeric" value="${b.total||''}"></label></div>
 ${b.s==='read'||b.s==='unread'&&b.page?`<label>いまのページ（ハンコを押さずに直せます）<input id="eg" inputmode="numeric" value="${b.page||''}"></label>`:''}${b.s==='done'?`<label>読み終えた日（分からなければ空でOK）<input id="ed" type="date" max="${today()}" value="${esc(b.done||'')}"></label>`:''}<p id="ee" role="status"></p><button class="big" data-do="save">保存する</button>
 ${b.isbn?'<button class="lnk" data-do="again2">表紙とページ数を、自動で取り直す</button>':''}<div class="foot" id="eq">${b.s==='read'?'<button class="lnk" data-do="shelve">いったん棚に戻す</button>':b.s==='done'?'<button class="lnk" data-do="unfin">「読んでる」に戻す</button>':'<span></span>'}<button class="lnk" data-do="ask">この本を消す</button></div></div>`)},
 save(){const b=cur,t=$('et').value.trim();if(!t){$('ee').textContent='タイトルを入れてください。';$('et').focus();return}
  Object.assign(b,{t,k:$('ek').value.trim(),a:$('ea').value.trim(),ak:$('eak').value.trim(),p:$('ep').value.trim(),total:num('en')});if($('eg'))b.page=num('eg');
  if($('ed')){const d=$('ed').value<=today()?$('ed').value:'';if(d!==(b.done||'')){if(d&&!b.days.includes(d)){b.days.push(d);b.ink[d]=stampOf()}b.done=d}}draw();open(b)},
 unpic(){const b=cur,id=b.ph;delete b.ph;photos.delete(id);put([['photos',id,undefined]]).catch(()=>{});draw();DO.edit()},
 async again2(){const b=cur;$('ee').textContent='調べています…';if(!cfg.gkey){$('ee').textContent='先に、右上の「≡」で Google の鍵を入れてください。';return}
  try{const g=await google(b.isbn);if(cur!==b||!$('ee'))return;if(!g||!(g.img||g.total)){$('ee').textContent='この本の表紙とページ数は見つかりませんでした。';return}if(g.img)b.img=g.img;if(g.total&&!b.total)b.total=g.total;draw();DO.edit();$('ee').textContent='取り直しました。'}catch{if($('ee'))$('ee').textContent='取れませんでした。電波のよい所で試してください。'}},
 unfin(){const b=cur;b.s='read';b.done=null;b.page=b.pf??0;delete b.pf;front=b;tab='read';close()}, shelve(){cur.s='unread';delete cur.was;tab='unread';close()},
 ask(){const n=cur.days.length;$('eq').outerHTML=`<div id="eq" class="ask"><p>「${esc(cur.t)}」を消しますか？${n?`押したハンコ${n}個も消えて、`:''}元には戻せません。</p><div class="two"><button data-do="edit">やめる</button><button class="del" data-do="del">消す</button></div></div>`;$('eq').scrollIntoView({block:'end'})},
 del(){const id=cur.ph;books.splice(books.indexOf(cur),1);if(id){photos.delete(id);put([['photos',id,undefined]]).catch(()=>{})}close()},
 again(){cur.s='read';front=cur;draw();open(cur)},
 got(){dup.s='unread';tab='unread';view='S';find=false;close()},async force(){form||=blank();form.force=true;if(form.isbn&&!form.t){const f=form;f.s='unread';Object.assign(f,await lookup(f.isbn));if(form!==f)return}drawForm()},series(){const b=cur,o=[...new Set(books.filter(x=>x!==b&&lead(x)===lead(b)).map(ser).filter(Boolean))];
 show(top('シリーズ名')+`<label>${esc(b.t)}<input id="sr" value="${esc(ser(b))}"></label>${o.length?`<p>同じ作者のシリーズ</p><div style="display:flex;flex-wrap:wrap;gap:8px">${o.map(k=>`<button class="chip" data-sr="${esc(k)}">${esc(k)}</button>`).join('')}</div>`:''}<button class="big" data-do="srok">決める</button>`)},
 srok(){cur.sr=$('sr').value.trim();const b=cur;draw();open(b)},inks(){inkOpen=true;drawCard()},gal(){const y=new Date().getFullYear();show(top('12か月のハンコ')+`<div class="scr"><div class="gal">${MON.map(([n],i)=>`<div>${hanko(y+'-'+(i+1)+'-'+(3+i*2),false,{r:[-7,4,-3,6][i%4],s:i*31+5,o:.92})}${i+1}月<br>${n}</div>`).join('')}</div></div>`)},scan(){keep();form||=blank();scanLog=[];seen.clear();busy=false;drawScan()},hand(){if(scanMode==='many'&&$('cam')){if(scanLog.some(x=>x.ok)){tab=scanTo;view='S'}close()}else{form||=blank();drawForm()}},
 async add(){keep();const f=form;if(!f.t){$('fe').textContent='タイトルを入れてください。';$('ft').focus();return}dup=!f.force&&same(f.t,f.a);if(dup)return drawDup(dup);if(f.sent)return;f.sent=true;
  try{await addBook(f);tab=f.s;view='S';find=false;close()}catch(e){console.warn(e);f.sent=false;$('fe').textContent='保存できませんでした。スマホの空き容量を見てください。'}},
 buy(){cur.s='unread';tab='unread';open(cur);draw()},
 undo(){const b=cur,k=lateK,d=k||today();b.days=b.days.filter(x=>x!==d);b.page=b.prev??before;if(!b.days.length)b.s=b.was||b.s;delete b.was;delete b.ink?.[d];if(k){cur=null;mode='';lateK='';draw();drawDay(k)}else{open(b);draw()}},
 fin(){const b=cur;b.pf=b.page;b.s='done';b.done=[...b.days].sort().pop();if(b.page>b.total&&b.total)b.total=b.page;else if(b.total)b.page=b.total;delete b.was;mode='';tab='done';fresh=false;drawCard();draw()},
 total(){mode='total';buf='';drawCard()},rmno(){rmBack()},rmok(){const{b,k}=rm;b.days=b.days.filter(x=>x!==k);delete b.ink?.[k];if(b.done===k)b.done=[...b.days].sort().pop()||'';if(k===today()){delete b.was;delete b.prev}rmBack()},
 tdone(){if(lateK){mode='page';buf='';before=cur.page;drawCard()}else open(cur)},
 menu(){show(top('設定')+`<div class="scr"><h3>控え</h3><p id="bm" role="status">${esc(bkText())}</p>${cfg.token?`<button class="big" data-do="bnow">いま控える</button><p>置き場所：${cfg.who==='test'?'おためし':'本番'}　本 ${books.length}冊</p><button class="lnk" data-do="bdel">控えの鍵を消す</button>`:`<label>控えの鍵<input id="bt" type="password" autocomplete="off" spellcheck="false"></label><div>${seg('who',cfg.who,[['main','本番'],['test','おためし']])}</div><p class="note">ためしに使うスマホは「おためし」にします。本番の記録と混ざりません。</p><button class="big" data-do="bset">控えをつなぐ</button>`}
 <h3>表紙とページ数</h3><label>Google の鍵<input id="gk" type="password" autocomplete="off" spellcheck="false" value="${esc(cfg.gkey)}"></label><p id="gm" role="status">${cfg.gkey?'鍵は入っています。':'まだ入っていません。'}</p><button class="big" data-do="gsave">鍵を保存して確かめる</button>
 <h3>そのほか</h3><button class="lnk" data-do="gal">12か月のハンコを見る</button><p class="note">鍵は、このスマホの中だけに置きます。ホーム画面のアイコンを消すと、スマホの中の記録も消えます。控えがあれば、鍵を入れ直すと戻ります。</p></div>`)},
 async bnow(){$('bm').textContent='控えています…';const ok=await sync();if($('bm')){$('bm').textContent=ok?'控えました。'+bkText():navigator.onLine?bkText():'ネットにつながっていません。'}},
 async bset(){const k=$('bt').value.trim(),m=t=>{if($('bm'))$('bm').textContent=t};if(!k)return m('鍵を入れてください。');if(syncing)return;const old=cfg.token;cfg.token=k;m('つないでいます…');
  try{const q=await api('');if(!q.ok)throw new Say(why(q));const o=await q.json();if(!o.private)throw new Say('控えの置き場所が公開になっています。非公開にしてから、つないでください。')}catch(e){cfg.token=old;return m(e instanceof Say?e.message:'ネットにつながりませんでした。')}
  bk={rev:bk.rev+1,done:0,sha:null,up:{},at:0};await put([['kv','cfg',{...cfg}],['kv','bk',{...bk}]]).catch(()=>{});const ok=await sync();if(ok&&$('bm')){DO.menu();$('bm').textContent=`つながりました。本 ${books.length}冊を控えています。`}},
 async bdel(){if(syncing)return;cfg.token='';bkErr='';await put([['kv','cfg',{...cfg}]]).catch(()=>{});status();DO.menu()},
 async gsave(){const k=$('gk').value.trim(),m=t=>{if($('gm'))$('gm').textContent=t};cfg.gkey=k;try{await put([['kv','cfg',{...cfg}]])}catch{return m('保存できませんでした。')}if(!k)return m('鍵を消しました。');m('確かめています…');
  try{const g=await google('9784167911300',k);m(g?.img?'使えます。表紙とページ数を自動で入れます。':'つながりましたが、表紙が見つかりませんでした。')}catch(e){m(e.code===400||e.code===403?'この鍵では使えませんでした。写し間違いがないか見てください。':e.code===429?'今日は使える回数を超えました。明日また使えます。':'確かめられませんでした。電波のよい所で試してください。')}}};
document.addEventListener('click',e=>{
 if(e.target===$('ov'))return close();
 const t=e.target.closest('button');if(!t)return;const d=t.dataset;
 if(d.do)DO[d.do]();else if(d.n)type(d.n);else if(d.open)open(books[d.open]);else if(d.front){front=books[d.front];draw()}
 else if(d.tab){tab=d.tab;draw()}else if(d.day)drawDay(d.day);else if(d.late){const b=books[d.late];b.days.push(d.k);(b.ink??={})[d.k]=stampOf();if(b.s==='done'){if(b.done&&d.k>b.done)b.done=d.k;draw();return drawDay(d.k)}b.was=b.s;b.prev=b.page;b.s='read';front=b;cur=b;lateK=d.k;mode='page';buf='';before=b.page;fresh=true;draw();drawCard()}
 else if(d.ink){ink=+d.ink;inkOpen=false;drawCard()}
 else if(d.sort){sort=d.sort;draw();$('shelf').scrollTop=0}else if(d.sr)$('sr').value=d.sr;
 else if(d.fs){keep();form.s=d.fs;const y=document.querySelector('.scr').scrollTop;drawForm();document.querySelector('.scr').scrollTop=y}
 else if(d.more)drawDay(d.more,true);else if(d.rm)askRm(books[d.rm],d.k,'day');else if(d.st)askRm(cur,d.st,'card');
 else if(d.who){cfg.who=d.who;for(const x of document.querySelectorAll('[data-who]'))x.setAttribute('aria-pressed',x===t)}
 else if(d.sm){scanMode=d.sm;drawScan()}else if(d.sto){scanTo=d.sto;for(const x of document.querySelectorAll('[data-sto]'))x.setAttribute('aria-pressed',x===t)}
 else if(t.id==='fopen'){find=true;fq=$('fq').value='';draw();$('fq').focus()}else if(t.id==='fx'){find=false;draw()}
 else if(t.id==='nS'){view='S';find=false;draw()}else if(t.id==='nC'){view='C';draw()}
 else if(t.id==='nA'){form=blank();drawForm()}
 else if(t.id==='prev'||t.id==='next'){mon.setMonth(mon.getMonth()+(t.id==='next'?1:-1));draw()}
 else if(t.id==='menu'||t.id==='bk')DO.menu();
});
$('fq').addEventListener('input',e=>{fq=e.target.value;draw();$('shelf').scrollTop=0});$('fq').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing)e.target.blur()});
document.addEventListener('change',async e=>{const i=e.target,f=i.files?.[0];if(!f)return;const id=i.id;i.value='';if(id==='spic')return fromPhoto(f);
 const say2=m=>{const p=$('fe')||$('ee');if(p)p.textContent=m};
 try{const d=shrink(await readImg(f));if(id==='fpic'){keep();form.data=d;drawForm()}else if(id==='epic'&&cur){const b=cur,old=b.ph,n=newId();await put([['photos',n,d],...(old?[['photos',old,undefined]]:[])]);photos.set(n,d);photos.delete(old);b.ph=n;draw();DO.edit()}}catch(x){console.warn(x);say2('この写真は読み込めませんでした。別の写真で試してください。')}});
document.addEventListener('visibilitychange',()=>{if(document.hidden){if(cam){stopCam();$('cam')?.classList.add('off');say('カメラを止めました。「バーコードを読む」をもう一度開いてください。')}}else if(ready){if($('ov').hidden)draw();sync()}});
addEventListener('online',()=>sync());addEventListener('offline',()=>status());
document.addEventListener('keydown',e=>{if($('ov').hidden||e.target.matches('input')&&e.key!=='Escape')return;if(e.key==='Escape')close();else if(mode&&/^\d$/.test(e.key))type(e.key);else if(mode&&e.key==='Backspace')type('x')});
(async()=>{
 try{const[s,c,m]=await Promise.all([get('kv','state'),get('kv','cfg'),get('kv','bk')]);if(c)cfg={...cfg,...c};if(m)bk={...bk,...m};
  if(s){books=(s.books||[]).map(whole);del=s.del||{};for(const b of books){if(b.u)snap.set(b.id,bj(b));if(b.s!=='done'&&!b.days.length&&b.total>0&&b.page===b.total){b.page=0;delete b.prev}}ink=INK[s.ink]?s.ink:0;sort=s.sort==='by'?'by':'kana';front=books.find(b=>b.id===s.front)||null;last=JSON.stringify(state())}
  if(books.length&&!books.some(b=>b.s==='unread'))tab=books.some(b=>b.s==='done')?'done':'want';ready=true;draw();status();sync();navigator.storage?.persist?.().catch(()=>{});
 }catch(e){console.warn(e);$('hero').innerHTML='<p class="none">記録を読み込めませんでした。アプリを閉じて、開き直してください。</p>'}
})();
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
}
