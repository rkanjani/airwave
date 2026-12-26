const crypto=require('node:crypto'),Series=require('../app/series.js');
const TTL=6*3600000;
// The provider's TV shows for the relay. The page gets opaque paths only: account links stay here, and artwork and episodes are
// registered like the library's own. fetchJSON(url,max) resolves to parsed JSON; library is makeLibrary's result.
function makeShows({items,library,fetchJSON,now=Date.now}){
  const accounts=Series.accounts(items),paths=new Map(),known=new Map();let kept=null,at=0,loading=null;
  async function load(){
    const list=[];let failed=0;
    for(const account of accounts){try{
      const categories=await fetchJSON(Series.categoriesUrl(account),4*1024*1024).catch(()=>[]),body=await fetchJSON(Series.listUrl(account),64*1024*1024);
      for(const entry of Series.parseShows(body,categories,account)){
        let path=known.get(entry.uid);if(!path){path='/api/shows/'+crypto.randomBytes(18).toString('hex')+'.json';known.set(entry.uid,path);paths.set(path,{account,series:entry.version.series});}
        list.push({...entry,logo:library.keep(entry.logo,'image'),version:{tag:entry.version.tag,group:entry.version.group,path}});}
    }catch(e){failed++;}}
    if(failed&&!list.length)throw new Error('The provider did not list its shows.');
    return list;
  }
  function list(){
    if(kept&&now()-at<TTL)return Promise.resolve(kept);
    if(!loading)loading=load().then(found=>{kept=found;at=now();return found;}).finally(()=>{loading=null;});
    return loading;
  }
  // One show's reply as the provider sent it, cut down to what the page shows. The page adds the show's own name and ID.
  async function episodes(path){
    const entry=paths.get(path);if(!entry)return null;
    const found=Series.parseEpisodes(await fetchJSON(Series.infoUrl(entry.account,entry.series),16*1024*1024),entry.account);
    return {...found,episodes:found.episodes.map(x=>({...x,url:library.keep(x.url,'media'),logo:library.keep(x.logo,'image')}))};
  }
  return {available:accounts.length>0,list,episodes};
}
module.exports={makeShows};
