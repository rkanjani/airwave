(function(root,factory){var api=factory();if(typeof module==='object')module.exports=api;else root.AirwaveGuide=api;})(this,function(){
  'use strict';
  // The TV guide's logic without a screen: which channels to list, how a row divides into cells, and where schedules come from.
  var HALF=1800000,HOUR=3600000;
  function slot(t){return Math.floor(t/HALF)*HALF;}
  // Pinned channels are the favorite live channels. They lead the list in the order they were pinned; the rest keep playlist order.
  function order(items,pinned,group){
    var at=new Map();pinned.forEach(function(id,i){at.set(id,i);});
    var live=items.filter(function(x){return x.kind==='live'&&(!group||group==='All'||x.group===group);});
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
  return {HALF:HALF,slot:slot,order:order,cells:cells,indexAt:indexAt,step:step,scheduleUrl:scheduleUrl,parseSchedule:parseSchedule,Schedules:Schedules};
});
