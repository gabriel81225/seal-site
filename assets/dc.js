/* Runtime minimo: transforma o molde da pagina em interface viva. */
(function () {
  'use strict';
  var h = preact.h, Fragment = preact.Fragment, render = preact.render;
  var HOLE = /\{\{\s*([\w$.]+)\s*\}\}/g;
  var ONE = /^\s*\{\{\s*([\w$.]+)\s*\}\}\s*$/;
  var BOOL = { controls: 1, muted: 1, loop: 1, autoplay: 1, disabled: 1, checked: 1, open: 1, hidden: 1, required: 1, readonly: 1, multiple: 1, selected: 1, novalidate: 1, inert: 1 };

  function look(scope, path) {
    if (path === 'true') return true;
    if (path === 'false') return false;
    var parts = path.split('.');
    var v = scope;
    for (var i = 0; i < parts.length; i++) {
      if (v == null) return undefined;
      v = v[parts[i]];
    }
    return v;
  }
  function txt(v) {
    return v == null || v === false || v === true ? '' : String(v);
  }
  function parts(str) {
    var out = [], last = 0, m;
    HOLE.lastIndex = 0;
    while ((m = HOLE.exec(str))) {
      if (m.index > last) out.push(str.slice(last, m.index));
      out.push({ p: m[1] });
      last = m.index + m[0].length;
    }
    if (last < str.length) out.push(str.slice(last));
    return out;
  }
  function fill(ps, scope) {
    var s = '';
    for (var i = 0; i < ps.length; i++) s += typeof ps[i] === 'string' ? ps[i] : txt(look(scope, ps[i].p));
    return s;
  }

  function compile(node) {
    if (node.nodeType === 3) {
      var t = node.nodeValue;
      if (t.indexOf('{{') < 0) return { k: 't', s: t };
      return { k: 'x', ps: parts(t) };
    }
    if (node.nodeType !== 1) return null;
    var tag = node.localName;
    var kids = [];
    for (var c = node.firstChild; c; c = c.nextSibling) {
      var n = compile(c);
      if (n) kids.push(n);
    }
    if (tag === 'sc-if') {
      var mv = ONE.exec(node.getAttribute('value') || '');
      return { k: 'if', p: mv ? mv[1] : 'false', kids: kids };
    }
    if (tag === 'sc-for') {
      var ml = ONE.exec(node.getAttribute('list') || '');
      return { k: 'for', p: ml ? ml[1] : '', as: node.getAttribute('as') || 'item', kids: kids };
    }
    var type = (node.getAttribute('type') || '').toLowerCase();
    var attrs = [];
    for (var i = 0; i < node.attributes.length; i++) {
      var a = node.attributes[i];
      var name = a.name, val = a.value;
      if (name === 'xmlns' || name.indexOf('hint-') === 0) continue;
      var one = ONE.exec(val);
      if (name.indexOf('on') === 0 && one) {
        var ev = name.slice(2).toLowerCase();
        if (ev === 'change' && (tag === 'textarea' || (tag === 'input' && type !== 'checkbox' && type !== 'radio' && type !== 'file'))) ev = 'input';
        attrs.push({ n: 'on' + ev, p: one[1] });
      } else if (one) {
        attrs.push({ n: name, p: one[1] });
      } else if (val.indexOf('{{') >= 0) {
        attrs.push({ n: name, ps: parts(val) });
      } else if (BOOL[name] && (val === '' || val === 'true' || val === name)) {
        attrs.push({ n: name, v: true });
      } else {
        attrs.push({ n: name, v: val });
      }
    }
    return { k: 'el', tag: tag, attrs: attrs, kids: kids };
  }

  function build(n, scope) {
    switch (n.k) {
      case 't': return n.s;
      case 'x': return fill(n.ps, scope);
      case 'if': return look(scope, n.p) ? buildKids(n.kids, scope) : null;
      case 'for': {
        var list = look(scope, n.p);
        if (!list || !list.length) return null;
        var out = [];
        for (var i = 0; i < list.length; i++) {
          var sc = Object.create(scope);
          sc[n.as] = list[i];
          out.push(h(Fragment, { key: i }, buildKids(n.kids, sc)));
        }
        return out;
      }
      default: {
        var props = {};
        for (var j = 0; j < n.attrs.length; j++) {
          var a = n.attrs[j];
          if (a.ps) props[a.n] = fill(a.ps, scope);
          else if (a.p) {
            var v = look(scope, a.p);
            if (v !== undefined && v !== null) props[a.n] = v;
          } else props[a.n] = a.v;
        }
        return h(n.tag, props, buildKids(n.kids, scope));
      }
    }
  }
  function buildKids(kids, scope) {
    if (!kids.length) return null;
    var out = new Array(kids.length);
    for (var i = 0; i < kids.length; i++) out[i] = build(kids[i], scope);
    return out;
  }

  function DCLogic(props) {
    this.props = props || {};
    this.state = {};
  }
  DCLogic.prototype.setState = function (patch, cb) {
    var host = this.__host;
    if (!host) {
      var p0 = typeof patch === 'function' ? patch(this.state, this.props) : patch;
      if (p0) this.state = Object.assign({}, this.state, p0);
      return;
    }
    host.queue.push([patch, cb]);
    if (!host.scheduled) {
      host.scheduled = true;
      Promise.resolve().then(host.flush);
    }
  };
  DCLogic.prototype.forceUpdate = function () { this.setState({}); };

  function mount(Logic, props) {
    var tpl = document.getElementById('dc-tpl');
    var root = document.getElementById('dc-root');
    var ast = [];
    for (var c = tpl.content.firstChild; c; c = c.nextSibling) {
      var n = compile(c);
      if (n) ast.push(n);
    }
    var logic = new Logic(props || {});
    if (!logic.props) logic.props = props || {};
    if (!logic.state) logic.state = {};
    var host = { queue: [], scheduled: false };
    function draw() {
      var vals = logic.renderVals() || {};
      render(h(Fragment, null, buildKids(ast, vals)), root);
    }
    host.flush = function () {
      host.scheduled = false;
      var q = host.queue;
      host.queue = [];
      var prev = logic.state;
      var next = Object.assign({}, prev);
      var cbs = [];
      for (var i = 0; i < q.length; i++) {
        var p = typeof q[i][0] === 'function' ? q[i][0](next, logic.props) : q[i][0];
        if (p) Object.assign(next, p);
        if (q[i][1]) cbs.push(q[i][1]);
      }
      logic.state = next;
      draw();
      if (logic.componentDidUpdate) logic.componentDidUpdate(logic.props, prev);
      for (var j = 0; j < cbs.length; j++) cbs[j].call(logic);
    };
    logic.__host = host;
    draw();
    if (logic.componentDidMount) logic.componentDidMount();
    window.addEventListener('pagehide', function (e) {
      if (!e.persisted && logic.componentWillUnmount) { try { logic.componentWillUnmount(); } catch (err) {} }
    });
    return logic;
  }

  window.DCLogic = DCLogic;
  window.DC = { mount: mount };
})();
