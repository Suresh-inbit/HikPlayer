'use strict';

// One independent status check across all views. Never cancel a video request.
(function () {
  const badges = document.querySelectorAll('.network');
  let host, pending, deadline, next = 0;
  function display(state,text) {
    for (const badge of badges) {
      badge.dataset.state = state;
      badge.textContent = text;
    }
  }
  function currentHost() {
    return mode === 'setup' ? el('host').value.trim() : login && login.host;
  }
  function check() {
    const address = document.hidden ? '' : currentHost();
    if (host !== address) {
      host = address;
      next = 0;
      clearTimeout(deadline);
      if (pending) pending.cancel();
      pending = null;
      display('waiting',host ? 'Checking DVR…' : 'Enter DVR IP');
    }
    if (!host || pending || Date.now() < next) return;
    function finish(result) {
      if (host !== address || pending !== task) return;
      clearTimeout(deadline);
      pending = null;
      next = Date.now() + (result === true ? 15000 : 5000);
      if (result === true) display('online','Connected');
      else if (result === false) display('offline','Disconnected');
      else display('waiting','Check DVR address or service');
    }
    const task = webOS.service.request(service,{
      method:'reachability',parameters:{host},
      onSuccess:reply=>finish(reply.reachable),
      onFailure:()=>finish(null)
    });
    pending = task;
    deadline = setTimeout(()=>{ finish(null); task.cancel(); },6000);
  }
  document.addEventListener('visibilitychange',check);
  window.addEventListener('online',()=>{next=0;check();});
  window.addEventListener('offline',()=>{next=0;check();});
  setInterval(check,1000);
  check();
})();
