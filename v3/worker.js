const log = (...args) => chrome.storage.local.get({
  log: false
}, prefs => prefs.log && console.log(...args));

const notify = async (tabId, title, symbol = 'E') => {
  tabId = tabId || (await chrome.tabs.query({
    active: true,
    lastFocusedWindow: true
  }))[0].id;

  chrome.action.setBadgeText({
    tabId,
    text: symbol
  });
  chrome.action.setTitle({
    tabId,
    title
  });
};

const validate = async hosts => {
  if (hosts.length === 0) {
    return '';
  }

  let message = '';
  try {
    await chrome.scripting.registerContentScripts([{
      'matches': hosts.map(h => '*://' + h + '/*'),
      'allFrames': true,
      'matchOriginAsFallback': true,
      'runAt': 'document_start',
      'id': 'test',
      'js': ['data/inject/test.js']
    }]);
  }
  catch (e) {
    message = e.message;
  }
  try {
    await chrome.scripting.unregisterContentScripts({
      ids: ['test']
    });
  }
  catch (e) {}

  return message;
};

/* enable or disable */
const activate = () => {
  if (activate.busy) {
    return;
  }
  activate.busy = true;

  chrome.storage.local.get({
    enabled: true,
    allSites: true,
    hosts: []
  }, async prefs => {
    try {
      await chrome.scripting.unregisterContentScripts();

      const legacyAllSites = !prefs.allSites && prefs.hosts.includes('*');
      const allSites = prefs.allSites || legacyAllSites;
      const hosts = legacyAllSites ? [] : prefs.hosts.filter(host => host !== '*');

      if (prefs.enabled && (allSites || hosts.length)) {
        const props = {
          'allFrames': true,
          'matchOriginAsFallback': true,
          'runAt': 'document_start'
        };
        if (allSites) {
          props['matches'] = ['*://*/*'];
          if (hosts.length) {
            props['excludeMatches'] = hosts.map(h => '*://' + h + '/*');
          }
        }
        else {
          props['matches'] = hosts.map(h => '*://' + h + '/*');
        }

        await chrome.scripting.registerContentScripts([{
          ...props,
          'id': 'main',
          'js': ['data/inject/main.js'],
          'world': 'MAIN'
        }, {
          ...props,
          'id': 'isolated',
          'js': ['data/inject/isolated.js'],
          'world': 'ISOLATED'
        }]);
      }
    }
    catch (e) {
      notify(undefined, 'Blocker Registration Failed: ' + e.message);
      console.error('Blocker Registration Failed', e);
    }
    for (const c of activate.actions) {
      c();
    }
    activate.actions.length = 0;
    activate.busy = false;
  });
};
chrome.runtime.onStartup.addListener(activate);
chrome.runtime.onInstalled.addListener(activate);
chrome.storage.onChanged.addListener(ps => {
  if (ps.enabled || ps.allSites || ps.hosts) {
    activate();
  }
});
activate.actions = [];

/* current-site control */
const readSitePrefs = () => new Promise(resolve => chrome.storage.local.get({
  enabled: true,
  allSites: true,
  hosts: []
}, resolve));

const normalizeSitePrefs = prefs => {
  const legacyAllSites = !prefs.allSites && prefs.hosts.includes('*');
  return {
    enabled: prefs.enabled,
    allSites: prefs.allSites || legacyAllSites,
    hosts: legacyAllSites ? [] : prefs.hosts.filter(host => host !== '*')
  };
};

const hostMatches = (host, rule) => {
  if (rule.startsWith('*.')) {
    const suffix = rule.slice(2);
    return host === suffix || host.endsWith('.' + suffix);
  }
  return host === rule;
};

const applyToOpenTab = async (tabId, enabled) => {
  if (enabled) {
    // Reuse the registered scripts' ordering so the page world can see its
    // settings port as soon as protection is installed.
    await chrome.scripting.executeScript({
      target: {tabId, allFrames: true},
      files: ['data/inject/isolated.js'],
      world: 'ISOLATED',
      injectImmediately: true
    });
    await chrome.scripting.executeScript({
      target: {tabId, allFrames: true},
      files: ['data/inject/main.js'],
      world: 'MAIN',
      injectImmediately: true
    });
  }

  // The document's event hooks read this value live, so disabling a site
  // takes effect without waiting for a navigation either.
  await chrome.scripting.executeScript({
    target: {tabId, allFrames: true},
    world: 'ISOLATED',
    injectImmediately: true,
    func: value => {
      const port = document.getElementById('lwys-ctv-port');
      if (port) port.dataset.enabled = String(value);
    },
    args: [enabled]
  });
};

const getSiteState = async url => {
  let host;
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) return {available: false};
    host = parsed.hostname;
  }
  catch (error) {
    return {available: false};
  }

  const prefs = normalizeSitePrefs(await readSitePrefs());
  const listed = prefs.hosts.some(rule => hostMatches(host, rule));
  const active = prefs.enabled && (prefs.allSites ? !listed : listed);
  return {
    available: true,
    enabled: active,
    globallyEnabled: prefs.enabled,
    host,
    allSites: prefs.allSites,
    ruleCount: prefs.hosts.length
  };
};

const toggleSite = async (tabId, url) => {
  let host;
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return {ok: false, message: 'This page cannot be controlled.'};
    }
    host = parsed.hostname;
  }
  catch (error) {
    return {ok: false, message: 'This page cannot be controlled.'};
  }
  const prefs = normalizeSitePrefs(await readSitePrefs());
  if (!prefs.enabled) {
    return {ok: false, message: 'The extension is paused globally.'};
  }

  const listed = prefs.hosts.some(rule => hostMatches(host, rule));
  const currentEnabled = prefs.allSites ? !listed : listed;
  const shouldAddHost = currentEnabled === prefs.allSites;
  const hosts = shouldAddHost ? [...prefs.hosts, host] :
    prefs.hosts.filter(rule => !hostMatches(host, rule));

  const error = await validate(hosts);
  if (error) return {ok: false, message: error};

  await new Promise(resolve => chrome.storage.local.set({allSites: prefs.allSites, hosts}, resolve));
  const enabled = !currentEnabled;
  try {
    await applyToOpenTab(tabId, enabled);
  }
  catch (error) {
    return {
      ok: false,
      message: `The site rule was saved, but could not be applied to this tab: ${error.message}. Reload the page to apply it.`
    };
  }
  return {
    ok: true,
    enabled,
    host,
    allSites: prefs.allSites,
    ruleCount: hosts.length
  };
};

/* non-visual state indication (accessibility)
   The toolbar button's title is its accessible name and the badge is its short
   status, so both always describe the current tab. The URL is readable without
   the "tabs" permission because of the host permissions. */
const BADGE_COLORS = {
  on: [27, 94, 32, 255],
  off: [176, 24, 24, 255]
};

let showBadge = true;
chrome.storage.local.get({badge: true}, prefs => showBadge = prefs.badge);

const describeState = state => {
  if (!state.available) {
    return {
      text: '',
      title: 'Always Active Plus cannot control this page. Open a regular website to use it.'
    };
  }
  if (!state.globallyEnabled) {
    return {
      text: 'OFF',
      color: BADGE_COLORS.off,
      title: `Always Active Plus is paused. ${state.host} is not kept active. Open the popup to resume it.`
    };
  }
  return state.enabled ? {
    text: 'ON',
    color: BADGE_COLORS.on,
    title: `Enabled. ${state.host} stays active while this tab is in the background. Open the popup to pause it for this site.`
  } : {
    text: 'OFF',
    color: BADGE_COLORS.off,
    title: `Not enabled. ${state.host} is not kept active. Open the popup to enable it for this site.`
  };
};

const paintTab = async tab => {
  if (!tab?.id) return;
  try {
    const {text, color, title} = describeState(await getSiteState(tab.url));
    await chrome.action.setBadgeText({tabId: tab.id, text: showBadge ? text : ''});
    if (color) await chrome.action.setBadgeBackgroundColor({tabId: tab.id, color});
    await chrome.action.setTitle({tabId: tab.id, title});
  }
  catch (error) {
    // The tab was closed or navigated away while painting.
  }
};

const paintAllTabs = async () => {
  try {
    await Promise.all((await chrome.tabs.query({})).map(paintTab));
  }
  catch (error) {}
};

chrome.tabs.onActivated.addListener(({tabId}) => chrome.tabs.get(tabId).then(paintTab, () => {}));
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  // Tab-specific badge and title are cleared by the browser on navigation.
  if (changeInfo.url || changeInfo.status) paintTab(tab);
});
chrome.storage.onChanged.addListener(ps => {
  if (ps.badge) showBadge = ps.badge.newValue;
  if (ps.badge || ps.enabled || ps.allSites || ps.hosts) paintAllTabs();
});
chrome.runtime.onStartup.addListener(paintAllTabs);
chrome.runtime.onInstalled.addListener(paintAllTabs);

/* messaging */
chrome.runtime.onMessage.addListener((request, sender, response) => {
  if (request.method === 'site-state') {
    getSiteState(request.url).then(response).catch(() => response({available: false}));
    return true;
  }
  else if (request.method === 'toggle-site') {
    toggleSite(request.tabId, request.url)
      .then(response)
      .catch(error => response({ok: false, message: error.message}));
    return true;
  }
  else if (request.method === 'check') {
    log('check event from', sender.tab);
  }
  else if (request.method === 'change') {
    log('page visibility state is changed', sender.tab);
  }
  else if (request.method === 'set-icon') {
    chrome.action.setIcon({
      tabId: sender.tab.id,
      path: {
        '16': '/data/icons/16.png',
        '32': '/data/icons/32.png',
        '48': '/data/icons/48.png'
      }
    });
  }
  else if (request.method === 'validate') {
    validate(request.hosts).then(message => response(message));
    return true;
  }
});

/* operation mode (for old users) */
const mode = ({reason}) => {
  // do not offer mode selection to the new users
  if (reason !== 'update') {
    chrome.storage.local.set({
      'mode-displayed': true
    });
    return;
  }

  chrome.storage.local.get({
    'mode-displayed': false,
    'hosts': []
  }, async prefs => {
    if (prefs['mode-displayed']) {
      return;
    }
    chrome.storage.local.set({
      'mode-displayed': true
    });
    // user already know how to deal with the change
    if (prefs.hosts.length) {
      return;
    }

    const width = 600;
    const height = 300;
    const win = await chrome.windows.getCurrent();

    chrome.windows.create({
      url: '/data/guide/index.html',
      width,
      height,
      left: win.left + Math.round((win.width - width) / 2),
      top: win.top + Math.round((win.height - height) / 2),
      type: 'popup'
    });
  });
};
chrome.runtime.onInstalled.addListener(mode);
