const test=require('node:test'),assert=require('node:assert/strict'),V=require('../app/series.js'),C=require('../app/core.js');
const {makeLibrary}=require('../server/library.cjs'),{makeShows}=require('../server/shows.cjs');
const account={host:'http://provider.example:8080',user:'user',pass:'private-pass'};
const row=(id,name,extra)=>({series_id:id,name,cover:'https://img.example/'+id+'.jpg',category_id:'1',releaseDate:'2020-01-02',tmdb:'',...extra});
const filler=['NF','EN','FR','4K-NF'].flatMap((code,c)=>[1,2,3,4,5].map(n=>row(900+c*10+n,code+' - Filler '+code+n)));
const info={info:{plot:'A quiet town.',genre:'Drama'},episodes:{2:[{id:'21',episode_num:1,title:'NF - Harbor (2020) (US) - S02E01 - Return',container_extension:'mkv',season:2,info:{duration_secs:2700,movie_image:'https://img.example/21.jpg'}}],1:[{id:'12',episode_num:2,title:'NF - Harbor (2020) (US) - S01E02',container_extension:'mkv',season:1,info:[]},{id:'11',episode_num:1,title:'Pilot',container_extension:'mp4',season:1}]}};
test('accounts come from the links once each, movies first, and never from opaque links',()=>{
  const items=[{kind:'live',url:'http://tv.example/live/a/b/1.ts?x=1'},{kind:'movie',url:'http://provider.example:8080/movie/user/private-pass/7.mkv'},{kind:'live',url:'http://provider.example:8080/live/user/private-pass/8.ts'},{kind:'movie',url:'https://films.example/one.mp4'}];
  assert.deepEqual(V.accounts(items).map(a=>a.host),['http://provider.example:8080','http://tv.example']);
  assert.deepEqual(V.accounts([{kind:'movie',url:'/api/media/abc.bin'},{kind:'movie',url:'airwave-native://x'}]),[]);
});
test('copies of a show become one, with the viewer’s language first and every group kept',()=>{
  const list=V.parseShows([...filler,row(1,'FR - Le Port (2020) (US)',{tmdb:'77',category_id:'2'}),row(2,'NF - Harbor (2020) (US)',{tmdb:'77'}),row(3,'4K-NF - Harbor (2020)',{tmdb:77,category_id:'3'}),row(4,'FBI - Origins'),row(4,'Repeat')],[{category_id:'1',category_name:'Netflix'},{category_id:'2',category_name:'French'},{category_id:'3',category_name:'4K'}],account);
  const shows=V.merge(list.concat(list),'en-US'),harbor=shows.find(s=>s.id==='show-t77');
  assert.equal(harbor.clean,'Harbor');assert.equal(harbor.year,'2020');assert.deepEqual(harbor.versions.map(v=>v.series),['2','3','1']);
  assert.equal(V.merge(list,'fr')[20].clean,'Le Port');
  assert.ok(shows.some(s=>s.clean==='FBI - Origins'),'a prefix used once is part of the title');
  assert.ok(V.inGroup(shows,'French').includes(harbor)&&V.inGroup(shows,'4K').includes(harbor));
  assert.deepEqual(C.sortMovies(shows,'az').slice(0,2).map(s=>s.clean),['FBI - Origins','Filler 4K-NF1']);
});
test('the fullest version in the viewer’s language opens first',()=>{
  const v=[{},{},{foreign:true}],has=n=>({episodes:Array(n).fill({})});
  assert.equal(V.fullest(v,[has(5),has(9),has(20)]),1);assert.equal(V.fullest(v,[null,has(0),has(20)]),2);assert.equal(V.fullest(v,[null,null,null]),0);
  assert.equal(V.merge(V.parseShows([row(1,'4K-NF - Rare')],[],account),'en')[0].clean,'Rare');
});
test('episodes are read by season, in order, with their own titles',()=>{
  const show={id:'show-t77',name:'NF - Harbor',clean:'Harbor',group:'Netflix'},found=V.describe(V.parseEpisodes(info,account),show);
  assert.equal(found.plot,'A quiet town.');assert.deepEqual(found.episodes.map(e=>[e.season,e.number,e.episodeTitle]),[[1,1,'Pilot'],[1,2,''],[2,1,'Return']]);
  assert.equal(found.episodes[2].url,'http://provider.example:8080/series/user/private-pass/21.mkv');assert.equal(found.episodes[2].showName,'Harbor');
  assert.deepEqual(V.seasons(found.episodes),[1,2]);assert.deepEqual(V.parseEpisodes({episodes:[]},account).episodes,[]);
});
test('playlist episodes group into shows; films and channels do not',()=>{
  const items=[{id:'a',kind:'movie',name:'Harbor S01E02 Tides',group:'Series'},{id:'b',kind:'movie',name:'Harbor S01 E01',group:'Series'},{id:'c',kind:'movie',name:'Apollo 13',group:'Films'},{id:'d',kind:'live',name:'Harbor S01E03',group:'24/7'}],shows=V.group(items);
  assert.equal(shows.length,1);assert.deepEqual(shows[0].versions[0].episodes.map(e=>e.id),['b','a']);assert.equal(items[0].episodeTitle,'Tides');assert.equal(items[2].show,undefined);assert.equal(items[3].show,undefined);
});
test('a show carries on after the last finished episode, across versions, and ends with its finale',()=>{
  const eps=[1,2,3].map(n=>({id:'e'+n,season:1,number:n})),seen=(n,extra)=>({show:'s',season:1,number:n,time:50,duration:100,updated:n,...extra});
  assert.equal(V.upNext(eps,{},'s').id,'e1');assert.equal(V.upNext(eps,{e2:seen(2)},'s').id,'e2');
  assert.equal(V.upNext(eps,{e2:seen(2,{done:true})},'s').id,'e3');assert.equal(V.upNext(eps,{other:seen(2,{time:97})},'s').id,'e3');
  assert.equal(V.upNext(eps,{e3:seen(3,{done:true,last:true})},'s'),null);
  assert.deepEqual(V.continuing({e3:seen(3,{done:true,last:true}),x:{show:'t',updated:9,time:1,duration:9},film:{time:4,duration:9,updated:10}}).map(h=>h.show),['t']);
});
test('the relay lists shows and episodes without provider links, asks once, and keeps what it registered',async()=>{
  const data={name:'Fixture',items:[{id:'m',name:'Film',kind:'movie',url:'http://provider.example:8080/movie/user/private-pass/7.mkv'}]},library=makeLibrary(data),asked=[];
  const shows=makeShows({items:data.items,library,fetchJSON:async url=>{asked.push(/action=(\w+)/.exec(url)[1]);return /get_series_info/.test(url)?info:/categories/.test(url)?[]:[row(5,'Harbor')];}});
  const [first,second]=await Promise.all([shows.list(),shows.list()]);assert.equal(first,second);assert.deepEqual(asked,['get_series_categories','get_series']);
  const found=await shows.episodes(first[0].version.path),text=JSON.stringify([first,found]);
  assert.ok(!/provider\.example|private-pass|img\.example/.test(text));
  for(let i=0;i<10020;i++)library.register('https://example.com/'+i+'.ts');
  assert.match(library.resources.get(found.episodes[2].url).url,/\/series\/user\/private-pass\/21\.mkv$/);
  assert.equal(await shows.episodes('/api/shows/none.json'),null);
  await assert.rejects(makeShows({items:data.items,library,fetchJSON:async()=>{throw new Error('down');}}).list());
});
