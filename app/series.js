(function(root,factory){var api=factory(typeof module==='object'?require('./core.js'):root.AirwaveCore);if(typeof module==='object')module.exports=api;else root.AirwaveSeries=api;})(this,function(C){
  'use strict';
  // TV shows without a screen. They come from two places: episodes listed in a playlist, grouped by show, and the catalog of a
  // provider that serves /movie/<user>/<pass>/<id>, which lists its shows, and one show's episodes, at player_api.php on the
  // same host. A show is {id, name, clean, kind:'show', group, logo, year, versions}. An episode is an ordinary movie item with show (the
  // show's id), showName, season, number and episodeTitle, so it plays, resumes and casts like one.
  var LINK=/^(https?:\/\/[^/?#]+)\/(?:(?:live|movie|series)\/)?([^/?#]+)\/([^/?#]+)\/\d+(?:\.\w+)?(?:[?#]|$)/i;
  function text(v,max){return typeof v==='string'||typeof v==='number'?String(v).trim().slice(0,max||300):'';}
  function whole(v){var n=parseInt(v,10);return n>=0&&n<100000?n:0;}
  function yearOf(){for(var i=0;i<arguments.length;i++){var m=/(?:^|\D)(19\d\d|20\d\d)(?:\D|$)/.exec(text(arguments[i]));if(m)return m[1];}return '';}
  // The accounts behind a library's links, those with movies first: they are likelier to have shows too.
  function accounts(items){
    var found=new Map();items.forEach(function(x){var url=x.url||'',id=url.lastIndexOf('/'),key=id>0?url.slice(0,id):'';if(!key)return;var a=found.get(key);if(a===undefined){var m=LINK.exec(url);a=m?{host:m[1],user:m[2],pass:m[3],films:0}:null;found.set(key,a);}if(a&&x.kind==='movie')a.films++;});
    var seen=new Set();return Array.from(found.values()).filter(Boolean).sort(function(a,b){return b.films-a.films;}).filter(function(a){var k=[a.host,a.user,a.pass].join('\n');if(seen.has(k))return false;seen.add(k);return true;}).slice(0,6);
  }
  function api(a,action){return a.host+'/player_api.php?username='+a.user+'&password='+a.pass+'&action='+action;}
  function categoriesUrl(a){return api(a,'get_series_categories');}
  function listUrl(a){return api(a,'get_series');}
  function infoUrl(a,id){return api(a,'get_series_info')+'&series_id='+encodeURIComponent(id);}
  // One entry per series the provider lists. Providers lead names with a service or language code ("NF - Name (2020) (US)");
  // a code counts as one only when several series share it, so a title such as "FBI - Origins" stays whole.
  var CODE=/^((?:4K-)?[A-Z0-9+]{1,4}(?:-[A-Z0-9+]{2,4})?)\s+-\s+(?=\S)/;
  function parseShows(body,categories,account){
    var names=Object.create(null),codes=Object.create(null),host=C.hash(account.host),seen=new Set();(Array.isArray(categories)?categories:[]).forEach(function(c){if(c)names[c.category_id]=text(c.category_name);});
    var list=(Array.isArray(body)?body:[]).slice(0,60000).filter(function(s){var id=s&&text(s.series_id,20);if(!/^\d+$/.test(id||'')||!text(s.name||s.title)||seen.has(id))return false;seen.add(id);var m=CODE.exec(text(s.name||s.title));if(m)codes[m[1]]=(codes[m[1]]||0)+1;return true;});
    return list.map(function(s){
      var name=text(s.name||s.title),m=CODE.exec(name),tag=m&&(codes[m[1]]>=5||/^4K-/.test(m[1]))?m[1]:'',id=text(s.series_id,20),clean=(tag?name.slice(m[0].length):name).replace(/\s*\([A-Z]{2}\)\s*$/,''),tmdb=/^[1-9]\d*$/.test(text(s.tmdb,20))?text(s.tmdb,20):'',year=yearOf((/\((\d{4})\)\s*$/.exec(clean)||[])[1],s.year,s.releaseDate,s.release_date);
      clean=clean.replace(/\s*\(\d{4}\)\s*$/,'')||name;
      return {uid:host+'-'+id,id:'show-'+(tmdb?'t'+tmdb:host+'-'+id),key:tmdb||clean.toLowerCase()+'\n'+year,name:name,clean:clean,group:names[s.category_id]||'',logo:C.httpUrl(text(s.cover,2000)),year:year,version:{series:id,tag:tag,group:names[s.category_id]||''}};
    });
  }
  // Codes that name a language. Versions in a language other than the viewer's come after the rest.
  var FOREIGN=/^(?:AR|DE|ES|FR|GR|HI|IT|NL|PL|PT|RO|RU|SE|TR|IN-[A-Z]{2})$/;
  // The same show listed several times (another service, 4K, another language) becomes one show with versions to choose from.
  function merge(entries,language){
    var by=new Map(),seen=new Set(),mine=String(language||'').slice(0,2).toUpperCase();entries.forEach(function(e){if(seen.has(e.uid))return;seen.add(e.uid);var s=by.get(e.key);if(!s)by.set(e.key,[e]);else s.push(e);});
    return Array.from(by.values()).map(function(list){
      list=list.map(function(e,i){e.version.foreign=FOREIGN.test(e.version.tag)&&e.version.tag!==mine;return {e:e,i:i,late:e.version.foreign?1:0};}).sort(function(a,b){return a.late-b.late||a.i-b.i;}).map(function(o){return o.e;});
      var first=list[0];return {id:first.id,name:first.name,clean:first.clean,kind:'show',group:first.group,logo:first.logo,year:first.year,versions:list.map(function(e){return e.version;})};
    });
  }
  function inGroup(shows,group){return !group||group==='All'?shows:shows.filter(function(s){return s.versions.some(function(v){return v.group===group;});});}
  // "Show - S01E02 - Title", "Show S1 E2" and the title alone all name the same episode; what is left is its own title, if any.
  var MARK=/^(.*?)[\s._\-–|:(\[]*\bS(\d{1,3})[\s._-]*E(\d{1,4})\b[\s._\-–|:)\]]*(.*)$/i;
  function episodeTitle(raw,showName){
    var s=text(raw),m=MARK.exec(s);if(m)s=m[4];else if(showName&&s.toLowerCase().indexOf(showName.toLowerCase())===0)s=s.slice(showName.length).replace(/^[\s\-–|:]+/,'');
    return /^(?:episode\s*)?\d*$/i.test(s)?'':s;
  }
  // The reply names no show, so describe() adds what an episode takes from the show it is opened from.
  function parseEpisodes(body,account){
    var lists=body&&body.episodes,info=body&&body.info||{},all=[],host=C.hash(account.host),seen=new Set();if(Array.isArray(info))info={};
    Object.keys(lists&&typeof lists==='object'?lists:{}).forEach(function(key){[].concat(lists[key]||[]).forEach(function(e){
      var id=e&&text(e.id,20),about=e&&e.info&&!Array.isArray(e.info)?e.info:{},ext=/^\w{2,5}$/.test(e&&e.container_extension||'')?e.container_extension:'mp4';if(!/^\d+$/.test(id||'')||seen.has(id))return;seen.add(id);
      all.push({id:'episode-'+host+'-'+id,name:text(e.title),kind:'movie',url:account.host+'/series/'+account.user+'/'+account.pass+'/'+id+'.'+ext,logo:C.httpUrl(text(about.movie_image||about.cover_big,2000)),
        season:whole(e.season!=null&&e.season!==''?e.season:Array.isArray(lists)?1:key),number:whole(e.episode_num),seconds:whole(about.duration_secs)});
    });});
    return {plot:text(info.plot,1200),genre:text(info.genre,120),episodes:inOrder(all)};
  }
  function describe(found,show,group){
    var name=show.clean||show.name;return Object.assign({},found,{episodes:found.episodes.map(function(e){return Object.assign({},e,{name:e.name||name,group:group||show.group,show:show.id,showName:name,episodeTitle:episodeTitle(e.name,name)});})});
  }
  function inOrder(list){return list.map(function(x,i){return {x:x,i:i};}).sort(function(a,b){return (a.x.season||1e6)-(b.x.season||1e6)||a.x.number-b.x.number||a.i-b.i;}).map(function(o){return o.x;});}
  // Playlist entries named with a season and episode become shows. The entries themselves are marked, in memory only, so
  // Movies can leave them out. Shows with the same name in different groups (languages, qualities) stay apart.
  function group(items){
    var shows=new Map();items.forEach(function(x){
      if(x.kind!=='movie'||x.show)return;var m=MARK.exec(x.name||''),name=m&&m[1].trim();if(!name)return;
      var key=name.toLowerCase()+'\n'+(x.group||''),show=shows.get(key);if(!show){show={id:'show-'+C.hash(key),name:name,kind:'show',group:x.group||'',logo:x.logo||'',year:yearOf((/[(\[](\d{4})[)\]]/.exec(name)||[])[1]),versions:[{tag:'',group:x.group||'',episodes:[]}]};shows.set(key,show);}
      x.show=show.id;x.showName=name;x.season=whole(m[2]);x.number=whole(m[3]);x.episodeTitle=episodeTitle(x.name,name);show.versions[0].episodes.push(x);
    });
    var list=Array.from(shows.values());list.forEach(function(s){s.versions[0].episodes=inOrder(s.versions[0].episodes);});return list;
  }
  function seasons(episodes){var out=[];episodes.forEach(function(e){if(out.indexOf(e.season)<0)out.push(e.season);});return out;}
  // The version to open first: the one with the most episodes, since some copies hold only a few seasons. found has one entry
  // per version, null where it did not load. Versions in another language count only when there is nothing else.
  function fullest(versions,found){
    var best=-1;[false,true].forEach(function(foreign){if(best>=0)return;versions.forEach(function(v,i){if(!!v.foreign===foreign&&found[i]&&found[i].episodes.length&&(best<0||found[i].episodes.length>found[best].episodes.length))best=i;});});return Math.max(0,best);
  }
  function watched(h){return !!h&&(!!h.done||h.duration>0&&h.time>=h.duration*.95);}
  // Where to carry on: the episode watched last, or the one after it once that is finished. Null after the final episode.
  // Another version of the show has other IDs, so its episodes are found by season and number.
  function latest(history,show){var best=null;Object.keys(history).forEach(function(id){var h=history[id];if(h&&h.show===show&&(!best||h.updated>best.updated))best={id:id,updated:h.updated,season:h.season,number:h.number,version:h.version,entry:h};});return best;}
  function upNext(episodes,history,show){
    var h=latest(history,show);if(!h)return episodes[0]||null;
    var at=episodes.findIndex(function(e){return e.id===h.id;});if(at<0)at=episodes.findIndex(function(e){return e.season===h.season&&e.number===h.number;});
    if(at<0)return episodes[0]||null;return watched(h.entry)?episodes[at+1]||null:episodes[at];
  }
  // The latest entry per show in the viewing history, most recent first. A finished final episode ends the show.
  function continuing(history){
    var by=new Map();Object.keys(history).forEach(function(id){var h=history[id];if(!h||!h.show)return;var was=by.get(h.show);if(!was||h.updated>was.updated)by.set(h.show,h);});
    return Array.from(by.values()).filter(function(h){return !(h.last&&watched(h));}).sort(function(a,b){return b.updated-a.updated;});
  }
  return {accounts:accounts,categoriesUrl:categoriesUrl,listUrl:listUrl,infoUrl:infoUrl,parseShows:parseShows,merge:merge,inGroup:inGroup,latest:latest,parseEpisodes:parseEpisodes,describe:describe,episodeTitle:episodeTitle,group:group,seasons:seasons,fullest:fullest,watched:watched,upNext:upNext,continuing:continuing};
});
