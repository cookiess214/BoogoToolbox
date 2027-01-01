// 内嵌 starnook.ccslemon.com/fitting 的 3D 视图时注入的精简样式与同步桥
// 仅隐藏原站右侧控件面板（改由软件自绘右栏），保留原站完整 WebGL 3D 角色与自带视角/操作胶囊
const EMBED_HEAD = `<style>
html,body,#root{width:100%;height:100%;margin:0;padding:0;overflow:hidden}
.fit{grid-template-columns:minmax(0,1fr)!important;grid-template-rows:minmax(0,1fr)!important;width:100%;height:100%!important}
.fit-stage{height:100%!important}
.fit-panel{display:none!important}
.fit-bar .side-logo{display:none!important}
</style>
<script>
(function(){
  function findTab(label){
    if(!label) return null;
    var btns=document.querySelectorAll('.fit-tabs button');
    for(var i=0;i<btns.length;i++){
      var t=(btns[i].textContent||'').trim();
      if(t===label||t.indexOf(label)>=0) return btns[i];
    }
    return null;
  }
  function afterTab(label, fn){
    var tab=findTab(label);
    if(!tab){ fn(); return; }
    if(!tab.classList.contains('on')) tab.click();
    setTimeout(fn, 60);
  }
  function selectItem(id, label){
    afterTab(label, function(){
      var tile=document.querySelector('.fit-tile[data-id="'+String(id).replace(/[^0-9a-zA-Z_-]/g,'')+'"]');
      if(tile && !tile.classList.contains('on')) tile.click();
    });
  }
  function clearVisible(){
    document.querySelectorAll('.fit-tile.on').forEach(function(b){ b.click(); });
  }
  window.addEventListener('message', function(e){
    var d=e && e.data;
    if(!d || d.type!=='xbgd-fitting') return;
    if(d.action==='select') selectItem(d.id, d.tab);
    else if(d.action==='clear') clearVisible();
    else if(d.action==='look' && Array.isArray(d.ids)){
      var set={}; d.ids.forEach(function(x){ set[String(x)]=1; });
      clearVisible();
    }
  });
  window.parent && window.parent.postMessage({type:'xbgd-fitting-ready'}, '*');
})();
</script>`;

function injectEmbedHead(html) {
  const s = String(html || '');
  // 本地独立端口反代的根路径即上游站点根路径，无需重写资源 URL
  const out = s.replace(/<head([^>]*)>/i, `<head$1>${EMBED_HEAD}`);
  return /<head/i.test(s) ? out : EMBED_HEAD + s;
}

module.exports = { EMBED_HEAD, injectEmbedHead };
