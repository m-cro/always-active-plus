const toast = document.getElementById('toast');

const notify = (message, timeout = 1000) => {
  toast.textContent = message;
  clearTimeout(notify.id);
  notify.id = setTimeout(() => toast.textContent = '', timeout);
};

const updateHostMode = allSites => {
  document.getElementById('host-mode-description').textContent = allSites ?
    'The extension is active everywhere except on the hostnames listed below.' :
    'The extension is inactive by default and only active on the hostnames listed below.';
  document.getElementById('hosts').placeholder = allSites ?
    'Excluded hostnames, separated by commas. Example:\n\nexample.com, *.example.com, www.example.com' :
    'Included hostnames, separated by commas. Example:\n\nexample.com, *.example.com, www.example.com';
};

const mouseValue = (value, max = 2) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  // Values above the new range are legacy percentages from the old sliders.
  return Math.max(0, Math.min(max, numeric > 2 ? numeric / 100 : numeric));
};

for (const id of ['mouseHumanize', 'mouseInterpolation', 'mouseStartSmoothness', 'mouseStopSmoothness']) {
  const slider = document.getElementById(id);
  const output = document.getElementById(id + 'Value');
  const save = () => {
    if (document.getElementById('autoSave').checked !== false) {
      chrome.storage.local.set({[id]: Number(slider.value) * (id === 'mouseHumanize' ? 100 : 1)});
    }
  };
  slider.addEventListener('input', () => {
    output.value = slider.value;
    clearTimeout(slider.saveTimer);
    slider.saveTimer = setTimeout(save, 120);
  });
  slider.addEventListener('change', () => {
    clearTimeout(slider.saveTimer);
    save();
  });
  output.value = slider.value;
}

document.getElementById('allSites').addEventListener('change', e => updateHostMode(e.target.checked));

chrome.storage.local.get({
  'autoSave': true,
  'allSites': true,
  'visibilityState': true,
  'hidden': true,
  'blur': true,
  'focus': true,
  'redirect': true,
  'visibility': true,
  'pointercapture': true,
  'fullscreen': false,
  'badge': true,
  'mouseleave': true,
  'mouseout': true,
  'keyboard': true,
  'blockedKeys': ['AltLeft', 'MetaLeft', 'Meta+Shift', 'Shift@Alt', 'Shift@Alt+Shift', 'Shift@none', 'Shift@Meta'],
  'blockedKeyStates': [],
  'mouseHumanize': 50,
  'mouseInterpolation': 0.35,
  'mouseStartSmoothness': 0.3,
  'mouseStopSmoothness': 0.3,
  'log': false,
  'policies': null,
  'hosts': []
}, prefs => {
  document.getElementById('autoSave').checked = prefs.autoSave;
  if (Array.isArray(prefs.blockedKeyStates) && prefs.blockedKeyStates.length) {
    prefs.blockedKeys = [...new Set([...prefs.blockedKeys, ...prefs.blockedKeyStates.map(rule =>
      `${encodeURIComponent(rule.key)}@${(rule.modifiers || []).join('+') || 'none'}`)])];
    chrome.storage.local.set({blockedKeys: prefs.blockedKeys, blockedKeyStates: []});
  }
  const legacyAllSites = !prefs.allSites && prefs.hosts.includes('*');
  const allSites = prefs.allSites || legacyAllSites;
  document.getElementById('allSites').checked = allSites;
  document.getElementById('visibilityState').checked = prefs.visibilityState;
  document.getElementById('hidden').checked = prefs.hidden;
  document.getElementById('focus').checked = prefs.focus;
  document.getElementById('redirect').checked = prefs.redirect;
  document.getElementById('visibility').checked = prefs.visibility;
  document.getElementById('pointercapture').checked = prefs.pointercapture;
  document.getElementById('fullscreen').checked = prefs.fullscreen;
  document.getElementById('badge').checked = prefs.badge;
  document.getElementById('blur').checked = prefs.blur;
  document.getElementById('mouseleave').checked = prefs.mouseleave;
  document.getElementById('mouseout').checked = prefs.mouseout;
  document.getElementById('keyboard').checked = prefs.keyboard;
  document.getElementById('blockedKeys').value = (Array.isArray(prefs.blockedKeys) ? prefs.blockedKeys : []).join(', ');
  for (const id of ['mouseHumanize', 'mouseInterpolation', 'mouseStartSmoothness', 'mouseStopSmoothness']) {
    const slider = document.getElementById(id);
    slider.value = id === 'mouseHumanize' ?
      Math.max(0, Math.min(1, Number(prefs[id]) / 100 || 0)) :
      mouseValue(prefs[id], id === 'mouseInterpolation' ? 1 : 2);
    document.getElementById(id + 'Value').value = slider.value;
  }
  document.getElementById('log').checked = prefs.log;
  document.getElementById('policies').value = prefs.policies ? JSON.stringify(prefs.policies, null, '  ') : '';
  document.getElementById('hosts').value = legacyAllSites ? '' :
    prefs.hosts.filter(host => host !== '*').join(', ');
  updateHostMode(allSites);

  if (typeof navigation === 'undefined') {
    document.getElementById('redirect').checked = false;
    document.getElementById('redirect-container').classList.add('disabled');
  }
});


const saveOptions = async () => {
  const prefs = {
    'autoSave': document.getElementById('autoSave').checked,
    'allSites': document.getElementById('allSites').checked,
    'visibilityState': document.getElementById('visibilityState').checked,
    'hidden': document.getElementById('hidden').checked,
    'blur': document.getElementById('blur').checked,
    'mouseleave': document.getElementById('mouseleave').checked,
    'mouseout': document.getElementById('mouseout').checked,
    'keyboard': document.getElementById('keyboard').checked,
    'blockedKeys': [...new Set(document.getElementById('blockedKeys').value
      .split(/[\n,]+/)
      .map(key => key.trim())
      .filter(Boolean))],
    'mouseHumanize': Number(document.getElementById('mouseHumanize').value) * 100,
    'mouseInterpolation': Number(document.getElementById('mouseInterpolation').value),
    'mouseStartSmoothness': Number(document.getElementById('mouseStartSmoothness').value),
    'mouseStopSmoothness': Number(document.getElementById('mouseStopSmoothness').value),
    'visibility': document.getElementById('visibility').checked,
    'pointercapture': document.getElementById('pointercapture').checked,
    'fullscreen': document.getElementById('fullscreen').checked,
    'badge': document.getElementById('badge').checked,
    'focus': document.getElementById('focus').checked,
    'redirect': document.getElementById('redirect').checked,
    'log': document.getElementById('log').checked
  };

  let policies = null;
  if (document.getElementById('policies').value) {
    try {
      policies = JSON.parse(document.getElementById('policies').value);
      document.getElementById('policies').value = JSON.stringify(policies, null, '  ');
    }
    catch (e) {
      console.error(e);
      return notify('Policies Error: ' + e.message);
    }
  }
  prefs.policies = policies;

  const hosts = [];
  for (const h of document.getElementById('hosts').value.split(/\s*,\s*/)) {
    if (!h) {
      continue;
    }
    const msg = await chrome.runtime.sendMessage({
      method: 'validate',
      hosts: [h]
    });
    if (!msg) {
      hosts.push(h);
    }
    else {
      console.info('Host is not valid', h, msg);
      notify(h + ': ' + msg);
    }
  }
  // test all
  const msg = await chrome.runtime.sendMessage({
    method: 'validate',
    hosts
  });
  if (msg) {
    notify(msg);
  }
  else {
    prefs.hosts = hosts;
    document.getElementById('hosts').value = hosts.join(', ');
    await chrome.storage.local.set(prefs);
    notify('Options saved');
  }
};

let autoSaveTimer;
document.getElementById('save').addEventListener('click', () => {
  clearTimeout(autoSaveTimer);
  saveOptions();
});
document.getElementById('autoSave').addEventListener('change', async event => {
  clearTimeout(autoSaveTimer);
  await chrome.storage.local.set({autoSave: event.target.checked});
  if (event.target.checked) await saveOptions();
});
const autoSaveFields = new Set(['allSites', 'blur', 'focus', 'visibility', 'mouseleave',
  'mouseout', 'keyboard', 'pointercapture', 'fullscreen', 'badge', 'redirect', 'log', 'blockedKeys', 'hosts', 'policies']);
const scheduleAutoSave = event => {
  if (!autoSaveFields.has(event.target.id) || !document.getElementById('autoSave').checked) return;
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(saveOptions, 400);
};
document.addEventListener('input', scheduleAutoSave);
document.addEventListener('change', scheduleAutoSave);

// reset: a second activation within a few seconds confirms it. Counting clicks
// via event.detail does not work for keyboard users (detail is 0 for Enter/Space).
let resetArmedAt = 0;
document.getElementById('reset').addEventListener('click', () => {
  if (Date.now() - resetArmedAt > 3000) {
    resetArmedAt = Date.now();
    notify('Activate Factory Reset again to confirm.', 3000);
  }
  else {
    localStorage.clear();
    chrome.storage.local.clear(() => {
      chrome.runtime.reload();
      window.close();
    });
  }
});

// support
document.getElementById('support').addEventListener('click', () => chrome.tabs.create({
  url: chrome.runtime.getManifest().homepage_url
}));

// report
document.getElementById('report').addEventListener('click', () => chrome.tabs.create({
  url: chrome.runtime.getManifest().homepage_url + '/issues/new'
}));

// test
document.getElementById('test').addEventListener('click', () => chrome.tabs.create({
  url: chrome.runtime.getURL('data/test/index.html')
}));

// links
const links = window.links = (d = document) => {
  for (const a of [...d.querySelectorAll('[data-href]')]) {
    if (a.hasAttribute('href') === false) {
      a.href = chrome.runtime.getManifest().homepage_url + '#' + a.dataset.href;
    }
  }
};
document.addEventListener('DOMContentLoaded', () => links());
