(function(root){
'use strict';
var pending=new Map(),serial=0;
var native=!!(root.webkit&&root.webkit.messageHandlers&&root.webkit.messageHandlers.airwave);
function request(action,payload){return new Promise(function(resolve,reject){var id=String(++serial),timer=setTimeout(function(){pending.delete(id);reject(new Error('The native request timed out.'));},action==='importLibrary'?300000:30000);pending.set(id,{resolve:resolve,reject:reject,timer:timer});root.webkit.messageHandlers.airwave.postMessage({id:id,action:action,payload:payload||{}});});}
root.__airwaveNativeReply=function(id,result,error){var p=pending.get(id);if(!p)return;clearTimeout(p.timer);pending.delete(id);if(error)p.reject(new Error(error));else p.resolve(result);};
root.AirwavePlatform={native:native,name:native?'Apple native':root.tizen?'Samsung TV':'Web',request:request,
loadLibrary:async function(){if(native)return request('library');if(root.tizen&&root.AirwaveTVLibrary)return root.AirwaveTVLibrary.load();if(location.protocol!=='http:'&&location.protocol!=='https:')return null;var response=await fetch('/api/library',{credentials:'same-origin'});if(response.status===404)return null;if(!response.ok)throw new Error('The private library could not be loaded.');return response.json();},
// What is on next for one live channel, or null when nothing can say. The relay answers for its own items; a playlist link in
// the page's hands is asked at its own host. Items behind the Apple bridge keep their links native, so they have none yet.
loadSchedule:function(item){if(/^\/api\/schedule\/[a-f0-9]+\.json$/.test(item.schedule||''))return fetch(item.schedule,{credentials:'same-origin'}).then(function(r){if(!r.ok)throw new Error('The schedule is unavailable.');return r.json();}).then(function(body){return body.programmes;});
var url=root.AirwaveGuide.scheduleUrl(item.url);if(!url)return null;var ctl=root.AbortController?new AbortController():null,timer=setTimeout(function(){if(ctl)ctl.abort();},12000);return this.fetchText(url,512*1024,ctl&&ctl.signal).then(function(text){clearTimeout(timer);return root.AirwaveGuide.parseSchedule(JSON.parse(text));},function(e){clearTimeout(timer);throw e;});},
importLibrary:async function(){if(!native)throw new Error('Native import is unavailable.');return request('importLibrary');},
fetchText:async function(url,max,signal){if(native)return request('fetchText',{url:url,max:max});var r=await fetch(url,{signal:signal,credentials:'omit',referrerPolicy:'no-referrer'});if(!r.ok)throw new Error('The source returned HTTP '+r.status+'.');if(Number(r.headers.get('Content-Length'))>max)throw new Error('Source file exceeds the size limit.');var text=await r.text();if(text.length>max)throw new Error('Source file exceeds the size limit.');return text;}
};
})(window);
