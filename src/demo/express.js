/**
 * Minimal Express-compatible Router for the browser demo.
 * Supports what server/ uses: use(path?, ...fns), get/post/put/patch/delete,
 * ":param" segments, nested routers, async handlers, and (err, req, res, next) error handlers.
 * The demo Vite build points `import { Router } from 'express'` in server/ at this file.
 */

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(path, end) {
  const keys = [];
  const src = path
    .split('/')
    .filter(Boolean)
    .map((seg) => {
      if (seg.startsWith(':')) {
        keys.push(seg.slice(1));
        return '([^/]+)';
      }
      return escape(seg);
    })
    .join('/');
  if (!src) return { re: end ? /^\/?$/ : /^/, keys };
  return { re: new RegExp(end ? `^/${src}/?$` : `^/${src}(?=/|$)`), keys };
}

function call(fn, err, req, res, next) {
  let ret;
  try {
    if (err) {
      if (fn.length !== 4) return next(err);
      ret = fn(err, req, res, next);
    } else {
      if (fn.length === 4) return next();
      ret = fn(req, res, next);
    }
  } catch (e) {
    return next(e);
  }
  if (ret && typeof ret.then === 'function') ret.then(undefined, next);
}

export function Router() {
  const stack = [];

  function router(req, res, out) {
    const basePath = req.path;
    const baseParams = req.params || {};
    let i = 0;
    function next(err) {
      req.path = basePath;
      req.params = baseParams;
      const layer = stack[i++];
      if (!layer) return out(err);
      if (layer.method && layer.method !== req.method) return next(err);
      const m = layer.re.exec(basePath);
      if (!m) return next(err);
      const params = { ...baseParams };
      layer.keys.forEach((k, j) => (params[k] = decodeURIComponent(m[j + 1])));
      req.params = params;
      if (!layer.method) {
        req.path = basePath.slice(m[0].length) || '/';
        return call(layer.fn, err, req, res, next);
      }
      if (err) return next(err);
      let k = 0;
      const step = (e) => {
        if (e) return next(e);
        const fn = layer.fns[k++];
        if (!fn) return next();
        call(fn, null, req, res, step);
      };
      step();
    }
    next();
  }

  router.use = (...args) => {
    const paths = typeof args[0] === 'string' || Array.isArray(args[0]) ? [].concat(args.shift()) : ['/'];
    for (const p of paths) for (const fn of args) stack.push({ ...compile(p, false), fn });
    return router;
  };
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    router[method] = (path, ...fns) => {
      stack.push({ ...compile(path, true), method: method.toUpperCase(), fns });
      return router;
    };
  }
  return router;
}

export default { Router };
