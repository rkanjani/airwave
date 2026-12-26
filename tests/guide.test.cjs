const test=require('node:test'),assert=require('node:assert/strict');
const G=require('../app/guide.js');
const M=60000,H=60*M,base=Date.UTC(2026,0,1,20);
const p=(from,to,title='P')=>({start:base+from*M,end:base+to*M,title,description:''});
const view=(from=0,span=120)=>({from:base+from*M,span:span*M,base});
const rel=r=>r&&r.at!==undefined?{from:(r.from-base)/M,at:(r.at-base)/M}:r;
test('pinned channels lead in pin order, the rest keep playlist order, and movies stay out',()=>{
  const items=['a','b','c','d'].map((id,i)=>({id,kind:'live',group:i<2?'News':'Sports'})).concat({id:'m',kind:'movie',group:'News'});
  const all=G.order(items,['d','m','b','gone'],'All');assert.deepEqual(all.rows.map(x=>x.id),['d','b','a','c']);assert.equal(all.pinned,2);
  const news=G.order(items,['d','b'],'News');assert.deepEqual(news.rows.map(x=>x.id),['b','a']);assert.equal(news.pinned,1);
});
test('a row is divided into touching cells with gaps filled and edges clipped',()=>{
  const out=G.cells([p(-30,20),p(20,60),p(90,200)],base,base+120*M);
  assert.deepEqual(out.map(c=>[(c.s-base)/M,(c.e-base)/M,!!c.p]),[[0,20,true],[20,60,true],[60,90,false],[90,120,true]]);
  assert.deepEqual(G.cells([],base,base+H).map(c=>[c.e-c.s,c.p]),[[H,null]]);
  const over=G.cells([p(0,60),p(30,90)],base,base+90*M);assert.deepEqual(over.map(c=>[(c.s-base)/M,(c.e-base)/M]),[[0,60],[60,90]]);
});
test('Right walks programmes, then slides the window; Left comes back and ends at the channel',()=>{
  const ps=[p(0,60),p(60,120),p(120,180),p(180,240)];
  assert.deepEqual(rel(G.step(ps,view(),base,1)),{from:0,at:60});
  assert.deepEqual(rel(G.step(ps,view(),base+60*M,1)),{from:90,at:120});
  assert.equal(G.step(ps,view(120),base+180*M,1),null);
  assert.deepEqual(rel(G.step(ps,view(90),base+90*M,-1)),{from:60,at:60});
  assert.equal(G.step(ps,view(),base,-1),'channel');
  assert.equal(G.step(undefined,view(),base,1),null);
  assert.equal(G.step(undefined,view(),base,-1),'channel');
  assert.deepEqual(rel(G.step(undefined,view(60),base+60*M,-1)),{from:30,at:30});
});
test('a programme longer than the window still leads to the next one and back to now',()=>{
  const ps=[p(-60,300,'Long'),p(300,330)];const next=G.step(ps,view(),base,1);
  assert.deepEqual(rel(next),{from:270,at:300});
  let v={...view(),from:next.from},at=next.at,moves=0,r;
  while((r=G.step(ps,v,at,-1))!=='channel'){assert.ok(r.from<v.from||r.at<at);v={...v,from:r.from};at=r.at;assert.ok(++moves<5);}
  assert.equal(v.from,base);
});
test('schedule links are derived only from provider-style live links',()=>{
  assert.equal(G.scheduleUrl('http://tv.example:80/live/u/p/42.ts'),'http://tv.example:80/player_api.php?username=u&password=p&action=get_short_epg&stream_id=42&limit=16');
  assert.ok(G.scheduleUrl('https://tv.example/u/p/42').includes('stream_id=42'));
  for(const url of ['https://tv.example/news/index.m3u8','/api/media/abc.m3u8','airwave-native://42',''])assert.equal(G.scheduleUrl(url),'');
});
test('schedules decode base64 titles, keep plain ones and drop malformed entries',()=>{
  const b=s=>Buffer.from(s).toString('base64');
  const out=G.parseSchedule({epg_listings:[{title:b('Später'),description:b('Two'),start_timestamp:'200',stop_timestamp:'300'},{title:'News at 9!',start_timestamp:'100',stop_timestamp:'200'},{title:b('x'),start_timestamp:'9',stop_timestamp:'3'},null]});
  assert.deepEqual(out.map(x=>[x.title,x.start]),[['News at 9!',100000],['Später',200000]]);assert.deepEqual(G.parseSchedule({user_info:{}}),[]);
});
const flush=()=>new Promise(r=>setImmediate(r));
test('schedules load a few at a time for the latest view, once, and hold while paused',async()=>{
  const calls=[],release=[],got=[];let t=0;const s=new G.Schedules({width:2,now:()=>t,done:(x,f)=>got.push(x.id),load:x=>x.none?null:new Promise(r=>{calls.push(x.id);release.push(()=>r([{start:0,end:10*H}]));})});
  const item=id=>({id});s.want(['a','b','c'].map(item));assert.deepEqual(calls,['a','b']);assert.ok(s.pending('c'));
  s.want(['b','d'].map(item));release[0]();await flush();assert.deepEqual(calls,['a','b','d'],'c scrolled away');
  s.pause(true);s.want([item('e')]);release[1]();await flush();assert.equal(calls.length,3);s.pause(false);assert.deepEqual(calls,['a','b','d','e']);
  release[2]();release[3]();await flush();s.want([item('a'),{id:'n',none:true}]);assert.equal(calls.length,4);assert.equal(s.pending('n'),false);
  t=9*H;s.want([item('a')]);assert.equal(calls.length,5);assert.deepEqual(got.sort(),['a','b','d','e']);
});
test('the channel being watched gets its schedule even while others wait',()=>{const calls=[];const s=new G.Schedules({done(){},load:x=>{calls.push(x.id);return new Promise(()=>{});}});s.pause(true);s.want([{id:'a'}]);assert.deepEqual(calls,[]);s.want([{id:'b'}],true);assert.deepEqual(calls,['b']);});
test('repeated failures stop asking for five minutes, and a reset drops late answers',async()=>{
  let t=0,calls=0;const got=[];const s=new G.Schedules({width:1,now:()=>t,done:(x,f)=>got.push(f),load:()=>{calls++;return Promise.reject(new Error('offline'));}});
  const many=[...Array(9)].map((_,i)=>({id:'x'+i}));s.want(many);for(let i=0;i<12;i++)await flush();assert.equal(calls,4);assert.deepEqual(got,[null,null,null,null]);
  s.want(many);assert.equal(calls,4);t=6*M;s.want(many);assert.equal(calls,5);s.reset();await flush();assert.equal(got.length,4);
});
