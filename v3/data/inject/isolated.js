(() => {
/* Tests:
  http://www2.stat.duke.edu/~cc248/jsphylosvg/js/yui/tests/event/tests/manual/window-focus-test.html
  https://page-visibility.vercel.app/
  https://codepen.io/calebnance/full/nXPaKN
  https://cdpn.io/tobiasdev/fullpage/oGewQR?anon=true&view=
  https://oncode-frontend.github.io/tab_detector/
*/

// This script can be injected into an already-open document when the user
// changes a site rule. Keep its storage listener and event bridge singular.
if (self.PROTECTED === true) {
  return;
}
self.PROTECTED = true;

let port = document.getElementById('lwys-ctv-port');
if (!port) {
  port = document.createElement('span');
  port.id = 'lwys-ctv-port';
  document.documentElement.append(port);
}
port.dataset.hidden = document.hidden;
port.dataset.enabled = true;

port.addEventListener('state', () => {
  port.dataset.hidden = document.hidden;
});

const update = () => chrome.storage.local.get({
  'enabled': true,
  'blur': true,
  'focus': true,
  'redirect': true,
  'mouseleave': true,
  'mouseout': true,
  'keyboard': true,
  'blockedKeys': ['AltLeft', 'MetaLeft', 'Meta+Shift', 'Shift@Alt', 'Shift@Alt+Shift', 'Shift@none', 'Shift@Meta'],
  'blockedKeyStates': [],
  'blockedEvents': [],
  'mouseHumanize': 50,
  'mouseInterpolation': 0.35,
  'mouseStartSmoothness': 0.3,
  'mouseStopSmoothness': 0.3,
  'visibility': true,
  'pointercapture': true,
  'fullscreen': false,
  'allSites': true,
  'hosts': [],
  'policies': null
}, prefs => {
  let hostname = location.hostname;
  try {
    hostname = parent.location.hostname;
  }
  catch (e) {}

  prefs.policies = prefs.policies ?? {};
  const policy = prefs.policies[hostname] || [];

  const legacyAllSites = !prefs.allSites && prefs.hosts.includes('*');
  const allSites = prefs.allSites || legacyAllSites;
  const hosts = legacyAllSites ? [] : prefs.hosts.filter(host => host !== '*');
  const matches = rule => {
    if (rule.startsWith('*.')) {
      const suffix = rule.slice(2);
      return hostname === suffix || hostname.endsWith('.' + suffix);
    }
    return hostname === rule;
  };
  const listed = hosts.some(matches);
  port.dataset.enabled = prefs.enabled && (allSites ? !listed : listed);
  port.dataset.blur = policy.includes('blur') ? false : prefs.blur;
  port.dataset.focus = policy.includes('focus') ? false : prefs.focus;
  port.dataset.redirect = policy.includes('redirect') ? false : prefs.redirect;
  port.dataset.mouseleave = policy.includes('mouseleave') ? false : prefs.mouseleave;
  port.dataset.mouseout = policy.includes('mouseout') ? false : prefs.mouseout;
  port.dataset.keyboard = policy.includes('keyboard') ? false : prefs.keyboard;
  port.dataset.blockedKeys = (Array.isArray(prefs.blockedKeys) ? prefs.blockedKeys : [])
    .map(key => String(key).trim().toLowerCase())
    .filter(Boolean)
    .join('\n');
  port.dataset.blockedEvents = JSON.stringify(Array.isArray(prefs.blockedEvents) ? prefs.blockedEvents : []);
  port.dataset.blockedKeyStates = JSON.stringify(Array.isArray(prefs.blockedKeyStates) ? prefs.blockedKeyStates : []);
  port.dataset.mouseHumanize = String(Math.max(0, Math.min(100,
    Number.isFinite(Number(prefs.mouseHumanize)) ? Number(prefs.mouseHumanize) : 50)));
  for (const id of ['mouseInterpolation', 'mouseStartSmoothness', 'mouseStopSmoothness']) {
    const value = Number(prefs[id]);
    const max = id === 'mouseInterpolation' ? 1 : 2;
    port.dataset[id] = Math.max(0, Math.min(max, Number.isFinite(value) ?
      (value > 2 ? value / 100 : value) : 0));
  }
  port.dataset.visibility = policy.includes('visibility') ? false : prefs.visibility;
  port.dataset.pointercapture = policy.includes('pointercapture') ? false : prefs.pointercapture;
  port.dataset.fullscreen = policy.includes('fullscreen') ? false : prefs.fullscreen;
  // The page-world script installs or removes its fullscreen hooks on this
  // event. It is dispatched after every update so either script may load first.
  port.dispatchEvent(new Event('fs'));
});
update();
const INJECTED_KEYS = new Set([
  'enabled', 'blur', 'focus', 'redirect', 'mouseleave', 'mouseout', 'keyboard',
  'blockedKeys', 'blockedKeyStates', 'blockedEvents',
  'mouseHumanize', 'mouseInterpolation', 'mouseStartSmoothness', 'mouseStopSmoothness',
  'visibility', 'pointercapture', 'fullscreen', 'allSites', 'hosts', 'policies'
]);
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName && areaName !== 'local') return;
  if (changes && !Object.keys(changes).some(key => INJECTED_KEYS.has(key))) return;
  update();
});

if (window.top === window) {
  chrome.runtime.sendMessage({
    method: 'set-icon'
  });
}
})();
