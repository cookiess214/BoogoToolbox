// 界面风格预加载：在首帧渲染前给 <html> 打上 data-ui-style，避免切换「游戏风格」时闪烁
// 设置项保存在 localStorage 的 xbgd-toolbox-shop-prefs-v1（uiStyle: 'classic' | 'game'）
(function () {
  try {
    var prefs = JSON.parse(localStorage.getItem('xbgd-toolbox-shop-prefs-v1') || '{}');
    document.documentElement.dataset.uiStyle = prefs && prefs.uiStyle === 'game' ? 'game' : 'classic';
  } catch (e) {
    document.documentElement.dataset.uiStyle = 'classic';
  }
})();
