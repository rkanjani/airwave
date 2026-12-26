(function(root){
'use strict';
var pending=new Map(),serial=0;
var native=!!(root.webkit&&root.webkit.messageHandlers&&root.webkit.messageHandlers.airwave);
function request(action,payload){return new Promise(function(resolve,reject){var id=String(++serial),timer=setTimeout(function(){pending.delete(id);reject(new Error('The native request timed out.'));},action==='importLibrary'?300000:30000);pending.set(id,{resolve:resolve,reject:reject,timer:timer});root.webkit.messageHandlers.airwave.postMessage({id:id,action:action,payload:payload||{}});});}
root.__airwaveNativeReply=function(id,result,error){var p=pending.get(id);if(!p)return;clearTimeout(p.timer);pending.delete(id);if(error)p.reject(new Error(error));else p.resolve(result);};
// One value kept in IndexedDB: undefined reads it, null deletes it. Failure only means loading it again.
function cached(name,part,value){return new Promise(function(resolve){try{var open=root.indexedDB.open(name,1);open.onupgradeneeded=function(){open.result.createObjectStore(part);};open.onerror=open.onblocked=function(){resolve(null);};open.onsuccess=function(){var db=open.result;try{var t=db.transaction(part,value===undefined?'readonly':'readwrite'),store=t.objectStore(part),r=value===undefined?store.get('current'):value===null?store.delete('current'):store.put(value,'current');t.oncomplete=function(){db.close();resolve(value===undefined?r.result||null:true);};t.onabort=function(){db.close();resolve(null);};}catch(e){db.close();resolve(null);}};}catch(e){resolve(null);}});}
root.AirwavePlatform={native:native,name:native?'Apple native':root.tizen?'Samsung TV':'Web',request:request,
loadLibrary:async function(){if(native)return request('library');if(root.tizen&&root.AirwaveTVLibrary)return root.AirwaveTVLibrary.load();if(location.protocol!=='http:'&&location.protocol!=='https:')return null;var response=await fetch('/api/library',{credentials:'same-origin'});if(response.status===404)return null;if(!response.ok)throw new Error('The private library could not be loaded.');return response.json();},
// What is on next for one live channel, or null when nothing can say. The relay answers for its own items; a playlist link in
// the page's hands is asked at its own host. Items behind the Apple bridge keep their links native, so they have none yet.
// Reads a guide link piece by piece, unpacking .gz files, and hands the text to feed. Resolves when the file ends.
readGuide:async function(url,feed){var ctl=new AbortController(),timer=setTimeout(function(){ctl.abort();},120000);try{var response=await fetch(url,{signal:ctl.signal,credentials:'omit',referrerPolicy:'no-referrer'});if(!response.ok)throw new Error('The guide link returned HTTP '+response.status+'.');
var reader=response.body.getReader(),first=await reader.read(),packed=!first.done&&first.value[0]===31&&first.value[1]===139,size=0;if(packed&&!root.DecompressionStream)throw new Error('This device cannot open .gz guides. Use an uncompressed XMLTV link.');
var source=new ReadableStream({start:function(c){if(first.done)c.close();else c.enqueue(first.value);},pull:function(c){return reader.read().then(function(r){if(r.done)c.close();else c.enqueue(r.value);});},cancel:function(){return reader.cancel();}});if(packed)source=source.pipeThrough(new DecompressionStream('gzip'));
var out=source.getReader(),decoder=new TextDecoder();while(true){var part=await out.read();if(part.done)break;size+=part.value.byteLength;if(size>150*1024*1024){ctl.abort();throw new Error('This guide is too large for Airwave.');}feed(decoder.decode(part.value,{stream:true}));}feed(decoder.decode());}finally{clearTimeout(timer);}},
// The last guide read from a link, so the next start shows listings at once. Losing it only means reading the link again.
guideCache:function(value){return cached('airwave-guide','guide',value);},showsCache:function(value){return cached('airwave-shows','shows',value);},
loadSchedule:function(item){if(/^\/api\/schedule\/[a-f0-9]+\.json$/.test(item.schedule||''))return fetch(item.schedule,{credentials:'same-origin'}).then(function(r){if(!r.ok)throw new Error('The schedule is unavailable.');return r.json();}).then(function(body){return body.programmes;});
var url=root.AirwaveGuide.scheduleUrl(item.url);if(!url)return null;var ctl=root.AbortController?new AbortController():null,timer=setTimeout(function(){if(ctl)ctl.abort();},12000);return this.fetchText(url,512*1024,ctl&&ctl.signal).then(function(text){clearTimeout(timer);return root.AirwaveGuide.parseSchedule(JSON.parse(text));},function(e){clearTimeout(timer);throw e;});},
// The TV shows the library's provider offers, or null when nothing can say. The relay answers for its own library; links in the
// page's hands are asked at their own host, one account at a time. Items behind the Apple bridge keep their links native.
// The list can be 10 MB, so what is kept of it is stored for half a day, without account details.
loadShows:async function(items){var S=root.AirwaveSeries,language=root.navigator&&root.navigator.language;if(items.some(function(x){return /^\/api\/media\//.test(x.url);})){var r=await fetch('/api/shows',{credentials:'same-origin'});if(r.status===404)return null;if(!r.ok)throw new Error('The shows are unavailable.');return S.merge((await r.json()).entries,language);}
var accounts=S.accounts(items),list=[],failed=0;if(!accounts.length)return null;var key=root.AirwaveCore.hash(JSON.stringify(accounts.map(function(a){return [a.host,a.user,a.pass];}))),kept=await this.showsCache();
if(kept&&kept.key===key&&Date.now()-kept.at<43200000)list=kept.list;
else{for(var i=0;i<accounts.length;i++){var a=accounts[i];try{var groups=await this.fetchJSON(S.categoriesUrl(a),4*1024*1024,20000).catch(function(){return [];});S.parseShows(await this.fetchJSON(S.listUrl(a),64*1024*1024,90000),groups,a).forEach(function(x){x.version.account=i;list.push(x);});}catch(e){failed++;}}
if(failed&&!list.length){if(!kept||kept.key!==key)throw new Error('The shows are unavailable.');list=kept.list;}else if(!failed&&list.length)await this.showsCache({key:key,at:Date.now(),list:list});}
var shows=S.merge(list,language);shows.forEach(function(s){s.versions.forEach(function(v){v.source=accounts[v.account];});});return shows;},
// One version of a show: its description and episodes.
loadEpisodes:async function(show,version){var S=root.AirwaveSeries,found;if(version.episodes)return {episodes:version.episodes};
if(version.source)found=S.parseEpisodes(await this.fetchJSON(S.infoUrl(version.source,version.series),16*1024*1024,30000),version.source);
else{if(!/^\/api\/shows\/[a-f0-9]+\.json$/.test(version.path||''))throw new Error('The episodes are unavailable.');var r=await fetch(version.path,{credentials:'same-origin'});if(!r.ok)throw new Error('The episodes are unavailable.');found=await r.json();}
return S.describe(found,show,version.group);},
fetchJSON:async function(url,max,wait){var ctl=root.AbortController?new AbortController():null,timer=setTimeout(function(){if(ctl)ctl.abort();},wait);try{return JSON.parse(await this.fetchText(url,max,ctl&&ctl.signal));}finally{clearTimeout(timer);}},
importLibrary:async function(){if(!native)throw new Error('Native import is unavailable.');return request('importLibrary');},
fetchText:async function(url,max,signal){if(native)return request('fetchText',{url:url,max:max});var r=await fetch(url,{signal:signal,credentials:'omit',referrerPolicy:'no-referrer'});if(!r.ok)throw new Error('The source returned HTTP '+r.status+'.');if(Number(r.headers.get('Content-Length'))>max)throw new Error('Source file exceeds the size limit.');var text=await r.text();if(text.length>max)throw new Error('Source file exceeds the size limit.');return text;}
};
})(window);
