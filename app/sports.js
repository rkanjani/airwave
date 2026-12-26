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
  // Undecided sides ("TBD") name nobody. College nicknames ("Tigers") are shared across schools and sports, so colleges go by school.
  function teamKeys(t,college){var keys=[];if(/^tbd$/i.test(t.name))return keys;(college?[t.name,t.short]:[t.name,t.short,t.nickname]).forEach(function(k){k=norm(k);if(k.trim().length>=3&&keys.indexOf(k)<0)keys.push(k);});return keys;}
  function mentions(haystack,keys){return keys.some(function(k){return haystack.indexOf(k)>=0;});}
  // "New Mexico" is not New Mexico State, and "Carolina" is not East Carolina: a school's name must not sit inside a longer one.
  var LONGER_AFTER=/^ (state|st|tech|a m|southern|christian|international|atlantic|gulf coast|central|oh|ohio) /,LONGER_BEFORE=/ (north|northern|south|southern|east|eastern|west|western|central|middle) $/;
  function namesTeam(s,keys,college){return keys.some(function(k){for(var at=s.indexOf(k);at>=0;at=s.indexOf(k,at+1))if(!college||!LONGER_AFTER.test(s.slice(at+k.length-1))&&!LONGER_BEFORE.test(s.slice(0,at+1)))return true;return false;});}
  // Words that place a channel or programme in a league. Weak names (a city, "DAL") and single-team streams need one of these.
  var MARKERS={nfl:['nfl','football'],nba:['nba','basketball'],mlb:['mlb','baseball'],nhl:['nhl','hockey'],wnba:['wnba','basketball'],mls:['mls','soccer'],cfb:['cfb','ncaaf','ncaa','college football','football'],cbb:['cbb','ncaa','ncaab','ncaam','college basketball','basketball'],epl:['epl','premier league','soccer','football'],ucl:['ucl','champions league','uefa','soccer','football']};
  function marked(league,s){return mentions(s,(MARKERS[league]||[]).map(norm));}
  // A channel labelled for another league is never this game, unless it names this league too.
  var LEAGUE_WORDS=['nfl','nba','mlb','nhl','wnba','mls','ncaa','ncaaf','ncaab','ncaam','cfb','cbb','epl','ucl','premier league','champions league','ahl','echl','xfl','ufl','cfl','ufc','la liga','laliga','serie a','bundesliga','ligue 1','g league','summer league'].map(norm);
  function otherLeague(league,name,group){var own=(MARKERS[league]||[]).map(norm);return [name,group].some(function(s,i){return LEAGUE_WORDS.some(function(w){return own.indexOf(w)<0&&s.indexOf(w)>=0;})&&!mentions(i?name+group:s,own);})||/ (g league|summer league) /.test(name);}
  // Event channels are renamed per game, and an old playlist keeps old names. A written date ("Feb 2", "Sat 2 May",
  // "2026-05-02") must fall within about a day and a half of the game; without a year, the nearest one counts.
  var MONTHS='jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
  function wrongDate(name,start){
    var dates=[],year=new Date(start).getUTCFullYear(),m,iso=/\b(20\d\d)-(\d\d)-(\d\d)\b/g,word=new RegExp('\\b(?:('+MONTHS+')[a-z]*\\.? (\\d{1,2})|(\\d{1,2})(?:st|nd|rd|th)? ('+MONTHS+')[a-z]*)\\b(?:,? (20\\d\\d))?','gi');
    while((m=iso.exec(name)))dates.push(Date.UTC(+m[1],+m[2]-1,+m[3],12));
    while((m=word.exec(name))){var month=MONTHS.split('|').indexOf((m[1]||m[4]).toLowerCase()),day=+(m[2]||m[3]);(m[5]?[+m[5]]:[year-1,year,year+1]).forEach(function(y){dates.push(Date.UTC(y,month,day,12));});}
    return dates.length>0&&!dates.some(function(d){return Math.abs(d-start)<=36*3600000;});
  }
  // Playlists use names such as "##### FOX #####" as headings between channels.
  var HEADING=/^\s*([#=*~_\u2022\u2500-\u257f\u2580-\u25ff-])\s*\1/;
  var VERSUS=/@|\s(?:vs?\.?|at|x)\s/i;
  // Beside a "vs" or "@" in text already placed in the league, a city or abbreviation will do ("NFL: DAL @ WSH"), if nothing
  // but a date or time follows it: "Los Angeles Clippers" is not the Lakers. Cities with two teams never count alone.
  var AFTER_NAME=/^ (?:$|\d|(?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|am|pm|et|est|edt|uk|hd|fhd|uhd|live|raw)[a-z]* )/;
  function weakKeys(t){return [t.place,t.abbr].map(norm).filter(function(k){return k.trim().length>=2&&!/^ (tbd|new york|los angeles) $/.test(k);});}
  function endsWith(s,k){return s.slice(-k.length)===k;}
  function sideNamed(half,team,first){return namesTeam(half,team.keys,team.college)||team.weak.some(function(k){return first?endsWith(half,k):half.indexOf(k)===0&&AFTER_NAME.test(half.slice(k.length-1));});}
  // Playlists often carry a stream per team ("NBA: Harbor City Herons"), which names only one side. A channel counts as a
  // team stream when it names the full team, or a shorter team name plus a league word in its name or group, so "Sky
  // Sports" never passes for the Chicago Sky. College nicknames ("Wildcats") are shared, and soccer clubs carry city or
  // everyday names, so those need more. A name pairing the team with anyone else is a different game.
  function teamStream(game,t,raw,shown,group){
    if(VERSUS.test(raw)||/ (cheerleaders|radio|classics?|history|documentary) /.test(shown)||/^tbd$/i.test(t.name))return false;var college=game.league==='cfb'||game.league==='cbb',full=norm(t.name),placed=marked(game.league,shown+group)&&college===/ (ncaa[a-z]?|college|cfb|cbb) /.test(shown+group);
    if(!game.homeFirst&&full.trim().length>=3&&namesTeam(shown,[full],college))return true;
    return placed&&namesTeam(shown,teamKeys(t,college),college);
  }
  // The feed and playlists abbreviate networks differently; each row is one network.
  var NETWORKS=[['fs1','fox sports 1'],['fs2','fox sports 2'],['nfl network','nfl net','nfln'],['nba tv','nbatv'],['mlb network','mlb net','mlbn'],['nhl network','nhl net','nhln'],['usa network','usa net','usa'],['cbs sports network','cbs sports net','cbssn'],['big ten network','big ten net','btn'],['sec network','sec net','secn'],['acc network','acc net','accn'],['espn2','espn 2'],['espnu','espn u'],['espnews','espn news'],['trutv','tru tv'],['prime video','amazon prime video','amazon prime'],['cw','the cw','cw network'],['nbcsn','nbc sports network'],['yes','yes network'],['msgsn','msg sportsnet','msg sports net'],['golf channel','golf']];
  // Local stations carry these with a number or city ("FOX 5 New York", "Boston ABC").
  var LOCAL=['abc','cbs','fox','nbc','cw'];
  // A local station's name followed by one of these is a different channel ("FOX News"); other networks allow only feed words
  // after the name, so "ESPN Deportes" and "Peacock Originals" stay out while "ESPN East" counts.
  var SPINOFF=/ (news|newsnow|business|weather|deportes|sports|sport|soccer|classic|classics|plus|college|university|kids|family|movies|cinema|comedy|action|crime|mystery|drama|reality|life|nature|music|now|extra|alternate|localish|lx|originals?|nation|forever|gold|sn|20 20) /;
  // A three-digit number is a cable position ("MSG Sportsnet 635"), and "alt" may be numbered. Streaming services number their event feeds.
  var FEED=/^( (east|west|us|usa|tv|channel|network|feed|main|alt( \d)?|vip|live|event|\d{3}))* $/;
  var EVENT_FEED=/^( (ppv|\d{1,3}|fhd|uhd|hd|4k|60fps|50fps|us|usa|event|events|only|live))+ $/,STREAMERS=['netflix','peacock','prime video','amazon prime video','amazon prime','paramount'];
  function networkNames(name){var n=norm(name).trim(),row=NETWORKS.find(function(r){return r.indexOf(n)>=0;});return row||(n?[n]:[]);}
  // A channel's name as playlists write it, without a leading country code or trailing feed words, so "US ESPN HD" is ESPN.
  function plainNames(s){var bare=s;while(/ (hd|fhd|uhd|sd|4k|8k|hevc|h265|raw|backup|1080p|720p|2160p|60fps|50fps) $/.test(bare))bare=bare.replace(/ [a-z0-9]+ $/,' ');var local=bare.replace(/^ (us|usa|uk|ca|can|en) (?=[a-z0-9])/,' ');return local===bare?[bare]:[bare,local];}
  function networkScore(shown,names,cities){
    var best=0;plainNames(shown).forEach(function(s){names.forEach(function(n){
      var key=' '+n+' ',at=s.indexOf(key),local=LOCAL.indexOf(n)>=0;if(s===key){best=60;return;}
      // "USA" and "YES" open too many unrelated names to count as anything but the whole name.
      if(at<0||n==='usa'||n==='yes'||n==='golf'||at>0&&!local)return;var rest=s.slice(at+key.length-1);
      if(!local)cities.forEach(function(c){if(rest.indexOf(c)===0)rest=rest.slice(c.length-1);});if(STREAMERS.indexOf(n)>=0&&EVENT_FEED.test(rest)){best=Math.max(best,30);return;}
      if(local?SPINOFF.test(rest):!FEED.test(rest))return;best=Math.max(best,at?20:30);
    });});return best;
  }
  // Ranks live channels for a game and says why each matched: a guide programme naming both teams (guide), then a channel
  // named for both teams (event), then a stream named for one of them (team), then the broadcaster's channel and its local
  // stations (network). Streaming-only broadcasters ("ESPN+") never match a channel.
  // Local stations in either team's city come before those in the largest markets; only a few others are listed.
  function matchChannels(game,channels,programs,options){
    options=options||{};programs=programs||{};var now=options.now||Date.now(),display=options.name||function(x){return x.name;},college=game.league==='cfb'||game.league==='cbb',home=sideOf(game.home),away=sideOf(game.away),from=game.start-30*60000,until=Math.max(game.start+5*3600000,now);
    function sideOf(t){return {keys:teamKeys(t,college),weak:weakKeys(t),college:college};}
    var nets=[];game.broadcasts.forEach(function(b){b.split('/').forEach(function(n){if(!/\+\s*$/.test(n)&&norm(n).trim().length>=2)nets.push({label:n.trim(),names:networkNames(n)});});});var out=[];
    function both(s,context){var h=norm(s);if(namesTeam(h,home.keys,college)&&namesTeam(h,away.keys,college))return true;if(!VERSUS.test(s)||!marked(game.league,norm(context)))return false;
      var halves=s.split(VERSUS).map(norm);return halves.slice(1).some(function(b,i){var a=halves[i];return sideNamed(a,home,true)&&sideNamed(b,away)||sideNamed(a,away,true)&&sideNamed(b,home);});}
    var cities=[game.home.place,game.away.place].map(norm).filter(function(k){return k.trim().length>=3;}),seen=Object.create(null),stations=Object.create(null),others=0,markets=0;
    // Libraries can hold tens of thousands of channels, so names that mention nothing relevant are skipped before the costlier tidying.
    var hints=home.keys.concat(away.keys,home.weak,away.weak);nets.forEach(function(n){hints=hints.concat(n.names);});hints=hints.map(function(k){return k.trim();});
    channels.forEach(function(x,index){
      if(x.kind!=='live')return;var raw=norm(x.name);if(HEADING.test(x.name)||!(programs[x.epgId]||[]).length&&!mentions(raw,hints))return;
      var score=0,reason='',network='',label=display(x),shown=norm(label),group=norm(x.group);
      function take(s,why){if(s>score){score=s;reason=why;}}
      (programs[x.epgId]||[]).forEach(function(p){if(p.end>from&&p.start<until&&(both(p.title,p.title+' '+(p.description||'')+' '+x.name)||both(p.title+' '+(p.description||''),'')))take(p.start<=now&&p.end>now?110:100,'guide');});
      var usable=!/^\W*(?:ended\b|end\s*[|:-])/i.test(x.name)&&!otherLeague(game.league,raw,group)&&!wrongDate(x.name,game.start);
      // A channel listing several games, or a Spanish feed, comes after the game's own channel.
      if(usable&&score<90&&(both(x.name,x.name+' '+x.group)||both(label,x.name+' '+x.group)))take(90-(x.name.split(/\s(?:vs?\.?|at)\s/i).length>2||/[•;,]/.test(x.name)&&x.name.split(VERSUS).length>2?6:0)-(/\((?:esp|spa|spanish)\)/i.test(x.name)?3:0),'event');
      if(usable&&score<70&&(teamStream(game,game.home,x.name,raw+shown,group)||teamStream(game,game.away,x.name,raw+shown,group)))take(70,'team');
      if(score<60)nets.forEach(function(n){var s=networkScore(shown,n.names,cities);if(s>score){if(s<60&&n.names.some(function(k){return LOCAL.indexOf(k)>=0;})&&mentions(shown,cities))s=50;else if(s<60&&/ (new york|los angeles) /.test(shown))s=40;take(s,'network');network=n.label;}});
      if(score)out.push({item:x,score:score,index:index,reason:reason,network:network});
    });
    return out.sort(function(a,b){return b.score-a.score||a.index-b.index;}).filter(function(m){var key=m.item.name+'\n'+m.item.group;if(seen[key])return false;seen[key]=true;
      // Local stations repeat as backup feeds under one call sign (KNBC, WNYW); two of each are enough.
      var sign=m.score<60&&(/\b[KW][A-Z]{2,3}\b/.exec(m.item.name)||[])[0];if(sign&&(stations[sign]=(stations[sign]||0)+1)>2)return false;return m.score>=50||(m.score>=40?++markets<=4:++others<=5);}).slice(0,options.limit||20).map(function(m){return {item:m.item,score:m.score,reason:m.reason,network:m.network};});
  }
  return {LEAGUES:LEAGUES,league:league,scoreboardUrl:scoreboardUrl,parseScoreboard:parseScoreboard,sortGames:sortGames,matchChannels:matchChannels};
});
