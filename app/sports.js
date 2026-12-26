(function(root,factory){var api=factory();if(typeof module==='object')module.exports=api;else root.AirwaveSports=api;})(this,function(){
  'use strict';
  // Leagues the Settings toggles offer; soccer lists the home side first, the other sports the visitors. Scores come from ESPN's public scoreboard feed, fetched only while a league is on.
  var LEAGUES=[{id:'nfl',name:'NFL',path:'football/nfl'},{id:'nba',name:'NBA',path:'basketball/nba'},{id:'mlb',name:'MLB',path:'baseball/mlb'},{id:'nhl',name:'NHL',path:'hockey/nhl'},{id:'wnba',name:'WNBA',path:'basketball/wnba'},{id:'mls',name:'MLS',path:'soccer/usa.1'},{id:'cfb',name:'College football',path:'football/college-football'},{id:'cbb',name:'College basketball',path:'basketball/mens-college-basketball'},{id:'epl',name:'Premier League',path:'soccer/eng.1'},{id:'ucl',name:'Champions League',path:'soccer/uefa.champions'}];
  function league(id){return LEAGUES.find(function(l){return l.id===id;})||null;}
  function scoreboardUrl(id){var l=league(id);return l?'https://site.api.espn.com/apis/site/v2/sports/'+l.path+'/scoreboard':'';}
  function httpsUrl(value){try{var u=new URL(value);return u.protocol==='https:'?u.href:'';}catch(e){return '';}}
  function text(v){return typeof v==='string'?v.trim():'';}
  function side(c){var t=c&&c.team||{},score=text(c&&c.score);return {name:text(t.displayName)||text(t.name)||'TBD',place:text(t.location),short:text(t.shortDisplayName)||text(t.displayName)||text(t.abbreviation)||'TBD',nickname:text(t.name),abbr:text(t.abbreviation),logo:httpsUrl(t.logo||''),score:/^\d{1,3}$/.test(score)?score:'',winner:c&&c.winner===true};}
  // Keeps only what the tiles and channel matching need; malformed events are skipped rather than shown half-empty.
  function parseScoreboard(data,id){
    var l=league(id),events=data&&Array.isArray(data.events)?data.events:[];if(!l)return [];
    return events.slice(0,100).map(function(e){
      var comp=e&&Array.isArray(e.competitions)&&e.competitions[0],cs=comp&&Array.isArray(comp.competitors)?comp.competitors:[],status=e&&e.status&&e.status.type||{},start=Date.parse(e&&e.date);
      var home=cs.find(function(c){return c&&c.homeAway==='home';}),away=cs.find(function(c){return c&&c.homeAway==='away';});
      if(!e||!e.id||!home||!away||!isFinite(start)||['pre','in','post'].indexOf(status.state)<0)return null;
      var names=[];(comp.broadcasts||[]).forEach(function(b){(b&&Array.isArray(b.names)?b.names:[]).forEach(function(n){n=text(n);if(n&&names.indexOf(n)<0)names.push(n);});});
      return {id:l.id+':'+e.id,league:l.id,leagueName:l.name,name:text(e.name)||side(away).name+' at '+side(home).name,state:status.state,scheduled:status.name==='STATUS_SCHEDULED',detail:text(status.shortDetail)||text(status.detail)||'',start:start,home:side(home),away:side(away),homeFirst:l.path.indexOf('soccer/')===0,broadcasts:names.slice(0,4)};
    }).filter(Boolean);
  }
  // Live games first, then the next to start, then the most recently finished.
  function sortGames(games){var rank={in:0,pre:1,post:2};return games.slice().sort(function(a,b){return rank[a.state]-rank[b.state]||(a.state==='post'?b.start-a.start:a.start-b.start)||a.name.localeCompare(b.name);});}
  function norm(s){s=String(s||'');if(/[^\x00-\x7f]/.test(s))s=s.normalize('NFKD').replace(/[̀-ͯ]/g,'');return ' '+s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()+' ';}
  function teamKeys(t){var keys=[];[t.name,t.short,t.nickname].forEach(function(k){k=norm(k);if(k.trim().length>=3&&keys.indexOf(k)<0)keys.push(k);});return keys;}
  function mentions(haystack,keys){return keys.some(function(k){return haystack.indexOf(k)>=0;});}
  // Words that place a channel or programme in a league. Weak names (a city, "DAL") and single-team streams need one of these.
  var MARKERS={nfl:['nfl','football'],nba:['nba','basketball'],mlb:['mlb','baseball'],nhl:['nhl','hockey'],wnba:['wnba','basketball'],mls:['mls','soccer'],cfb:['cfb','ncaaf','ncaa','college football','football'],cbb:['cbb','ncaa','ncaab','ncaam','college basketball','basketball'],epl:['epl','premier league','soccer','football'],ucl:['ucl','champions league','uefa','soccer','football']};
  function marked(league,s){return mentions(s,(MARKERS[league]||[]).map(norm));}
  var VERSUS=/@|\s(?:vs?\.?|at|x)\s/i;
  // Both sides by team name; or, in text already placed in the league, by city or abbreviation ("NFL: DAL @ WSH").
  function weakKeys(t){return teamKeys(t).concat([t.place,t.abbr].map(norm).filter(function(k){return k.trim().length>=2;}));}
  // Playlists often carry a stream per team ("NBA: Harbor City Herons"), which names only one side. A channel counts as a
  // team stream when it names the full team, or a shorter team name plus a league word in its name or group, so "Sky
  // Sports" never passes for the Chicago Sky. College nicknames ("Wildcats") are shared, and soccer clubs carry city or
  // everyday names, so those need more. A name pairing the team with anyone else is a different game.
  function teamStream(game,t,raw,shown,group){
    if(VERSUS.test(raw))return false;var college=game.league==='cfb'||game.league==='cbb',full=norm(t.name),placed=marked(game.league,shown+group)&&college===/ (ncaa[a-z]?|college|cfb|cbb) /.test(shown+group);
    if(!game.homeFirst&&full.trim().length>=3&&shown.indexOf(full)>=0)return true;
    return placed&&mentions(shown,teamKeys(college?{name:t.name,short:t.short}:t));
  }
  // The feed and playlists abbreviate networks differently; each row is one network.
  var NETWORKS=[['fs1','fox sports 1'],['fs2','fox sports 2'],['nfl network','nfl net','nfln'],['nba tv','nbatv'],['mlb network','mlb net','mlbn'],['nhl network','nhl net','nhln'],['usa network','usa net','usa'],['cbs sports network','cbs sports net','cbssn'],['big ten network','big ten net','btn'],['sec network','sec net','secn'],['acc network','acc net','accn'],['espn2','espn 2'],['espnu','espn u'],['espnews','espn news'],['trutv','tru tv'],['prime video','amazon prime video','amazon prime'],['cw','the cw','cw network'],['nbcsn','nbc sports network'],['yes','yes network'],['golf channel','golf']];
  // Local stations carry these with a number or city ("FOX 5 New York", "Boston ABC").
  var LOCAL=['abc','cbs','fox','nbc','cw'];
  // A network's name followed by one of these is a different channel ("FOX News", "ESPN Deportes").
  var SPINOFF=/ (news|newsnow|business|weather|deportes|sports|sport|soccer|classic|classics|plus|college|university|kids|family|movies|cinema|comedy|action|crime|mystery|drama|reality|life|nature|music|now|extra|alternate) /;
  function networkNames(name){var n=norm(name).trim(),row=NETWORKS.find(function(r){return r.indexOf(n)>=0;});return row||(n?[n]:[]);}
  // A channel's name as playlists write it, without a leading country code or trailing feed words, so "US ESPN HD" is ESPN.
  function plainNames(s){var bare=s;while(/ (hd|fhd|uhd|sd|4k|8k|hevc|h265|raw|backup|1080p|720p|2160p|60fps|50fps) $/.test(bare))bare=bare.replace(/ [a-z0-9]+ $/,' ');var local=bare.replace(/^ (us|usa|uk|ca|can|en) (?=[a-z0-9])/,' ');return local===bare?[bare]:[bare,local];}
  function networkScore(shown,names){
    var best=0;plainNames(shown).forEach(function(s){names.forEach(function(n){
      var key=' '+n+' ',at=s.indexOf(key),local=LOCAL.indexOf(n)>=0;if(s===key){best=60;return;}
      // "USA" and "YES" open too many unrelated names to count as anything but the whole name.
      if(at<0||n==='usa'||n==='yes'||n==='golf'||at>0&&!local)return;var rest=s.slice(at+key.length-1);
      if(SPINOFF.test(rest)||!local&&/^ \d/.test(rest))return;best=Math.max(best,at?20:30);
    });});return best;
  }
  // Ranks live channels for a game and says why each matched: a guide programme naming both teams (guide), then a channel
  // named for both teams (event), then a stream named for one of them (team), then the broadcaster's channel and its local
  // stations (network). Streaming-only broadcasters ("ESPN+") never match a channel.
  function matchChannels(game,channels,programs,options){
    options=options||{};programs=programs||{};var now=options.now||Date.now(),display=options.name||function(x){return x.name;},home=teamKeys(game.home),away=teamKeys(game.away),homeWeak=weakKeys(game.home),awayWeak=weakKeys(game.away),from=game.start-30*60000,until=Math.max(game.start+5*3600000,now);
    var nets=[];game.broadcasts.forEach(function(b){b.split('/').forEach(function(n){if(!/\+\s*$/.test(n)&&norm(n).trim().length>=2)nets.push({label:n.trim(),names:networkNames(n)});});});var out=[];
    // Weak names are only trusted around a "vs" or "@", and the two sides must be different words ("New York @ New York").
    function both(s,context){var h=norm(s);if(mentions(h,home)&&mentions(h,away))return true;if(!VERSUS.test(s)||!marked(game.league,norm(context)))return false;
      var halves=s.split(VERSUS);return halves.slice(1).some(function(half,i){var a=norm(halves[i]),b=norm(half);return mentions(a,homeWeak)&&mentions(b,awayWeak)||mentions(a,awayWeak)&&mentions(b,homeWeak);});}
    // Libraries can hold tens of thousands of channels, so names that mention nothing relevant are skipped before the costlier tidying.
    var hints=homeWeak.concat(awayWeak);nets.forEach(function(n){hints=hints.concat(n.names);});hints=hints.map(function(k){return k.trim();});
    channels.forEach(function(x,index){
      if(x.kind!=='live')return;var raw=norm(x.name);if(!(programs[x.epgId]||[]).length&&!mentions(raw,hints))return;
      var score=0,reason='',network='',label=display(x),shown=norm(label),group=norm(x.group);
      function take(s,why){if(s>score){score=s;reason=why;}}
      (programs[x.epgId]||[]).forEach(function(p){if(p.end>from&&p.start<until&&(both(p.title,p.title+' '+(p.description||'')+' '+x.name)||both(p.title+' '+(p.description||''),'')))take(p.start<=now&&p.end>now?110:100,'guide');});
      if(score<90&&(both(x.name,x.name+' '+x.group)||both(label,x.name+' '+x.group)))take(90,'event');
      if(score<70&&(teamStream(game,game.home,x.name,raw+shown,group)||teamStream(game,game.away,x.name,raw+shown,group)))take(70,'team');
      if(score<60)nets.forEach(function(n){var s=networkScore(shown,n.names);if(s>score){take(s,'network');network=n.label;}});
      if(score)out.push({item:x,score:score,index:index,reason:reason,network:network});
    });
    return out.sort(function(a,b){return b.score-a.score||a.index-b.index;}).slice(0,options.limit||20).map(function(m){return {item:m.item,score:m.score,reason:m.reason,network:m.network};});
  }
  return {LEAGUES:LEAGUES,league:league,scoreboardUrl:scoreboardUrl,parseScoreboard:parseScoreboard,sortGames:sortGames,matchChannels:matchChannels};
});
