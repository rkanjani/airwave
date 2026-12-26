(function(root,factory){var api=factory();if(typeof module==='object')module.exports=api;else root.AirwavePlayer=api;})(this,function(){
  'use strict';
  // Own every callback by playback generation. Closing or switching invalidates old work.
  function Player(options){this.native=typeof window!=='undefined'&&window.AirwavePlatform&&window.AirwavePlatform.native;this.hls=null;this.video=options.video;this.av=options.av||null;this.emit=options.emit||function(){};this.title=options.title||function(item){return item.name;};this.isFavorite=options.isFavorite||function(){return false;};this.diagnose=options.diagnose||null;this.look=options.look||null;this.hint='';this.data=false;this.gap=options.gap!=null?options.gap:300;this.settle=options.gap!=null?options.gap:1500;this.retryDelay=options.retryDelay!=null?options.retryDelay:1000;this.timing=null;this.avOpen=false;this.avClosed=0;this.generation=0;this.active=false;this.preparing=false;this.timer=null;this.resumeAt=0;this.listeners=[];}
  Player.prototype.close=function(){
    if(this.native&&this.active)window.AirwavePlatform.request('stop').catch(function(){});if(this.hls){this.hls.destroy();this.hls=null;}this.generation++;this.active=false;clearTimeout(this.timer);clearTimeout(this.slow);clearTimeout(this.quiet);clearTimeout(this.gone);this.timer=null;this.hint='';this.data=false;
    this.release();
    if(this.video){this.listeners.forEach(function(x){this.video.removeEventListener(x[0],x[1]);},this);this.listeners=[];this.video.pause();this.video.removeAttribute('src');this.video.load();}
    clearTimeout(this.firstPicture);this.preparing=false;this.emit('subtitle','');this.stage('idle');
  };
  // Stop AVPlay and note when its provider connection was let go, so the next one can wait for the provider to free the slot.
  Player.prototype.release=function(){
    if(!this.av)return;try{var s=this.av.getState();if(s==='PLAYING'||s==='PAUSED'||s==='READY')this.av.stop();this.av.close();}catch(e){try{this.av.close();}catch(ignore){}}
    if(this.avOpen){this.avOpen=false;this.avClosed=Date.now();}
  };
  // Where a start really is, for the loading bar: waiting (for the last stream to close), connecting, retrying, buffering, starting
  // (playing, but no picture yet), stalled, then shown. Every one follows a player event; none is a guess from a clock.
  Player.prototype.stage=function(name,more){this.at=name;this.last=more;this.emit('stage',Object.assign({name:name},more,this.hint?{hint:this.hint}:null));};
  // What the provider has said so far, shown under the step the start is at.
  Player.prototype.tell=function(text){this.hint=text;if(this.at!=='shown'&&this.at!=='idle')this.stage(this.at,this.last);};
  // A stream of ours that ended less than three minutes ago, which the provider may still be counting.
  Player.prototype.recent=function(){return this.avOpen||this.avClosed>0&&Date.now()-this.avClosed<180000;};
  Player.prototype.open=function(item,resume){
    var before=this.recent();this.close();var self=this,g=this.generation;this.active=true;this.preparing=true;this.resumeAt=resume||0;
    function alive(){return self.active&&self.generation===g;}
    var limit=this.av?60:30;
    // A diagnoser, when set, turns the failure into a reason the viewer can act on. It runs after the player has let go.
    function fail(cause){
      if(!alive())return;var reason=Player.reason(cause),status=cause&&cause.status;self.close();
      if(!self.diagnose){self.emit('error',GENERIC);return;}
      var after=self.generation;self.emit('loading','Checking the stream…');
      Promise.resolve().then(function(){return self.diagnose(item.url,{reason:reason,status:status,waited:reason==='silent'?SILENCE:limit,live:item.kind?item.kind==='live':undefined,recent:before,wait:Math.max(0,self.avClosed+self.settle-Date.now())});}).then(null,function(){return null;}).then(function(text){if(self.generation===after&&!self.active)self.emit('error',text||GENERIC);});
    }
    // The provider already gave a final answer: say it now instead of trying on.
    function conclude(text){if(!alive()||!self.preparing)return;self.close();self.emit('error',text);}
    // While connecting, ask the provider once whether it is up. This opens no stream, and playback carries on meanwhile.
    var asked=false;
    function ask(){
      if(asked||!self.look||!alive()||!self.preparing)return;asked=true;
      self.look.host(item.url).then(function(found){
        if(!alive()||!self.preparing||self.data)return;var known={host:found.host,account:found.account,live:item.kind!=='movie',offline:typeof navigator!=='undefined'&&navigator.onLine===false},first=Player.explain(known);
        if(first.sure)conclude(first.text);
        else if(found.host==='down'){self.tell("Your provider isn't answering. Still trying…");self.gone=setTimeout(function(){if(!self.data)conclude(first.text);},GRACE);}
        else if(found.host==='error')self.tell('Your provider is having problems. Still trying…');
        else if(full(found.account))self.tell('Your provider says your stream is in use. Still trying…');
        else if(found.host==='up')self.tell('Your provider is working. Waiting for this '+(item.kind==='movie'?'title':'channel')+'…');
      },function(){});
    }
    if(this.native){window.__airwaveNativePlayback=function(event,data,token){if(token===g&&alive())self.emit(event,data);};window.AirwavePlatform.request('play',{url:item.url,id:item.id,kind:item.kind,resume:this.resumeAt,token:g,title:this.title(item),favorite:!!this.isFavorite(item)}).then(function(){if(alive()){self.preparing=false;}}).catch(fail);return;}
    this.timer=setTimeout(function(){fail('timeout');},limit*1000);this.emit('loading','Connecting…');this.stage('connecting');
    if(this.av){this.timing={pressed:Date.now(),attempts:0,opened:0,playing:0};this.steady=item.kind==='live'&&!item.demoFilm;this.quiet=setTimeout(function(){if(self.data)return;ask();self.quiet=setTimeout(function(){if(!self.data&&self.preparing)fail('silent');},SILENCE*1000-QUIET);},QUIET);this.connect(item.url,alive,fail,0,this.avClosed,{ask:ask,conclude:conclude});return;}
    this.slow=setTimeout(function(){if(alive()&&self.preparing)self.emit('loading','Still connecting. The provider may be freeing the last stream…');},10000);
    var v=this.video;
    function listen(name,fn){v.addEventListener(name,fn);self.listeners.push([name,fn]);}
    listen('loadedmetadata',function(){if(!alive())return;self.stage('buffering');if(self.resumeAt>0&&isFinite(v.duration)&&self.resumeAt<v.duration)v.currentTime=self.resumeAt;});
    listen('playing',function(){if(alive()){clearTimeout(self.timer);clearTimeout(self.slow);self.preparing=false;self.stage('shown');self.emit('playing');}});
    listen('waiting',function(){if(alive()&&!self.preparing){self.emit('loading','Buffering…');self.stage('stalled');}});
    listen('pause',function(){if(alive())self.emit('paused');});
    listen('timeupdate',function(){if(alive())self.emit('time',{time:v.currentTime,duration:v.duration});});
    listen('ended',function(){if(alive()){self.close();self.emit('ended');}});listen('error',fail);
    if(/\.m3u8(\?|$)/i.test(item.url)&&!v.canPlayType('application/vnd.apple.mpegurl')){
      var Hls=typeof window!=='undefined'&&window.Hls;
      if(!Hls||!Hls.isSupported()){this.close();this.emit('error','HLS playback is unavailable on this device.');return;}
      var hls=this.hls=new Hls({enableWorker:true,debug:false,maxBufferLength:30});
      hls.on(Hls.Events.MANIFEST_PARSED,function(){if(alive()){var p=v.play();if(p&&p.catch)p.catch(fail);}});
      hls.on(Hls.Events.ERROR,function(_event,data){if(alive()&&data.fatal)fail({status:data.response&&data.response.code});});
      hls.loadSource(item.url);hls.attachMedia(v);return;
    }
    v.src=item.url;var result=v.play();if(result&&result.catch)result.catch(fail);
  };
  // Providers often allow one connection per account and free it a moment after the player lets go. AVPlay therefore opens the
  // provider link itself (no extra request first), a short gap after the previous stream, which also means surfing quickly only
  // opens the channel still selected. A refused start lets go and tries again after 0.5, 0.5, 1, 2 and 8 seconds, one connection at a time.
  // When a switch only works on a retry, the gap grows to what this provider needed, so later switches wait once instead of being refused.
  Player.prototype.connect=function(url,alive,fail,attempt,previous,check){
    var self=this,done=false,wait=Math.max(attempt?RETRIES[attempt-1]*this.retryDelay:0,this.avClosed+this.gap-Date.now()),opened=0;
    function failed(cause){if(done||!alive())return;done=true;if(attempt<RETRIES.length&&self.preparing){self.release();self.emit('loading','Reconnecting…');if(check)check.ask();if(attempt===1&&self.look&&check)ask();else again();}else fail(cause);}
    function again(){self.connect(url,alive,fail,attempt+1,previous,check);}
    // Refused twice: read the link's own answer once, with the player closed. A channel the provider doesn't have ends the start here.
    function ask(){self.look.link(url).then(function(answer){if(!alive())return;self.avClosed=Date.now();if(MISSING[answer.status])check.conclude(Player.explain({status:answer.status,host:'up',live:!/\/movie\/|\/series\//.test(url)}).text);else{if(LIMIT[answer.status])self.tell('Your provider says your stream is in use. Still trying…');again();}},function(){if(alive())again();});}
    function started(){if(attempt&&previous&&opened-previous<=LONGEST_GAP)self.gap=Math.max(self.gap,opened-previous);}
    function go(){if(!alive())return;if(self.at==='waiting')self.stage('connecting');opened=Date.now();self.timing.attempts++;self.timing.opened=opened;self.start(url,alive,failed,attempt<4,started);}
    if(attempt)this.stage('retrying',{attempt:attempt+1,of:RETRIES.length+1});else if(wait>1000)this.stage('waiting');
    if(wait>0)setTimeout(go,wait);else go();
  };
  Player.prototype.start=function(url,alive,fail,quick,started){
    var self=this,early=false,at=this.resumeAt*1000,best=0,from=null;
    // Playing starts before the picture does: the first picture is when the position moves. If it hasn't after 3 s, the viewer is told; 12 s later the bar goes, in case this firmware just doesn't report positions.
    function shown(){clearTimeout(self.firstPicture);self.hint='';if(alive()&&self.at==='starting')self.stage('shown');}
    try{
      this.avOpen=true;this.av.open(url);
      // AVPlay waits for 10 s of media before it starts unless told otherwise; 4 s is the smallest amount Samsung allows, and a
      // live channel sent at its own speed takes that long to fill it. The buffering timeout ends the wait with whatever has
      // arrived. It is put back once playing, so a stall still refills properly. Later retries start without it, in case it is the problem.
      this.tune('setBufferingParam',['PLAYER_BUFFER_FOR_PLAY','PLAYER_BUFFER_SIZE_IN_SECOND',START_BUFFER]);
      this.tune('setBufferingParam',['PLAYER_BUFFER_FOR_RESUME','PLAYER_BUFFER_SIZE_IN_SECOND',START_BUFFER]);
      this.tune('setTimeoutForBuffering',[quick?START_WAIT:STALL_WAIT]);
      // A saved position set before preparing is the first thing buffered. Seeking after the start would throw a full buffer away.
      if(at>0)early=this.tune('seekTo',[at]);
      this.av.setDisplayRect(0,0,1920,1080);this.av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX');
      this.av.setListener({onbufferingstart:function(){if(!alive())return;best=0;self.emit('loading','Buffering…');if(!self.preparing&&self.at!=='starting')self.stage('stalled');},onbufferingprogress:function(percent){if(!alive()||!(percent>0&&percent<100))return;self.data=true;best=Math.max(best,Math.round(percent));if(self.preparing){self.emit('loading','Buffering '+best+'%');self.stage('buffering',{percent:best});}else if(self.at==='stalled')self.stage('stalled',{percent:best});},onbufferingcomplete:function(){if(!alive())return;self.emit('ready');if(self.preparing)self.stage('starting');else if(self.at==='stalled')self.stage('shown');},oncurrentplaytime:function(ms){if(alive()&&from!==null&&ms!==from)shown();if(alive())self.emit('time',{time:ms/1000,duration:self.av.getDuration()/1000});},onsubtitlechange:function(duration,text){if(alive())self.emit('subtitle',text);},onstreamcompleted:function(){if(!alive())return;if(self.steady||self.preparing){fail('ended');return;}self.close();self.emit('ended');},onerror:fail});
      this.av.prepareAsync(function(){if(!alive())return;clearTimeout(self.timer);self.preparing=false;clearTimeout(self.quiet);clearTimeout(self.gone);self.hint='';try{self.av.play();if(at>0&&!(early&&Math.abs(self.av.getCurrentTime()-at)<15000)&&self.av.getDuration()>at)self.av.seekTo(at);self.tune('setTimeoutForBuffering',[STALL_WAIT]);self.timing.playing=Date.now();if(started)started();self.emit('playing');from=self.av.getCurrentTime();self.stage('starting');
        // Playing, yet the position still hasn't moved: say so rather than leave the screen black.
        self.firstPicture=setTimeout(function(){if(!alive()||self.at!=='starting')return;var now=from;try{now=self.av.getCurrentTime();}catch(e){}if(now!==from){shown();return;}self.tell(self.steady?'Connected, but no picture yet. This channel may be off air.':'Connected, but no picture yet.');self.firstPicture=setTimeout(shown,12000);},3000);}catch(e){fail();}},fail);
    }catch(e){fail();}
  };
  // Settings a firmware may not have: a refusal leaves its default in place.
  Player.prototype.tune=function(name,args){try{this.av[name].apply(this.av,args);return true;}catch(e){return false;}};
  var GENERIC='Unable to play this stream. Check the link, connection, and supported video format.',START_BUFFER=4,START_WAIT=1,STALL_WAIT=20,RETRIES=[0.5,0.5,1,2,8],LONGEST_GAP=6000,QUIET=3000,GRACE=5000,SILENCE=25,MISSING={404:1,405:1,410:1};
  // Statuses providers use for "too many connections". 401 and 403 can mean that too, so the account is asked first.
  var LIMIT={429:1,458:1,509:1};
  // What a failure looked like to the player: a timeout, a format it can't decode, a connection it couldn't make, or something else.
  Player.reason=function(cause){
    if(cause==='timeout'||cause==='silent'||cause==='ended')return cause;var name=typeof cause==='string'?cause:cause&&(cause.name||cause.type)||'';
    if(/NOT_SUPPORTED|NotSupported/.test(name))return 'format';
    if(/CONNECTION_FAILED|INVALID_URI|NO_SUCH_FILE|InvalidAccess|NetworkError/.test(name))return 'connection';
    return 'error';
  };
  // Request a link and keep only its status, final address and whether any media came: the body is dropped after its first bytes,
  // or after 4 s without any. status 0 means no answer.
  Player.probe=function(url,fetchImpl,timeout,quiet){
    var request=fetchImpl||(typeof fetch==='function'?fetch:null);
    if(!request||!/^https?:\/\//i.test(url)||typeof AbortController!=='function')return Promise.resolve({url:url});
    var controller=new AbortController(),timer=setTimeout(function(){controller.abort();},timeout||8000);
    return Promise.resolve().then(function(){return request(url,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});}).then(function(response){
      var found={url:response&&response.ok&&response.redirected&&/^https?:\/\//i.test(response.url)?response.url:url,status:response&&response.status||0};
      if(!response||!response.ok||!response.body||!response.body.getReader)return found;
      clearTimeout(timer);var wait;
      return Promise.race([response.body.getReader().read().then(function(part){return !part.done&&part.value.length>0;},function(){return false;}),new Promise(function(done){wait=setTimeout(done,quiet||4000,false);})]).then(function(bytes){clearTimeout(wait);found.bytes=bytes;return found;});
    },function(){return {url:url,status:0};}).then(function(found){clearTimeout(timer);controller.abort();return found;});
  };
  // Is the provider itself up? Providers that serve /live/<user>/<pass>/<id>.ts (or /movie/, /series/, or no prefix) answer
  // player_api.php with the account's status, expiry and stream counts, without opening a stream. Only the stream's own host is asked.
  // host is 'up', 'error' (it answered with a server error), 'down' (no answer) or '' (this link has nothing to ask).
  Player.ask=function(url,fetchImpl,timeout){
    var request=fetchImpl||(typeof fetch==='function'?fetch:null),m=/^(https?:\/\/[^/?#]+)\/(?:(?:live|movie|series)\/)?([^/?#]+)\/([^/?#]+)\/\d+(?:\.\w+)?(?:[?#]|$)/i.exec(url||'');
    if(!request||!m||typeof AbortController!=='function')return Promise.resolve({host:'',account:null});
    var controller=new AbortController(),timer=setTimeout(function(){controller.abort();},timeout||6000);
    return Promise.resolve().then(function(){return request(m[1]+'/player_api.php?username='+m[2]+'&password='+m[3],{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});}).then(function(response){
      var found={host:response.status>=500?'error':'up',account:null};if(!response.ok)return found;
      return response.json().then(function(body){
        var info=body&&body.user_info;if(!info||typeof info!=='object')return found;
        var number=function(x){var n=Number(x);return x!==''&&x!=null&&isFinite(n)?n:null;};
        found.account={auth:info.auth===undefined?null:Number(info.auth)===1,status:typeof info.status==='string'?info.status:'',expires:number(info.exp_date),active:number(info.active_cons),max:number(info.max_connections)};return found;
      },function(){return found;});
    },function(){return {host:'down',account:null};}).then(function(found){clearTimeout(timer);controller.abort();return found;});
  };
  Player.account=function(url,fetchImpl,timeout){return Player.ask(url,fetchImpl,timeout).then(function(found){return found.account;});};
  function full(a){return !!a&&a.max>0&&a.active>=a.max;}
  // Turn what is known into a headline and a line of detail, separated by a line break. sure marks a cause no retry can change.
  // The headline says whose problem it is (the channel, the provider, the account, this device), or that it can't be told.
  Player.explain=function(facts,now){
    var s=facts.status,a=facts.account,host=facts.host,reason=facts.reason,film=facts.live===false,it=film?'title':'channel';
    function say(head,detail,sure){var found={text:head+'\n'+detail};if(sure)found.sure=true;return found;}
    var up=host==='up'?'Your provider is working. ':'',code=s?' (HTTP '+s+')':'';
    if(a){
      if(a.auth===false)return say('Your provider rejected your account','Check the username and password in this playlist.',true);
      if(/expired/i.test(a.status)||(a.expires>0&&a.expires*1000<(now||Date.now())))return say('Your subscription has expired','Your provider is working, but the account in this playlist has ended.',true);
      if(a.status&&!/^active$/i.test(a.status))return say('Your provider account is '+a.status.toLowerCase(),'Contact your provider about the account.',true);
    }
    if(s===404||s===405||s===410)return say('This '+it+" isn't available",up+(film?'It no longer has this title':"It isn't offering this channel right now, so it may be off air or removed")+code+'. Try another '+it+'.',true);
    var most=a&&a.max===1?'Your provider allows 1 stream at a time':a&&a.max>0?'Your provider allows '+a.max+' streams at a time':'Your provider limits how many streams play at once';
    var busy=say('Your stream is already in use',most+(facts.recent?', and may still be counting the one you just left. Wait a minute, or stop playback on other devices.':'. Stop playback on other devices, then try again.'));
    if(LIMIT[s]||((s===401||s===403)&&full(a)))return busy;
    if(facts.offline&&!s)return say('This device is offline','Check your internet connection, then try again.');
    if(host==='down'&&!s)return say("Your provider isn't answering","It's probably down, or this device's internet is. Other channels won't play either until it's back.");
    if(host==='error'&&(!s||s>=500))return say('Your provider is having problems',"Its server is failing, so it isn't just this "+it+'. Try again later.');
    if(s===401||s===403)return a&&a.max>0?say('Your provider refused this '+it,'Your account is active and has a free stream, so the problem is probably this '+it+code+'.'):say('Your provider refused this '+it,"It didn't say why"+code+'. The '+it+' may be unavailable, or your stream may be in use on another device.');
    if(s>=500)return host==='up'?say("This "+it+" isn't working",'Your provider is working, but its server for this '+it+' failed'+code+'. Try another '+it+'.'):say('The stream server is failing',"Airwave can't tell whether it's only this "+it+' or the whole provider'+code+'. Try another '+it+' to find out.');
    if(s>=400)return say('Your provider refused this '+it,'It gave an unusual answer'+code+'.');
    if(s===0)return host==='up'?say("This "+it+" isn't answering",'Your provider is working, but this '+it+' sent nothing back.'+(film?'':' It may be off air.')+' Try another '+it+'.'):say("Can't reach this stream","Airwave can't tell whether it's this "+it+', your provider or your internet. Try another '+it+' to find out.');
    if(reason==='format')return say("This device can't play this "+it,'It uses a video format this device doesn\'t support.');
    if(s>=200&&s<400){
      if(facts.bytes===false)return full(a)?say('No video is coming through',"Airwave can't tell whether this "+it+' is off air or your stream is in use on another device.'):say('This '+it+" isn't sending any video",up+(film?'Try another title.':'The channel is probably off air right now. Try another channel.'));
      if(reason==='ended')return say('This channel stopped',up+'It ended the stream, but it answers again now. Try again.');
      if(reason==='timeout'||reason==='silent')return say('This '+it+' is too slow to start','It is sending video, but nothing played within '+(facts.waited||30)+' seconds. Try again.');
      return say("This "+it+" didn't play",'It is sending video, but this device couldn\'t play it. Try again, or choose another '+it+'.');
    }
    if(full(a))return busy;
    return {text:GENERIC};
  };
  // Find out why a stream failed for good, holding at most one provider connection, and none while the player still might.
  // It waits out the gap after the player let go, asks the provider about the account (which opens no stream), and then requests
  // the stream link once, unless the account settles it or the failure was a format the device can't decode. A full account does
  // not settle it: providers count a closed stream for a while, and the channel may be dead as well.
  Player.diagnose=function(url,facts,fetchImpl,now){
    facts=facts||{};var known={reason:facts.reason,waited:facts.waited,live:facts.live,recent:facts.recent,offline:typeof navigator!=='undefined'&&navigator.onLine===false};
    return new Promise(function(done){setTimeout(done,facts.wait||0);}).then(function(){return Player.ask(url,fetchImpl);}).then(function(found){
      known.host=found.host;known.account=found.account;var first=Player.explain(known,now);
      if(first.sure||facts.reason==='format')return first.text;
      return Player.probe(url,fetchImpl).then(function(answer){known.status=answer.status;known.bytes=answer.bytes;return Player.explain(known,now).text;});
    });
  };
  // The browser only sees statuses the relay passes on (504 when the source gave no answer), or the ones HLS.js reports.
  Player.diagnoseWeb=function(url,facts,base,fetchImpl){
    var known={reason:facts.reason,waited:facts.waited,live:facts.live},relay=/^\/api\/media\//.test(url);
    function told(status,bytes){known.status=relay&&status===504?0:status;known.bytes=bytes;return Player.explain(known).text;}
    if(facts.status)return Promise.resolve(told(facts.status));
    if(!relay)return Promise.resolve(null);
    return Player.probe(new URL(url,base).href,fetchImpl).then(function(answer){return answer.status?told(answer.status,answer.bytes):null;});
  };
  Player.prototype.toggle=function(){if(this.native){window.AirwavePlatform.request('toggle').catch(function(){});return;}if(!this.active||this.preparing)return;try{if(this.av){if(this.av.getState()==='PLAYING'){this.av.pause();this.emit('paused');}else if(this.av.getState()==='PAUSED'){this.av.play();this.emit('playing');}}else if(this.video.paused){var p=this.video.play();if(p&&p.catch)p.catch(function(){});}else this.video.pause();}catch(e){this.emit('notice','Playback control is unavailable for this stream.');}};
  Player.prototype.seek=function(delta){if(this.native){window.AirwavePlatform.request('seek',{delta:delta}).catch(function(){});return;}if(!this.active||this.preparing)return;try{var d=this.av?this.av.getDuration()/1000:this.video.duration;var t=this.av?this.av.getCurrentTime()/1000:this.video.currentTime;if(!isFinite(d)||d<=0){this.emit('notice','This live stream cannot be rewound.');return;}var next=Math.max(0,Math.min(d-0.5,t+delta));if(this.av)this.av.seekTo(next*1000);else this.video.currentTime=next;}catch(e){this.emit('notice','Seeking is unavailable for this stream.');}};
  Player.prototype.tracks=function(){if(!this.active||this.preparing)return [];try{if(this.hls)return this.hls.audioTracks.map(function(t,i){return {type:'AUDIO',index:i,extra_info:JSON.stringify({language:t.name||t.lang})};}).concat(this.hls.subtitleTracks.map(function(t,i){return {type:'TEXT',index:i,extra_info:JSON.stringify({language:t.name||t.lang})};}));return this.av?this.av.getTotalTrackInfo().filter(function(t){return t.type==='AUDIO'||t.type==='TEXT';}):[];}catch(e){return [];}};
  Player.prototype.selectTrack=function(type,index){try{if(this.hls){if(type==='AUDIO')this.hls.audioTrack=index;else this.hls.subtitleTrack=index;return;}if(!this.av)return;if(type==='TEXT'&&index<0)this.av.setSilentSubtitle(true);else{this.av.setSelectTrack(type,index);if(type==='TEXT')this.av.setSilentSubtitle(false);}}catch(e){this.emit('notice','This track cannot be selected on this device.');}};
  return Player;
});
