(function(root,factory){var api=factory();if(typeof module==='object')module.exports=api;else root.AirwaveGuide=api;})(this,function(){
  'use strict';
  // The TV guide's logic without a screen: which channels to list, how a row divides into cells, and where schedules come from.
  var HALF=1800000,HOUR=3600000;
  function slot(t){return Math.floor(t/HALF)*HALF;}
  // Playlists use names such as "##### NEWS #####" as headings between channels. They play nothing, so the guide leaves them out.
  function heading(name){return /^\s*#{2,}.*[^\s#].*#{2,}\s*$/.test(name||'');}
  // Pinned channels are the favorite live channels. They lead the list in the order they were pinned; the rest keep playlist order.
  function order(items,pinned,group){
    var at=new Map();pinned.forEach(function(id,i){at.set(id,i);});
    var live=items.filter(function(x){return x.kind==='live'&&!heading(x.name)&&(!group||group==='All'||x.group===group);});
    var top=live.filter(function(x){return at.has(x.id);}).sort(function(a,b){return at.get(a.id)-at.get(b.id);});
    return {rows:top.concat(live.filter(function(x){return !at.has(x.id);})),pinned:top.length};
  }
  // Divides from..to into touching cells, so the remote never meets a hole. s and e are clipped to the window; p is the
  // programme, or null where the schedule says nothing. Overlapping entries give way to the one that started first.
  function cells(programmes,from,to){
    var out=[],t=from;(programmes||[]).forEach(function(p){
      if(p.end<=t||p.start>=to)return;var s=Math.max(p.start,t),e=Math.min(p.end,to);
      if(s-t>=60000)out.push({s:t,e:s,p:null});else s=t;
      out.push({s:s,e:e,p:p});t=e;
    });
    if(to-t>=60000||!out.length)out.push({s:t,e:to,p:null});else out[out.length-1].e=to;
    return out;
  }
  function indexAt(list,t){for(var i=0;i<list.length;i++)if(t<list[i].e)return i;return list.length-1;}
  // One step Left or Right within a row. view is {from, span, base}: base is the earliest window start (now's half hour).
  // Returns the window start and the time to focus, 'channel' to leave the cells leftwards, or null when nothing lies further on.
  function step(programmes,view,at,dir){
    var ps=programmes||[],to=view.from+view.span,list=cells(ps,view.from,to),i=indexAt(list,Math.max(at,view.from)),next;
    if(dir>0){
      if(i<list.length-1)return {from:view.from,at:list[i+1].s};
      var end=list[i].p?Math.max(list[i].p.end,to):to;next=ps.find(function(p){return p.end>end;});if(!next)return null;
      var start=Math.max(next.start,end);return {from:Math.max(view.from+HALF,slot(start)-HALF),at:start};
    }
    if(i>0)return {from:view.from,at:list[i-1].s};
    if(view.from<=view.base)return 'channel';
    // A programme cut off by the window's left edge is shown from its beginning before the one before it.
    var head=list[0].p;next=head&&head.start<view.from?head:ps.filter(function(p){return p.start<view.from&&p.end>view.base;}).pop();
    var target=next?Math.max(view.base,next.start):Math.max(view.base,view.from-HALF);
    return {from:Math.min(view.from-HALF,Math.max(view.base,slot(target))),at:target};
  }
  // Providers that serve /live/<user>/<pass>/<id> list what is on next for one channel at player_api.php on the same host.
  function scheduleUrl(url){
    var m=/^(https?:\/\/[^/?#]+)\/(?:live\/)?([^/?#]+)\/([^/?#]+)\/(\d+)(?:\.\w+)?(?:[?#]|$)/i.exec(url||'');
    return m?m[1]+'/player_api.php?username='+m[2]+'&password='+m[3]+'&action=get_short_epg&stream_id='+m[4]+'&limit=16':'';
  }
  function decode(value){
    if(typeof value!=='string'||!value)return '';
    try{var raw=atob(value),bytes=new Uint8Array(raw.length);for(var i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return new TextDecoder('utf-8',{fatal:true}).decode(bytes).trim();}catch(e){return value.trim();}
  }
  function parseSchedule(body){
    var list=body&&Array.isArray(body.epg_listings)?body.epg_listings:[];
    return list.slice(0,200).map(function(x){var start=Number(x&&x.start_timestamp)*1000,end=Number(x&&x.stop_timestamp)*1000;
      return start>0&&end>start?{start:start,end:end,title:decode(x.title).slice(0,300)||'Untitled',description:decode(x.description).slice(0,2000),icon:''}:null;
    }).filter(Boolean).sort(function(a,b){return a.start-b.start;});
  }
  // Fetches schedules for the channels on screen only: a few at a time, newest request first, never while paused. An
  // answer is kept for hours and a miss for half an hour; several failures in a row stop all requests for five minutes.
  // load(item) resolves to programmes, or returns null when the item has no schedule source.
  function Schedules(options){this.load=options.load;this.done=options.done;this.now=options.now||Date.now;this.width=options.width||3;this.reset();}
  Schedules.prototype.reset=function(){this.queue=[];this.running=new Set();this.asked=new Map();this.failures=0;this.until=0;this.paused=false;this.generation=(this.generation||0)+1;};
  Schedules.prototype.pending=function(id){return this.running.has(id)||this.queue.some(function(x){return x.id===id;});};
  // urgent asks even while paused: the channel being watched wants its own schedule.
  Schedules.prototype.want=function(items,urgent){var self=this,now=this.now();this.queue=items.filter(function(x){return !self.running.has(x.id)&&!((self.asked.get(x.id)||0)>now);});this.pump(urgent);};
  Schedules.prototype.pause=function(on){this.paused=on;if(!on)this.pump();};
  Schedules.prototype.pump=function(urgent){
    var self=this,g=this.generation;
    while((!this.paused||urgent)&&this.running.size<this.width&&this.queue.length&&this.now()>=this.until){(function(x){
      var job=self.load(x);if(!job){self.asked.set(x.id,Infinity);return;}
      self.running.add(x.id);
      job.then(function(found){if(self.generation!==g)return;self.failures=0;finish(found||[]);},function(){if(self.generation!==g)return;if(++self.failures>=4){self.failures=0;self.until=self.now()+300000;self.queue=[];}finish(null);});
      function finish(found){var now=self.now(),last=found&&found.length?found[found.length-1].end:0;self.running.delete(x.id);self.asked.set(x.id,last?Math.max(now+HALF,Math.min(now+6*HOUR,last-2*HOUR)):now+HALF);self.done(x,found);self.pump();}
    })(this.queue.shift());}
  };
  // Reads an XMLTV file as it arrives, so a file of tens of megabytes never sits in memory whole. Entries outside from..to
  // are dropped. Text is taken as data only: no document is built, and unknown entities stay as written.
  var ENTITY={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
  function plain(s){return String(s||'').replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/,'$1').replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w+));/gi,function(all,d,h,n){if(n)return ENTITY[n]||all;var c=d?parseInt(d,10):parseInt(h,16);return c>0&&c<=0x10ffff?String.fromCodePoint(c):all;}).trim();}
  function attribute(tag,name){var m=new RegExp('\\s'+name+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')').exec(tag);return m?plain(m[1]!==undefined?m[1]:m[2]):'';}
  function inside(block,name){var m=new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'>').exec(block);return m?plain(m[1]):'';}
  function Listings(options){this.time=options.time;this.from=options.from;this.to=options.to;this.max=options.max||150000;this.rest='';this.source='';this.count=0;this.names=Object.create(null);this.programs=Object.create(null);}
  Listings.prototype.feed=function(text){
    var s=this.rest+text,at=0,m,open=/<(channel|programme)\s|<tv\s[^>]*>/g;open.lastIndex=0;
    while((m=open.exec(s))){if(!m[1]){this.source=attribute(m[0],'source-info-name').slice(0,60);at=open.lastIndex;continue;}
      var close='</'+m[1]+'>',end=s.indexOf(close,m.index);if(end<0){at=m.index;break;}at=end+close.length;open.lastIndex=at;this.entry(m[1],s.slice(m.index,at));}
    this.rest=m?s.slice(at):s.slice(Math.max(at,s.length-2048));if(this.rest.length>1048576)throw new Error('This guide file is not readable XMLTV.');
  };
  Listings.prototype.entry=function(kind,block){
    var head=block.slice(0,block.indexOf('>')+1);if(kind==='channel'){var id=attribute(head,'id'),names=[];block.replace(/<display-name(?:\s[^>]*)?>([\s\S]*?)<\/display-name>/g,function(all,n){n=plain(n);if(n&&!/^[\d.\s-]+$/.test(n))names.push(n);return all;});if(id)this.names[id]=names.slice(0,8);return;}
    if(this.count>=this.max)return;var channel=attribute(head,'channel'),start=this.time(attribute(head,'start')),end=this.time(attribute(head,'stop'));if(!channel||!(end>start)||end<=this.from||start>=this.to)return;
    var about=inside(block,'desc');if(/^No description available/i.test(about))about='';var picture=/<icon\s[^>]*>/.exec(block),shot=picture?attribute(picture[0],'src'):'';this.count++;(this.programs[channel]=this.programs[channel]||[]).push({start:start,end:end,title:inside(block,'title').slice(0,300)||'Untitled',description:about.slice(0,600),icon:/^https?:\/\//i.test(shot)?shot:''});
  };
  Listings.prototype.finish=function(){var p=this.programs;Object.keys(p).forEach(function(k){p[k].sort(function(a,b){return a.start-b.start;});});if(!this.count)throw new Error('This guide has no programmes for today.');return {source:this.source,names:this.names,programs:p};};
  // Playlists and guides write one channel many ways: "US| ESPN NEWS ᴴᴰ", "ESPNEWS". A strict key drops quality and country;
  // a loose one also drops "channel", "network" and "TV", and counts only when no strict key matches. Coast feeds
  // keep their word, so a Pacific channel never takes the eastern times.
  var COUNTRY=/^(?:US|USA|UK|CA|AU|NZ|IE|IN|DE|FR|ES|IT|NL|BE|PT|BR|MX|AR|SE|NO|DK|FI|PL|TR|GR|RO|PK|PH|AL|AF|IL|SA|AE|EG|JP|KR|CN|HU|CZ|BG|RS|HR|UA|RU)$/;
  function country(code){code=String(code||'').toUpperCase();return COUNTRY.test(code)?code==='USA'?'US':code:'';}
  function keys(tidy,name,context){
    var t=tidy(name,context),s=t.name.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/&/g,' and ').replace(/^(?:us|usa)\s*[-:|]\s*/,'').replace(/\((?:east|us|usa)\)/g,' '),w=s.split(/[^a-z0-9+]+/).filter(function(x){return x&&!/^(?:hd|uhd|fhd|sd|4k|east|us|usa)$/.test(x);});
    var strict=w.map(function(x){return x==='west'?'pacific':x;}).join(' ').replace(/^espn news$/,'espnews').replace(/^fs (\d)$/,'fs$1').split(' '),loose=strict.filter(function(x){return !/^(?:channel|network|tv|the)$/.test(x);});
    return {country:country(t.region),strict:strict.join(''),loose:loose.join('')};
  }
  // region is the country the guide file covers, when known; playlist channels marked for another country are left alone.
  function matcher(names,tidy,region){
    var strict=new Map(),loose=new Map();Object.keys(names).forEach(function(id){names[id].forEach(function(n){var k=keys(tidy,n,{kind:'live'});if(region&&k.country&&k.country!==region)return;if(k.strict&&!strict.has(k.strict))strict.set(k.strict,id);if(k.loose.length>=2&&!loose.has(k.loose))loose.set(k.loose,id);});});
    return function(name,group){var k=keys(tidy,name,{group:group,kind:'live'}),g=/^\W*([A-Z]{2,3})\b(?=\s*[|:\])·-])/.exec(String(group||'').normalize('NFKC')),from=k.country||country(g&&g[1]);if(region&&from&&from!==region)return '';return strict.get(k.strict)||k.loose.length>=2&&loose.get(k.loose)||'';};
  }
  function guideRegion(url){var file=String(url||'').split(/[?#]/)[0].split('/').pop(),m=/(?:^|[_.-])([a-z]{2})(?=[\d_.-])/i.exec(file);return country(m&&m[1]);}
  return {heading:heading,Listings:Listings,matcher:matcher,guideRegion:guideRegion,HALF:HALF,slot:slot,order:order,cells:cells,indexAt:indexAt,step:step,scheduleUrl:scheduleUrl,parseSchedule:parseSchedule,Schedules:Schedules};
});
