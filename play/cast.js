// Blokvane's Cast receiver: this page on a Chromecast or Google TV is the game screen (the same game as play/index.html).
// A phone that cast it asks for the game's link and joins by itself. Google's Cast receiver script runs the TV side.
// It is also where a pet or baby monitor's camera shows on a TV (see showMonitor below).
// Written the old way on purpose, like the rest of what a TV reads.
(function () {
  if (!window.cast || !cast.framework) return;
  var NS = 'urn:x-cast:com.blokvane.play';
  var ctx = cast.framework.CastReceiverContext.getInstance();
  // Blokvane Monitor on this TV ("Show on a TV" on a phone that watches a camera): the phone says which camera, and this
  // screen shows Monitor's own page for a TV over everything else (go/monitor.html?tv=1). That page watches the camera
  // by itself, like any other device, so the phone stays free. The camera's code is only ever part of the address
  // after the #, which no server sees.
  var mon = null;
  function showMonitor(d) {
    var w = typeof d.w === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(d.w) ? d.w : '';
    var l = typeof d.l === 'string' && /^[a-z]{2}$/.test(d.l) ? d.l : 'en';
    if (!w) return false;
    var src = '../go/monitor.html?tv=1&l=' + l + '#w.' + w;
    if (mon && mon.getAttribute('data-w') === w) return true;
    hideMonitor();
    mon = document.createElement('iframe');
    mon.setAttribute('data-w', w);
    mon.setAttribute('allow', 'autoplay; fullscreen');
    mon.setAttribute('title', 'Blokvane Monitor');
    mon.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;border:0;z-index:2147483000;background:#05070f';
    mon.src = src;
    document.body.appendChild(mon);
    // (the game screen underneath waits, unseen and silent)
    var st = document.getElementById('stage');
    if (st) st.style.visibility = 'hidden';
    try { var a = document.querySelectorAll('audio,video'); for (var i = 0; i < a.length; i++) { try { a[i].pause(); } catch (e) {} } } catch (e) {}
    return true;
  }
  function hideMonitor() {
    if (!mon) return;
    try { mon.src = 'about:blank'; mon.parentNode.removeChild(mon); } catch (e) {}
    mon = null;
    var st = document.getElementById('stage');
    if (st) st.style.visibility = '';
  }
  window.bvCastMonitor = { show: showMonitor, hide: hideMonitor, on: function () { return !!mon; } };
  ctx.addCustomMessageListener(NS, function (ev) {
    var d = ev && ev.data;
    if (!d) return;
    if (d.k === 'mon') {
      if (d.off) { hideMonitor(); ctx.sendCustomMessage(NS, ev.senderId, { k: 'mon', ok: 1, off: 1 }); return; }
      if (showMonitor(d)) ctx.sendCustomMessage(NS, ev.senderId, { k: 'mon', ok: 1 });
      return;
    }
    if (d.k !== 'link?') return;
    var link = typeof window.bvJoinLink === 'function' ? window.bvJoinLink() : '';
    if (link) ctx.sendCustomMessage(NS, ev.senderId, { k: 'link', link: link });
  });
  // (the phone that showed a camera here left, and nobody else is connected: the camera's picture goes with it)
  try {
    ctx.addEventListener(cast.framework.system.EventType.SENDER_DISCONNECTED, function () { try { if (mon && !ctx.getSenders().length) hideMonitor(); } catch (e) {} });
  } catch (e) {}
  var o = new cast.framework.CastReceiverOptions();
  // (a party game runs for a long time with nothing playing in Cast's own sense: the TV keeps it open)
  o.disableIdleTimeout = true;
  o.customNamespaces = {};
  o.customNamespaces[NS] = cast.framework.system.MessageType.JSON;
  ctx.start(o);
})();
