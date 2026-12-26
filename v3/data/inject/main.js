(() => {
  if (self.__AAP_MAIN_INSTALLED) return;
  self.__AAP_MAIN_INSTALLED = true;
/* global navigation */
{
  /* port is used to communicate between chrome and page scripts */
  let port = document.getElementById('lwys-ctv-port');
  if (!port) {
    port = document.createElement('span');
    port.id = 'lwys-ctv-port';
    document.documentElement.append(port);
  }

  const block = e => {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
  };

  const isPageExit = e => e.relatedTarget === null;

  /* visibility */
  const descriptors = Object.fromEntries([
    'hidden',
    'visibilityState',
    'webkitHidden',
    'webkitVisibilityState'
  ].map(name => [name, Object.getOwnPropertyDescriptor(Document.prototype, name)]));
  const values = Object.fromEntries(Object.keys(descriptors).map(name => [name, document[name]]));
  const original = name => {
    const getter = descriptors[name]?.get;
    return getter ? getter.call(document) : values[name];
  };
  const overrideDocumentGetter = (name, getter) => {
    const descriptor = descriptors[name];
    if (descriptor?.configurable) {
      Object.defineProperty(Document.prototype, name, {...descriptor, get: getter});
    }
    else {
      Object.defineProperty(document, name, {configurable: true, get: getter});
    }
  };

  const visibilityState = () => original('visibilityState') ||
    (original('hidden') ? 'hidden' : 'visible');
  const webkitVisibilityState = () => original('webkitVisibilityState') || visibilityState();
  overrideDocumentGetter('visibilityState', () => {
    if (port.dataset.enabled === 'false') {
      return visibilityState();
    }
    return 'visible';
  });
  overrideDocumentGetter('webkitVisibilityState', () => {
    if (port.dataset.enabled === 'false') {
      return webkitVisibilityState();
    }
    return 'visible';
  });

  const once = {
    focus: true,
    // if document is hidden allow one time event
    visibilitychange: visibilityState() === 'hidden',
    webkitvisibilitychange: webkitVisibilityState() === 'hidden'
  };

  /* prevent redirect when hidden */
  if (window.top === window && typeof navigation !== 'undefined') {
    // Save the original property descriptor
    const redirect = e => {
      if (redirect.href) {
        console.info('[Always Active]', 'an attempt to redirect is being blocked', redirect.href);
        e.preventDefault();
        e.returnValue = 'no';
      }
    };
    navigation.addEventListener('navigate', navigateEvent => {
      if (navigateEvent.navigationType === 'reload') {
        redirect.href = navigateEvent.destination.url;
      }
    });
    document.addEventListener('visibilitychange', e => {
      delete redirect.href;
      removeEventListener('beforeunload', redirect);
      try {
        const state = visibilityState();
        if (state === 'hidden') {
          if (port.dataset.enabled === 'true' && port.dataset.redirect !== 'false') {
            addEventListener('beforeunload', redirect);
          }
        }
      }
      catch (e) {}
    });
  }

  const onvisibilitychange = e => {
    port.dispatchEvent(new Event('state'));
    if (port.dataset.enabled === 'true' && port.dataset.visibility !== 'false') {
      if (once.visibilitychange) {
        once.visibilitychange = false;
        return;
      }
      return block(e);
    }
  };
  const onwebkitvisibilitychange = e => {
    if (port.dataset.enabled === 'true' && port.dataset.visibility !== 'false') {
      if (once.webkitvisibilitychange) {
        once.webkitvisibilitychange = false;
        return;
      }
      return block(e);
    }
  };
  // visibilitychange targets document, but window capture listeners run first.
  // Register in both places so page listeners cannot observe that transition.
  document.addEventListener('visibilitychange', onvisibilitychange, true);
  window.addEventListener('visibilitychange', onvisibilitychange, true);
  document.addEventListener('webkitvisibilitychange', onwebkitvisibilitychange, true);
  window.addEventListener('webkitvisibilitychange', onwebkitvisibilitychange, true);
  window.addEventListener('pagehide', e => {
    if (port.dataset.enabled === 'true' && port.dataset.visibility !== 'false') {
      block(e);
    }
  }, true);

  /* pointercapture */
  const releasedPointers = new Set();
  const rememberReleasedPointer = e => {
    if (!Number.isFinite(e.pointerId)) return;
    releasedPointers.add(e.pointerId);
    // lostpointercapture follows pointerup/pointercancel synchronously. Expire
    // the marker afterward so a later, unexpected capture loss is still blocked.
    setTimeout(() => releasedPointers.delete(e.pointerId), 0);
  };
  window.addEventListener('pointerdown', e => {
    if (Number.isFinite(e.pointerId)) releasedPointers.delete(e.pointerId);
  }, true);
  window.addEventListener('pointerup', rememberReleasedPointer, true);
  window.addEventListener('pointercancel', rememberReleasedPointer, true);
  window.addEventListener('lostpointercapture', e => {
    if (port.dataset.enabled === 'true' && port.dataset.pointercapture !== 'false') {
      if (releasedPointers.has(e.pointerId)) {
        releasedPointers.delete(e.pointerId);
        return;
      }
      block(e);
    }
  }, true);

  /* hidden */
  overrideDocumentGetter('hidden', () => port.dataset.enabled === 'false' ?
    Boolean(original('hidden')) : false);
  overrideDocumentGetter('webkitHidden', () => port.dataset.enabled === 'false' ?
    Boolean(original('webkitHidden') ?? original('hidden')) : false);

  /* fullscreen (optional)
     Browsers force-exit fullscreen when its tab is hidden. While the page is
     hidden, keep reporting the last real fullscreen state and swallow the
     resulting fullscreenchange/fullscreenerror events. Nothing is touched until
     the preference is enabled, and turning it off removes every override. */
  {
    const names = ['fullscreenElement', 'webkitFullscreenElement', 'fullscreen', 'webkitIsFullScreen'];
    // Only override what this browser implements, so feature detection of the
    // prefixed API keeps giving the same answer.
    const natives = Object.fromEntries(names
      .map(name => [name, Object.getOwnPropertyDescriptor(Document.prototype, name)])
      .filter(([, descriptor]) => descriptor?.get));
    const source = natives.fullscreenElement || natives.webkitFullscreenElement;
    if (source) {
      const recorded = {element: null};
      const realElement = () => {
        try {
          return source.get.call(document);
        }
        catch (e) {
          return null;
        }
      };
      const track = () => {
        recorded.element = realElement();
      };
      const protecting = () => port.dataset.enabled === 'true' &&
        port.dataset.fullscreen === 'true' && Boolean(original('hidden'));
      const element = () => protecting() ? recorded.element : realElement();
      const getters = {
        fullscreenElement: element,
        webkitFullscreenElement: element,
        fullscreen: () => Boolean(element()),
        webkitIsFullScreen: () => Boolean(element())
      };

      // Real changes are always recorded; the page only misses the ones that
      // happen while it is hidden.
      const onchange = e => {
        if (!protecting()) {
          track();
          return;
        }
        return block(e);
      };
      const onerror = e => {
        if (protecting()) {
          return block(e);
        }
      };
      const types = [
        ['fullscreenchange', onchange], ['webkitfullscreenchange', onchange],
        ['fullscreenerror', onerror], ['webkitfullscreenerror', onerror]
      ];

      let installed = false;
      const toggle = () => {
        const wanted = port.dataset.fullscreen === 'true';
        if (wanted === installed) {
          return;
        }
        installed = wanted;
        if (wanted) {
          track();
          for (const name of Object.keys(natives)) {
            Object.defineProperty(document, name, {configurable: true, get: getters[name]});
          }
          for (const [type, listener] of types) {
            document.addEventListener(type, listener, true);
            window.addEventListener(type, listener, true);
          }
        }
        else {
          for (const [type, listener] of types) {
            document.removeEventListener(type, listener, true);
            window.removeEventListener(type, listener, true);
          }
          for (const name of Object.keys(natives)) {
            delete document[name];
          }
          recorded.element = null;
        }
      };
      toggle();
      port.addEventListener('fs', toggle);
    }
  }

  /* focus */
  let focusReentry = false;
  let focusGap;
  Document.prototype.hasFocus = new Proxy(Document.prototype.hasFocus, {
    apply(target, self, args) {
      if (port.dataset.enabled === 'true' && port.dataset.focus !== 'false') {
        return true;
      }
      return Reflect.apply(target, self, args);
    }
  });

  const onfocus = e => {
    if (port.dataset.enabled === 'true' && port.dataset.focus !== 'false') {
      if (e.target === document || e.target === window ||
          (focusReentry && isPageExit(e))) {
        if (once.focus) {
          once.focus = false;
          return;
        }
        return block(e);
      }
    }
  };
  document.addEventListener('focus', onfocus, true);
  window.addEventListener('focus', onfocus, true);

  /* blur */
  const onblur = e => {
    const visiblePoint = lastMousePoint &&
      lastMousePoint.x >= 0 && lastMousePoint.y >= 0 &&
      lastMousePoint.x < window.innerWidth && lastMousePoint.y < window.innerHeight;
    if ((e.target === document || e.target === window) &&
        port.dataset.enabled === 'true' && lastMousePoint &&
        Number(port.dataset.mouseInterpolation) > 0) {
      focusGap = {
        point: visiblePoint ? lastMousePoint : lastPagePoint || lastMousePoint,
        target: visiblePoint ? lastMouseTarget : lastPageTarget || lastMouseTarget
      };
    }
    if (port.dataset.enabled === 'true' && port.dataset.blur !== 'false') {
      if (e.target === document || e.target === window || isPageExit(e)) {
        if (isPageExit(e)) {
          focusReentry = true;
        }
        return block(e);
      }
    }
  };
  document.addEventListener('blur', onblur, true);
  window.addEventListener('blur', onblur, true);

  /* focus boundary events */
  const onfocusout = e => {
    if (port.dataset.enabled === 'true' && port.dataset.blur !== 'false' && isPageExit(e)) {
      focusReentry = true;
      return block(e);
    }
  };
  const onfocusin = e => {
    if (port.dataset.enabled === 'true' && port.dataset.focus !== 'false' &&
        focusReentry && isPageExit(e)) {
      return block(e);
    }
  };
  window.addEventListener('focusout', onfocusout, true);
  window.addEventListener('focusin', onfocusin, true);
  window.addEventListener('DOMFocusOut', onfocusout, true);
  window.addEventListener('DOMFocusIn', onfocusin, true);
  const resetFocusReentry = () => {
    focusReentry = false;
  };
  window.addEventListener('pointerdown', resetFocusReentry, true);
  window.addEventListener('touchstart', resetFocusReentry, true);
  window.addEventListener('keydown', resetFocusReentry, true);

  /* mouse and pointer boundary events */
  // Set when a family leaves the page. One return fires a whole run of over and
  // enter events, so this stays set until the move that follows them (or a press).
  const reentry = {
    mouse: false,
    pointer: false
  };

  let mouseExitPoint;
  let mouseExitTarget;
  let priorMousePoint;
  let lastMousePoint;
  let lastMouseTarget;
  let lastPagePoint;
  let lastPageTarget;
  let lastRealMoveTime;
  let mousePath;
  let syntheticMouseMove = false;
  let syntheticPointerMove = false;
  const mouseSetting = name => Math.max(0,
    Math.min(name === 'mouseInterpolation' ? 1 : 2, Number(port.dataset[name]) || 0));
  const mouseHumanize = () => Math.max(0, Math.min(100, Number(port.dataset.mouseHumanize) || 0)) / 100;
  const stopMousePath = () => {
    if (mousePath?.timer) clearTimeout(mousePath.timer);
    mousePath = undefined;
  };
  const ancestors = element => {
    const result = [];
    for (let node = element; node && node !== document; node = node.parentNode) {
      if (node.dispatchEvent) result.push(node);
    }
    return result;
  };
  const fire = (target, type, x, y, relatedTarget, buttons = 0) => {
    if (!target?.dispatchEvent) return;
    target.dispatchEvent(new MouseEvent(type, {
      bubbles: type === 'mouseout' || type === 'mouseover' || type === 'mousemove',
      cancelable: true,
      clientX: x,
      clientY: y,
      buttons,
      relatedTarget: relatedTarget || null,
      view: window
    }));
  };
  const coveredCanvasExit = e => {
    if (e.target?.tagName !== 'CANVAS' || !e.relatedTarget ||
        typeof e.target.getBoundingClientRect !== 'function') return false;
    const rect = e.target.getBoundingClientRect();
    return e.clientX >= rect.left && e.clientX <= rect.right &&
      e.clientY >= rect.top && e.clientY <= rect.bottom;
  };
  const rememberPointer = (path, e) => {
    if (Number.isFinite(e.buttons)) path.buttons = e.buttons;
    if (Number.isFinite(e.pointerId)) path.pointerId = e.pointerId;
    if (typeof e.pointerType === 'string' && e.pointerType) path.pointerType = e.pointerType;
    if (typeof e.isPrimary === 'boolean') path.isPrimary = e.isPrimary;
    if (Number.isFinite(e.pressure)) path.pressure = e.pressure;
  };
  const moveMousePath = (path, end, emitMove) => {
    const start = path.position;
    // Visit every pixel of a frame's segment so narrow elements are not skipped.
    const steps = Math.max(1, Math.ceil(Math.hypot(end.x - start.x, end.y - start.y)));
    for (let i = 0; i <= steps; i += 1) {
      const x = start.x + (end.x - start.x) * i / steps;
      const y = start.y + (end.y - start.y) * i / steps;
      const target = document.elementFromPoint(x, y);
      if (!target) continue;
      const nextPath = ancestors(target);
      let common = 0;
      while (common < path.ancestors.length && common < nextPath.length &&
          path.ancestors[path.ancestors.length - 1 - common] === nextPath[nextPath.length - 1 - common]) {
        common += 1;
      }
      if (path.target && path.target !== target) {
        fire(path.target, 'mouseout', x, y, target);
        for (let j = 0; j < path.ancestors.length - common; j += 1) {
          fire(path.ancestors[j], 'mouseleave', x, y, target);
        }
        fire(target, 'mouseover', x, y, path.target);
        for (let j = nextPath.length - common - 1; j >= 0; j -= 1) {
          fire(nextPath[j], 'mouseenter', x, y, path.target);
        }
      }
      path.target = target;
      path.ancestors = nextPath;
    }
    path.position = end;
    priorMousePoint = start;
    lastMousePoint = end;
    lastMouseTarget = path.target;
    if (end.x >= 0 && end.y >= 0 && end.x < window.innerWidth && end.y < window.innerHeight) {
      lastPagePoint = end;
      lastPageTarget = path.target;
    }
    const moveTarget = path.logicalTarget || path.target;
    if (focusGap) {
      focusGap.point = end;
      focusGap.target = moveTarget;
    }
    if (emitMove && moveTarget) {
      syntheticMouseMove = true;
      syntheticPointerMove = true;
      try {
        if (typeof PointerEvent === 'function') {
          const properties = {
            bubbles: true,
            cancelable: true,
            clientX: end.x,
            clientY: end.y,
            buttons: path.buttons,
            pressure: path.pressure,
            pointerId: path.pointerId,
            pointerType: path.pointerType,
            isPrimary: path.isPrimary,
            view: window
          };
          moveTarget.dispatchEvent(new PointerEvent('pointerrawupdate', properties));
          moveTarget.dispatchEvent(new PointerEvent('pointermove', properties));
        }
        fire(moveTarget, 'mousemove', end.x, end.y, null, path.buttons);
      }
      finally {
        syntheticMouseMove = false;
        syntheticPointerMove = false;
      }
    }
  };
  const distanceBetween = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const curveTangent = (before, at, after, beforeLength, afterLength, scale) => {
    const component = axis => {
      const incoming = at[axis] - before[axis];
      const outgoing = after[axis] - at[axis];
      if (incoming * outgoing <= 0) return 0;
      const smooth = Math.abs(outgoing) * scale / (beforeLength + afterLength);
      const monotoneLimit = 3 * Math.min(Math.abs(incoming), Math.abs(outgoing));
      return Math.sign(outgoing) * Math.min(smooth, monotoneLimit);
    };
    return {x: component('x'), y: component('y')};
  };
  const buildMouseCurve = path => {
    const samples = [{distance: 0, point: path.points[0]}];
    let distance = 0;
    for (let i = 0; i < path.points.length - 1; i += 1) {
      const start = path.points[i];
      const end = path.points[i + 1];
      const segmentLength = distanceBetween(start, end);
      const previous = path.points[i - 1];
      const next = path.points[i + 2];
      const previousLength = previous ? distanceBetween(previous, start) : 0;
      const nextLength = next ? distanceBetween(end, next) : 0;
      const priorSpeed = Math.hypot(path.velocity.x, path.velocity.y);
      const alignment = priorSpeed > 1 && segmentLength > 0 ? Math.max(0,
        (path.velocity.x * (end.x - start.x) + path.velocity.y * (end.y - start.y)) /
          (priorSpeed * segmentLength)) : 0;
      const startTangent = i === 0 && alignment > 0 ? {
        x: (end.x - start.x) * alignment,
        y: (end.y - start.y) * alignment
      } : previous ? curveTangent(previous, start, end,
          previousLength, segmentLength, segmentLength) :
        {x: end.x - start.x, y: end.y - start.y};
      const endTangent = next ? curveTangent(start, end, next,
        segmentLength, nextLength, segmentLength) :
        {x: end.x - start.x, y: end.y - start.y};
      const steps = Math.max(8, Math.ceil(segmentLength / 8));
      let previousPoint = samples[samples.length - 1].point;
      for (let step = 1; step <= steps; step += 1) {
        const t = step / steps;
        const t2 = t * t;
        const t3 = t2 * t;
        const point = {
          x: (2 * t3 - 3 * t2 + 1) * start.x + (t3 - 2 * t2 + t) * startTangent.x +
            (-2 * t3 + 3 * t2) * end.x + (t3 - t2) * endTangent.x,
          y: (2 * t3 - 3 * t2 + 1) * start.y + (t3 - 2 * t2 + t) * startTangent.y +
            (-2 * t3 + 3 * t2) * end.y + (t3 - t2) * endTangent.y
        };
        distance += distanceBetween(previousPoint, point);
        samples.push({distance, point, segment: i});
        previousPoint = point;
      }
    }
    path.curve = samples;
    path.length = distance;
    path.progress = 0;
  };
  const appendMousePoint = (path, point) => {
    const last = path.points[path.points.length - 1];
    if (distanceBetween(last, point) < 0.5) return;
    if (path.curve) {
      const remaining = path.curve.find(sample => sample.distance > path.progress)?.segment ??
        path.points.length - 1;
      path.points = [path.position, ...path.points.slice(remaining + 1)];
    }
    path.points.push(point);
    buildMouseCurve(path);
  };
  // Curve the path sideways through its midpoint. The curve may only touch
  // elements the straight line touches too: a bulge past an element's edge would
  // report a leave and an enter that the real cursor never made.
  const bendMousePath = (path, end, bend) => {
    const start = path.position;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const distance = Math.hypot(dx, dy);
    const allowed = new Set([path.target]);
    const visit = (from, to, callback) => {
      const steps = Math.max(1, Math.ceil(distanceBetween(from, to) / 2));
      for (let i = 0; i <= steps; i += 1) {
        const target = document.elementFromPoint(
          from.x + (to.x - from.x) * i / steps, from.y + (to.y - from.y) * i / steps);
        if (target && callback(target) === false) return false;
      }
      return true;
    };
    if (bend !== 0 && distance >= 0.5) {
      visit(start, end, target => { allowed.add(target); });
      // Try the chosen side, then the other one, then gentler bends.
      for (const scale of [1, -1, 0.5, -0.5, 0.25, -0.25]) {
        const offset = Math.min(48, distance * 0.14) * bend * scale;
        path.points = [start, {
          x: (start.x + end.x) / 2 - dy / distance * offset,
          y: (start.y + end.y) / 2 + dx / distance * offset
        }, end];
        buildMouseCurve(path);
        if (path.curve.every((sample, i) => i === 0 ||
            visit(path.curve[i - 1].point, sample.point, target => allowed.has(target)))) return;
      }
    }
    path.points = [start];
    path.curve = undefined;
    appendMousePoint(path, end);
  };
  const pointAlongMousePath = (path, distance) => {
    const samples = path.curve;
    for (let i = 1; i < samples.length; i += 1) {
      if (distance <= samples[i].distance) {
        const start = samples[i - 1];
        const end = samples[i];
        const fraction = (distance - start.distance) / (end.distance - start.distance || 1);
        return {
          x: start.point.x + (end.point.x - start.point.x) * fraction,
          y: start.point.y + (end.point.y - start.point.y) * fraction
        };
      }
    }
    return path.points[path.points.length - 1];
  };
  const tickMousePath = () => {
    const path = mousePath;
    if (!path) return;
    if (port.dataset.enabled !== 'true' || port.dataset.mouseleave === 'false' ||
        port.dataset.mouseout === 'false' || mouseSetting('mouseInterpolation') === 0) {
      stopMousePath();
      return;
    }
    const now = Date.now();
    // Cap elapsed time so a throttled timer cannot produce a long jump.
    const dt = Math.min(0.032, Math.max(0.008, (now - path.lastTick) / 1000));
    path.lastTick = now;
    const destination = path.points[path.points.length - 1];
    const gap = distanceBetween(path.position, destination);
    const remaining = path.length - path.progress;
    if (path.progress >= path.length) {
      if (gap > 0) moveMousePath(path, destination, true);
      stopMousePath();
      return;
    }

    // Move along a curve through the recorded positions at a bounded speed.
    // Rebuilding the curve on each real move starts at the generated position,
    // so new input changes the direction without teleporting the cursor.
    const interpolation = mouseSetting('mouseInterpolation');
    const startSmoothness = mouseSetting('mouseStartSmoothness');
    const stopSmoothness = mouseSetting('mouseStopSmoothness');
    const acceleration = 60000 * Math.pow(0.06, startSmoothness);
    const braking = 60000 * Math.pow(0.06, stopSmoothness);
    // Keep near-zero settings close to immediate while retaining a slow upper end.
    const cruise = 8000 * Math.pow(0.012, interpolation);
    const targetSpeed = stopSmoothness === 0 ? cruise :
      Math.min(cruise, Math.sqrt(2 * braking * remaining));
    if (startSmoothness === 0) {
      path.speed = targetSpeed;
    }
    else {
      path.speed += Math.max(-braking * dt,
        Math.min(acceleration * dt, targetSpeed - path.speed));
    }
    const oldPosition = path.position;
    const progressRatio = path.length ? path.progress / path.length : 0;
    const paceVariation = 1 + path.humanize * 0.12 *
      Math.sin(progressRatio * Math.PI * 2 + path.timingPhase);
    path.progress = Math.min(path.length, path.progress + path.speed * dt * paceVariation);
    const end = pointAlongMousePath(path, path.progress);
    path.velocity = {
      x: (end.x - oldPosition.x) / dt,
      y: (end.y - oldPosition.y) / dt
    };
    moveMousePath(path, end, true);
    if (mousePath === path) {
      path.timer = setTimeout(tickMousePath, 16);
    }
  };
  const replayMousePath = endEvent => {
    const end = {x: endEvent.clientX, y: endEvent.clientY};
    const start = mouseExitPoint;
    const exitTarget = mouseExitTarget;
    mouseExitPoint = undefined;
    mouseExitTarget = undefined;
    focusGap = undefined;
    if (!start || !Number.isFinite(start.x) || !Number.isFinite(start.y) ||
        !Number.isFinite(end.x) || !Number.isFinite(end.y) ||
        typeof document.elementFromPoint !== 'function' || typeof MouseEvent !== 'function') {
      return;
    }
    stopMousePath();
    const path = {
      position: start,
      points: [start],
      length: 0,
      progress: 0,
      target: exitTarget,
      logicalTarget: exitTarget?.tagName === 'CANVAS' ? exitTarget : undefined,
      ancestors: exitTarget ? ancestors(exitTarget) : [],
      velocity: priorMousePoint && lastMousePoint ? {
        x: lastMousePoint.x - priorMousePoint.x,
        y: lastMousePoint.y - priorMousePoint.y
      } : {x: 0, y: 0},
      buttons: Number.isFinite(endEvent.buttons) ? endEvent.buttons : 0,
      pressure: Number.isFinite(endEvent.pressure) ? endEvent.pressure : 0,
      pointerId: Number.isFinite(endEvent.pointerId) ? endEvent.pointerId : 1,
      pointerType: endEvent.pointerType || 'mouse',
      isPrimary: endEvent.isPrimary !== false,
      humanize: mouseHumanize(),
      timingPhase: Math.random() * Math.PI * 2,
      speed: 0,
      lastTick: Date.now()
    };
    const side = Math.random() < 0.5 ? -1 : 1;
    const bend = path.humanize * (0.35 + Math.random() * 0.65);
    bendMousePath(path, end, side * bend);
    if (mouseSetting('mouseInterpolation') === 0) {
      moveMousePath(path, end, false);
    }
    else {
      mousePath = path;
      path.timer = setTimeout(tickMousePath, 16);
    }
  };
  const startPendingMousePath = e => {
    if (port.dataset.enabled !== 'true' || port.dataset.mouseleave === 'false' ||
        port.dataset.mouseout === 'false' || mouseSetting('mouseInterpolation') === 0 ||
        !Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return false;
    if (mousePath) {
      if (!mouseExitPoint && !focusGap) return false;
      appendMousePoint(mousePath, {x: e.clientX, y: e.clientY});
      rememberPointer(mousePath, e);
      mouseExitPoint = undefined;
      mouseExitTarget = undefined;
      focusGap = undefined;
      return true;
    }
    if (!mouseExitPoint && focusGap) {
      mouseExitPoint = focusGap.point;
      mouseExitTarget = focusGap.target;
    }
    if (!mouseExitPoint && lastMousePoint && lastRealMoveTime !== undefined &&
        Date.now() - lastRealMoveTime >= 32 &&
        distanceBetween(lastMousePoint, {x: e.clientX, y: e.clientY}) >= 24) {
      mouseExitPoint = lastMousePoint;
      mouseExitTarget = lastMouseTarget;
    }
    if (!mouseExitPoint) return false;
    replayMousePath(e);
    return Boolean(mousePath);
  };

  // The generated path reports its own mouse transitions between elements, so
  // the native ones that happen meanwhile would be duplicates.
  const duplicatesMousePath = e => Boolean(mousePath) && e.isTrusted &&
    e.type.startsWith('mouse') && port.dataset.enabled === 'true';

  const onleave = e => {
    if (port.dataset.enabled === 'true' && port.dataset.mouseleave !== 'false') {
      if (coveredCanvasExit(e)) return block(e);
      if (isPageExit(e)) {
        reentry[e.type.startsWith('pointer') ? 'pointer' : 'mouse'] = true;
      }
      if (duplicatesMousePath(e)) return block(e);
      if (isPageExit(e) || e.target === document || e.target === window) {
        return block(e);
      }
    }
  };
  window.addEventListener('mouseleave', onleave, true);
  window.addEventListener('pointerleave', onleave, true);

  const onout = e => {
    if (port.dataset.enabled === 'true' && port.dataset.mouseout !== 'false') {
      if (coveredCanvasExit(e)) return block(e);
      if (isPageExit(e)) {
        reentry[e.type.startsWith('pointer') ? 'pointer' : 'mouse'] = true;
      }
      if (duplicatesMousePath(e)) return block(e);
      if (isPageExit(e) || e.target === document.documentElement || e.target === document.body) {
        return block(e);
      }
    }
  };
  window.addEventListener('mouseout', onout, true);
  window.addEventListener('pointerout', onout, true);

  const onenter = e => {
    const family = e.type.startsWith('pointer') ? 'pointer' : 'mouse';
    if (startPendingMousePath(e) || duplicatesMousePath(e)) return block(e);
    if (
      port.dataset.enabled === 'true' &&
      port.dataset.mouseleave !== 'false' &&
      reentry[family] &&
      isPageExit(e)
    ) {
      return block(e);
    }
  };
  window.addEventListener('mouseenter', onenter, true);
  window.addEventListener('pointerenter', onenter, true);

  const onover = e => {
    const family = e.type.startsWith('pointer') ? 'pointer' : 'mouse';
    if (startPendingMousePath(e) || duplicatesMousePath(e)) return block(e);
    if (
      port.dataset.enabled === 'true' &&
      port.dataset.mouseout !== 'false' &&
      reentry[family] &&
      isPageExit(e)
    ) {
      return block(e);
    }
  };
  window.addEventListener('mouseover', onover, true);
  window.addEventListener('pointerover', onover, true);

  const rememberRealPoint = e => {
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    const point = {x: e.clientX, y: e.clientY};
    if (!lastMousePoint || distanceBetween(lastMousePoint, point) >= 0.5) {
      priorMousePoint = lastMousePoint;
      lastMousePoint = point;
    }
    lastMouseTarget = e.target;
    if (point.x >= 0 && point.y >= 0 && point.x < window.innerWidth && point.y < window.innerHeight) {
      lastPagePoint = point;
      lastPageTarget = e.target;
    }
  };

  window.addEventListener('mousemove', e => {
    if (syntheticMouseMove) return;
    reentry.mouse = false;
    if (startPendingMousePath(e)) return block(e);
    lastRealMoveTime = Date.now();
    if (mousePath) {
      rememberPointer(mousePath, e);
      if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
        appendMousePoint(mousePath, {x: e.clientX, y: e.clientY});
      }
      if (Date.now() - mousePath.lastTick > 100) {
        clearTimeout(mousePath.timer);
        mousePath.timer = setTimeout(tickMousePath, 0);
      }
      return block(e);
    }
    rememberRealPoint(e);
    mouseExitPoint = undefined;
  }, true);
  const onPointerMove = e => {
    if (syntheticPointerMove) return;
    // Raw updates arrive before the enter events of the same return.
    if (e.type === 'pointermove') reentry.pointer = false;
    if (startPendingMousePath(e)) return block(e);
    lastRealMoveTime = Date.now();
    if (mousePath) {
      rememberPointer(mousePath, e);
      if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
        appendMousePoint(mousePath, {x: e.clientX, y: e.clientY});
      }
      if (Date.now() - mousePath.lastTick > 100) {
        clearTimeout(mousePath.timer);
        mousePath.timer = setTimeout(tickMousePath, 0);
      }
      return block(e);
    }
    rememberRealPoint(e);
  };
  window.addEventListener('pointermove', onPointerMove, true);
  window.addEventListener('pointerrawupdate', onPointerMove, true);
  const snapMousePath = e => {
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    lastRealMoveTime = Date.now();
    focusGap = undefined;
    if (!mousePath) {
      mouseExitPoint = undefined;
      mouseExitTarget = undefined;
      priorMousePoint = lastMousePoint;
      lastMousePoint = {x: e.clientX, y: e.clientY};
      lastMouseTarget = e.target;
      reentry.mouse = false;
      reentry.pointer = false;
      return;
    }
    const path = mousePath;
    rememberPointer(path, e);
    stopMousePath();
    path.logicalTarget = undefined;
    moveMousePath(path, {x: e.clientX, y: e.clientY}, true);
    reentry.mouse = false;
    reentry.pointer = false;
  };
  window.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || !e.pointerType) snapMousePath(e);
  }, true);
  window.addEventListener('mousedown', snapMousePath, true);

  /* keyboard */
  const MODIFIER_NAMES = ['Alt', 'AltGraph', 'Control', 'Meta', 'Shift'];
  const MODIFIER_KEYS = ['alt', 'altgraph', 'control', 'meta', 'shift'];
  const MODIFIER_ALIASES = {
    alt: ['Alt', 'altKey'],
    control: ['Control', 'ctrlKey'],
    ctrl: ['Control', 'ctrlKey'],
    meta: ['Meta', 'metaKey'],
    shift: ['Shift', 'shiftKey'],
    altgraph: ['AltGraph', 'altGraphKey']
  };
  const sameStringArray = (a, b) => {
    const la = a.length;
    if (la !== b.length) return false;
    for (let i = 0; i < la; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  };
  let cachedKeyStatesRaw;
  let cachedKeyStates = [];
  let cachedEventsRaw;
  let cachedEvents = [];
  let cachedBlockedKeysRaw;
  let cachedBlockedKeys = new Set();
  let cachedStateRules = [];
  let cachedChordRules = [];
  const syncKeyCaches = () => {
    const keyStatesRaw = port.dataset.blockedKeyStates || '[]';
    if (keyStatesRaw !== cachedKeyStatesRaw) {
      cachedKeyStatesRaw = keyStatesRaw;
      try {
        cachedKeyStates = JSON.parse(keyStatesRaw);
      }
      catch (error) {
        cachedKeyStates = [];
      }
    }
    const eventsRaw = port.dataset.blockedEvents || '[]';
    if (eventsRaw !== cachedEventsRaw) {
      cachedEventsRaw = eventsRaw;
      try {
        cachedEvents = JSON.parse(eventsRaw);
      }
      catch (error) {
        cachedEvents = [];
      }
    }
    const blockedKeysRaw = port.dataset.blockedKeys || '';
    if (blockedKeysRaw !== cachedBlockedKeysRaw) {
      cachedBlockedKeysRaw = blockedKeysRaw;
      const list = blockedKeysRaw.split('\n').filter(Boolean);
      cachedBlockedKeys = new Set(list);
      cachedStateRules = [];
      cachedChordRules = [];
      for (const key of list) {
        if (key.includes('@')) {
          const separator = key.lastIndexOf('@');
          try {
            const keyName = decodeURIComponent(key.slice(0, separator));
            const state = key.slice(separator + 1);
            const expected = state === 'none' ? [] : [...new Set(state.split('+').map(name => {
              const trimmed = name.trim();
              return trimmed === 'ctrl' ? 'control' : trimmed;
            }))].sort();
            cachedStateRules.push({keyName, expected});
          }
          catch (error) {}
          continue;
        }
        const chord = key.toLowerCase().split('+').map(part => part.trim());
        if ((chord.length > 1 && chord.every(part => MODIFIER_ALIASES[part])) ||
            (chord.length === 1 && MODIFIER_ALIASES[chord[0]])) {
          cachedChordRules.push(chord);
        }
      }
    }
  };
  const shouldBlockKey = e => {
    syncKeyCaches();
    const keyStr = String(e.key);
    const keyLower = keyStr.toLowerCase();
    try {
      const modifiers = MODIFIER_NAMES.filter(name => e.getModifierState?.(name));
      if (cachedKeyStates.some(rule => rule.key === keyStr &&
          sameStringArray(rule.modifiers || [], modifiers))) {
        return true;
      }
      if (cachedEvents.some(event => event.type === e.type &&
          event.key === keyStr &&
          event.code === String(e.code) &&
          Number(event.keyCode) === Number(e.keyCode) &&
          Number(event.location || 0) === Number(e.location || 0) &&
          sameStringArray(event.modifiers || [], modifiers))) {
        return true;
      }
    }
    catch (error) {}
    if (cachedBlockedKeys.has(keyLower) ||
        cachedBlockedKeys.has(String(e.code).toLowerCase()) ||
        cachedBlockedKeys.has(String(e.keyCode))) {
      return true;
    }
    const hasModifier = name => {
      const modifier = MODIFIER_ALIASES[name];
      if (!modifier) return false;
      try {
        if (e.getModifierState && e.getModifierState(modifier[0])) return true;
      }
      catch (error) {}
      return Boolean(e[modifier[1]]);
    };
    if (cachedStateRules.length > 0) {
      const active = MODIFIER_KEYS.filter(hasModifier);
      for (const rule of cachedStateRules) {
        if (rule.keyName === keyLower && sameStringArray(rule.expected, active)) return true;
      }
    }
    for (const chord of cachedChordRules) {
      if (chord.every(hasModifier)) return true;
    }
    try {
      return cachedBlockedKeys.has('altgraph') && e.getModifierState('AltGraph');
    }
    catch (error) {
      return false;
    }
  };

  const onkey = e => {
    if (
      port.dataset.enabled === 'true' &&
      port.dataset.keyboard !== 'false' &&
      shouldBlockKey(e)
    ) {
      return block(e);
    }
  };
  window.addEventListener('keydown', onkey, true);
  window.addEventListener('keypress', onkey, true);
  window.addEventListener('keyup', onkey, true);

  /* requestAnimationFrame */
  let lastTime = 0;
  window.requestAnimationFrame = new Proxy(window.requestAnimationFrame, {
    apply(target, self, args) {
      if (port.dataset.enabled === 'true' && original('hidden')) {
        const currTime = Date.now();
        const timeToCall = Math.max(0, 16 - (currTime - lastTime));
        const id = setTimeout(function() {
          args[0](performance.now());
        }, timeToCall);
        lastTime = currTime + timeToCall;
        return id;
      }
      else {
        return Reflect.apply(target, self, args);
      }
    }
  });
  window.cancelAnimationFrame = new Proxy(window.cancelAnimationFrame, {
    apply(target, self, args) {
      if (port.dataset.enabled === 'true' && original('hidden')) {
        clearTimeout(args[0]);
      }
      return Reflect.apply(target, self, args);
    }
  });
}
})();
