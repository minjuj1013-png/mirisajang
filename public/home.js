/* 홈 화면: 히어로 + 검색 카드 + 같은 페이지 결과 영역.
   결과는 페이지를 옮기지 않고 푸터 앞의 #result 에 그려요. 문구는 text.js 에 있어요. */
(function () {
  var React = window.React;
  var C = window.MiriSajang;
  var T = window.TEXT;
  var API = window.MSApi;
  var U = window.MSUI;
  var h = React.createElement;
  var useState = React.useState;
  var useEffect = React.useEffect;
  var useRef = React.useRef;
  var man = U.fm;

  var CAP_MIN = 500, CAP_MAX = 100000, BRAND_PAGE_SIZE = 4;
  var TONE_MAP = { orange: 'accent', lavender: 'brand', sage: 'teal', black: 'ink' }; // 서버의 로고 힌트 -> 도형 로고 색
  var FIT_MAP = { ok: 'fit', tight: 'tight', short: 'short' };
  // 각 가맹본부 공식 사이트에서 사용 중인 브랜드 이미지.
  var BRAND_LOGOS = {
    kyochon: 'kyochon.png', jaws: 'jaws.png', mega_mgc: 'mega_mgc.png', twoway: 'twoway.png',
    hansot: 'hansot.png', paris_baguette: 'paris_baguette.png', halmaek: 'halmaek.png', isaac_toast: 'isaac_toast.svg'
  };

  // 뒤로 갔다 와도 입력과 결과가 남도록 화면 밖에 잠시 보관해요(새로고침하면 사라져요).
  var saved = { form: { capital: null, region: { sido: '', sigungu: '' }, staff: '' }, res: { phase: 'idle' }, selected: null, filter: 'all', token: 0 };

  function brandName(n) { return String(n || '').replace(/\s*\(.*\)\s*$/, ''); } // 서버가 준 이름 뒤에 괄호 설명이 붙어 있으면 괄호 앞까지만 써요
  // 같은 조건으로 다시 제출해도 고친 값이 남도록 화면 밖에 보관해요(조건이 바뀌면 비워요).
  var ovStore = {};
  function inputKey(i) { return [i.capital, i.region, i.district || '', i.staff].join('|'); }
  function hasVals(o) { return Object.keys(o || {}).some(function (k) { return o[k] != null; }); }
  function markOf(r) { return r.phase === 'done' ? 'done' + r.token : (r.phase === 'idle' ? '' : r.phase + (r.run || 0)); }
  function brandInitial(n) { var p = brandName(n).split(' '); return p[p.length - 1].charAt(0); }
  function BrandLogo(props) {
    var brand = props.brand, failed = useState(false), logo = BRAND_LOGOS[brand.id];
    if (logo && !failed[0]) {
      return h('span', { className: 'brand-logo' }, h('img', {
        src: '/brand-logos/' + logo, alt: '', onError: function () { failed[1](true); }
      }));
    }
    var hint = brand.logo_hint || {};
    return h(C.ShapeLogo, { shape: hint.shape || 'circle', tone: TONE_MAP[hint.tone] || 'brand', initial: brandInitial(brand.name), size: props.size });
  }
  function statusOf(card) { return FIT_MAP[card.fit] || 'nodata'; }
  function statusBadge(card) {
    var s = statusOf(card);
    var tone = { fit: 'success', tight: 'warning', short: 'danger', nodata: 'neutral' }[s];
    var text = { fit: T.r.countText.ok, tight: T.r.countText.tight, short: T.r.countText.short, nodata: T.r.countText.insufficient }[s];
    return h(C.Badge, { tone: tone, size: 'md' }, text);
  }
  function publishedPrice(amount) { return U.fr(amount.low, amount.high); }
  function sourceLink(source) {
    return h('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer' }, source.name);
  }
  function budgetMoney(amount) { return U.won(amount); }
  function BudgetSteps(props) {
    return h(C.Card, { className: 'stack' },
      h('h4', { className: 'heading-3', style: { margin: 0 } }, '자본을 더하면 가능한 브랜드'),
      h('ul', { className: 'budget-steps' }, props.steps.map(function (step) {
        return h('li', { key: step.capital },
          h('strong', null, budgetMoney(step.additional) + ' 추가'),
          h('span', { className: 'body-sm ink-muted' }, '총 자본 ' + budgetMoney(step.capital)),
          h('span', { className: 'body-sm' }, '가능한 브랜드 ' + step.possible + '곳 (+' + step.added + '곳)'));
      })));
  }
  function BrandBudgetChart(props) {
    var cost = props.cost, capital = props.capital;
    function pct(amount) { return (100 * amount / props.max) + '%'; }
    return h('div', { className: 'brand-budget-chart', role: 'img',
      'aria-label': '내 자본 ' + budgetMoney(capital) + ', 공개 개설비 ' + publishedPrice(cost) },
      h('span', { className: 'ms-brand__k', 'aria-hidden': true }, '내 자본'),
      h('span', { className: 'brand-budget-chart__track', 'aria-hidden': true },
        h('span', { className: 'brand-budget-chart__fill', style: { width: pct(capital) } })),
      h('span', { className: 'ms-brand__k', 'aria-hidden': true }, '공개 개설비'),
      h('span', { className: 'brand-budget-chart__track', 'aria-hidden': true },
        h('span', { className: 'brand-budget-chart__fill brand-budget-chart__fill--cost', style: { width: pct(cost.high) } }),
        cost.high > cost.low ? h('span', { className: 'brand-budget-chart__range',
          style: { left: pct(cost.low), width: pct(cost.high - cost.low) } }) : null));
  }
  function capitalShortfall(card) {
    if (!card.gap) return null;
    if (card.fit === 'short') {
      return '공개 개설비까지 ' + publishedPrice({ low: card.gap.shortfall_low, high: card.gap.shortfall_high }) + ' 추가';
    }
    if (card.fit === 'tight') {
      return '공개 개설비 상한까지 ' + publishedPrice({ low: card.gap.shortfall_high, high: card.gap.shortfall_high }) + ' 추가';
    }
    return null;
  }
  function PublishedOpening(props) {
    var opening = props.opening, source = opening.source, royalty = opening.monthly_royalty;
    return h(C.Card, { className: 'detail-wide' },
      h('h4', { className: 'heading-3' }, '본사 공개 개설비'),
      h('p', { className: 'number-lg ms-num' }, publishedPrice(opening.total)),
      h('p', { className: 'body-sm ink-muted' }, opening.area + ' · ' + opening.tax),
      h('p', { className: 'body-sm' }, '내 자본 ' + U.won(props.capital) + ' · ' + opening.note),
      h('details', null,
        h('summary', null, '개설비 항목별 금액'),
        h('ul', { className: 'list-bullets' }, opening.items.map(function (item) {
          return h('li', { key: item.label }, item.label + ' ' + publishedPrice(item));
        }))),
      h('p', { className: 'body-sm' },
        royalty ? h(React.Fragment, null, '공개 월 로열티 ' + publishedPrice(royalty) + ' · ' + royalty.tax,
          opening.disclosure ? h(React.Fragment, null, ' · ', sourceLink(royalty.source)) : null) : '월 로열티 미확인',
        ' · 차액가맹금 미확인'),
      h('p', { className: 'body-sm' }, sourceLink(source),
        source.year ? ' · ' + source.year + '년 자료' : '', ' · ' + source.checked_at + ' 확인'));
  }
  function limitText(f) { return f.unit === '만 원' ? U.fr(f.min, f.max) : f.min + ' ~ ' + f.max + ' ' + f.unit; }

  // ---------- 개수 요약 막대 (글자 + 도형 + 무늬) ----------
  var ORDER = ['ok', 'tight', 'short', 'insufficient'];
  function StatusBar(props) {
    var counts = props.counts || {};
    var label = T.r.countsLabel + ': ' + ORDER.map(function (k) { return T.r.countText[k] + ' ' + (counts[k] || 0) + '개'; }).join(', ');
    return h('div', { className: 'sbar' },
      h('div', { className: 'sbar__bar', role: 'img', 'aria-label': label },
        ORDER.map(function (k) {
          return counts[k] ? h('span', { key: k, className: 'sbar__seg sbar__seg--' + k, style: { flexGrow: counts[k] } }, counts[k]) : null;
        })),
      h('ul', { className: 'sbar__legend' }, ORDER.filter(function (k) { return counts[k]; }).map(function (k) {
        return h('li', { key: k }, h('span', { className: 'sbar__sw sbar__sw--' + k, 'aria-hidden': 'true' }), T.r.countText[k] + ' ', h('b', { className: 'ms-num' }, (counts[k] || 0) + '개'));
      })));
  }

  // ---------- 의견 질문 ----------
  function Feedback() {
    var ans = useState('');
    var resp = useState('');
    var st = useState('idle'); // idle | sending | done | fail
    var need = useState(false);
    function send() {
      if (!ans[0]) { need[1](true); var el = document.querySelector('input[name="similarity"]'); if (el) el.focus(); return; }
      need[1](false);
      st[1]('sending');
      var body = { type: 'similarity', answer: ans[0] };
      if (resp[0]) body.respondent = resp[0];
      API.feedback(body).then(function (r) { st[1](r.ok ? 'done' : 'fail'); });
    }
    return h(C.Card, { className: 'fb-card' },
      h('h3', { className: 'heading-2' }, T.fb.title),
      h('p', { className: 'body ink-muted', style: { margin: 0 } }, T.fb.lede),
      h('fieldset', { className: 'choices' },
        h('legend', { className: 'label' }, T.fb.legend),
        h('div', { className: 'choice-list' }, T.fb.options.map(function (o) {
          return h('label', { key: o.value, className: 'choice' },
            h('input', { type: 'radio', name: 'similarity', value: o.value, checked: ans[0] === o.value,
              onChange: function () { ans[1](o.value); need[1](false); if (st[0] !== 'idle') st[1]('idle'); } }),
            h('span', null, o.label));
        })),
        need[0] ? h('p', { className: 'field-error' }, '오류: ' + T.fb.need) : null),
      h('div', { className: 'fb-select' }, h(C.SelectField, {
        label: T.fb.respondent, hint: T.fb.respondentHint, placeholder: T.fb.respondentPlaceholder,
        options: T.fb.respondentOptions, value: resp[0], onChange: function (v) { resp[1](v); }
      })),
      h('div', null, h(C.Button, { variant: 'secondary', onClick: send, disabled: st[0] === 'sending' }, T.fb.send)),
      st[0] === 'done' ? h('div', { role: 'status' }, h(C.Notice, { tone: 'info' }, T.fb.done)) : null,
      st[0] === 'fail' ? h(C.Notice, { tone: 'danger' }, T.fb.fail) : null);
  }

  // ---------- 제목(포커스를 받을 수 있는 SectionHead) ----------
  function FocusHead(props) {
    useEffect(function () { var el = document.getElementById(props.id); if (el) el.setAttribute('tabindex', '-1'); });
    return h(C.SectionHead, { id: props.id, title: props.title, subtitle: props.subtitle });
  }

  // ---------- 결과 맨 아래: 프리미엄 리포트로 이어가기 ----------
  function ReportCta(props) {
    return h('section', { className: 'rcta', 'aria-labelledby': 'rcta-h' },
      h('h3', { className: 'ms-sr', id: 'rcta-h' }, T.cta.hidden),
      h(C.ListCard, {
        className: 'rcta__card', id: 'to-report', title: T.cta.title, description: T.cta.desc,
        tag: { tone: 'info', label: T.cta.tag }, onClick: function () { props.onGo(); },
        icon: h(C.Illustration, { name: 'report', size: 104 })
      }, h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, T.cta.extra)));
  }

  // ---------- 푸터 앞 빠른 이동 ----------
  function QuickSection() {
    return h('section', { className: 'section ms-band quick', 'aria-labelledby': 'quick-h' },
      h('div', { className: 'ms-container stack-lg' },
        h(C.SectionHead, { id: 'quick-h', title: T.home.moreTitle }),
        h('div', { className: 'tiles' }, T.home.tiles.map(function (t) {
          return h(C.RoundTile, { key: t.label, label: t.label, href: t.href, illustration: t.art, tone: t.tone });
        })),
        h('div', { className: 'quick-grid' }, T.home.moreCards.map(function (c) {
          return h(C.ListCard, {
            key: c.title, title: c.title, description: c.desc, href: c.href, tag: c.tag,
            icon: h(C.Illustration, { name: c.art, size: 72 })
          });
        }))));
  }

  // ---------- 선택한 브랜드 자세히 ----------
  function traceView(t) {
    var item = U.clean(t.item), note = '';
    if (/상한/.test(item) && /계수/.test(item)) { item = '인건비 상한'; note = '사람당 인건비의 위쪽 끝을 잡는 값이에요.'; }
    else if (item.indexOf('인건비 하한') === 0) { note = '최저임금으로 계산한 사람당 인건비의 아래쪽 끝이에요.'; }
    var status = U.clean(t.status);
    return { item: item, source: U.clean(t.source_name), year: t.year, status: status === '조건부' ? '확인 필요' : status, note: note };
  }

  function BrandDetail(props) {
    var opts = props.opts, input = props.input, card = props.card;
    var es = useState(props.initial || null);
    var est = es[0];
    var ls = useState(props.initial ? 'done' : 'loading'); // loading | done | fail  (처음 불러오기)
    var busy = useState('idle'); // idle | busy | done | fail  (다시 계산)
    var failMsg = useState('');
    var dk = inputKey(input) + ':' + card.id;
    var ov = useState(ovStore[dk] || {});       // { 항목키: 숫자 | null }
    var showTrace = useState(false);
    var ovRef = useRef(ovStore[dk] || {});
    var timer = useRef(null);
    var seq = useRef(0);
    var pendingKey = useRef(null);

    var fields = opts.editable_fields || [];
    function fieldOf(key) { return fields.filter(function (f) { return f.key === key; })[0]; }
    function basePayload() {
      var p = { brand_id: card.id, region: input.region, staff: input.staff, capital: input.capital };
      if (input.district) p.district = input.district;
      return p;
    }
    function errorOf(f, v) {
      if (v == null) return '';
      if (v < f.min || v > f.max) return T.d.errRange(limitText(f));
      return '';
    }

    useEffect(function () {
      var alive = true;
      if (props.initial) { if (hasVals(ovRef.current)) recalc(ovRef.current); return undefined; }
      API.estimate(basePayload()).then(function (r) {
        if (!alive) return;
        if (r.ok && r.data) { es[1](r.data); ls[1]('done'); if (hasVals(ovRef.current)) recalc(ovRef.current); } else { ls[1]('fail'); }
      });
      return function () { alive = false; };
    }, []);
    useEffect(function () { return function () { clearTimeout(timer.current); }; }, []);

    function recalc(values) {
      var nums = {};
      fields.forEach(function (f) { var v = values[f.key]; if (v != null && !errorOf(f, v)) nums[f.key] = v; });
      var payload = basePayload();
      if (Object.keys(nums).length) payload.overrides = nums;
      seq.current += 1;
      var mine = seq.current;
      busy[1]('busy');
      if (pendingKey.current) { API.event('override_changed', { field: pendingKey.current }); pendingKey.current = null; }
      API.estimate(payload).then(function (r) {
        if (mine !== seq.current) return; // 더 새 요청이 있으면 이 답은 버려요
        if (r.ok && r.data) { es[1](r.data); busy[1]('done'); failMsg[1](''); }
        else { busy[1]('fail'); failMsg[1]((r.data && r.data.error && r.data.error.message) || T.d.recalcFail); }
      });
    }
    function edit(key, v) {
      var next = Object.assign({}, ovRef.current);
      next[key] = v;
      ovRef.current = next;
      ovStore[dk] = next;
      ov[1](next);
      pendingKey.current = key;
      clearTimeout(timer.current);
      timer.current = setTimeout(function () { recalc(ovRef.current); }, 400); // 입력을 멈추고 0.4초 뒤에 계산
    }
    function revertAll() {
      clearTimeout(timer.current);
      ovRef.current = {};
      ovStore[dk] = {};
      ov[1]({});
      pendingKey.current = null;
      recalc({});
      var el = document.getElementById('ov-' + (fields[0] && fields[0].key)); if (el) el.focus();
    }

    var head = h('div', { className: 'detail__head' },
      h(BrandLogo, { key: card.id, brand: card, size: 'md' }),
      h('div', null,
        h('h3', { className: 'heading-2', id: 'detail-title', tabIndex: -1 }, brandName(card.name)),
        h('div', { className: 'detail__tags' }, h(C.Badge, { tone: 'neutral' }, card.industry || ''), statusBadge(card))));
    if (ls[0] === 'loading') return h('div', { className: 'detail' }, head, h(C.Skeleton, { lines: 4, label: T.d.loading }));
    if (ls[0] === 'fail' || !est) return h('div', { className: 'detail' }, head, h(C.Notice, { tone: 'danger' }, T.d.fail));

    var overridden = est.overridden || [];
    var overNames = overridden.map(function (k) { var f = fieldOf(k); return f ? f.label : k; });
    var insufficient = est.status === 'insufficient';
    var missing = est.missing || [];
    var fieldLabels = fields.map(function (f) { return f.label; });
    var otherMissing = missing.filter(function (m) { return fieldLabels.indexOf(m) < 0; });
    var labor = est.labor, be = est.breakeven, acc = est.accuracy || { level: 0 };
    var basis = overridden.length ? ' · ' + T.d.editedBasis : '';
    var vals = ov[0];
    var anyEdited = fields.some(function (f) { return vals[f.key] != null; });
    var hasErr = fields.some(function (f) { return errorOf(f, vals[f.key]); });
    var assumed = vals.monthly_sales != null && !errorOf(fieldOf('monthly_sales') || { min: 0, max: 0 }, vals.monthly_sales) ? vals.monthly_sales : undefined;
    var statusLine = busy[0] === 'busy' ? T.d.recalcBusy : (busy[0] === 'done' && overridden.length ? T.d.recalcDone : '');

    var breakEl;
    if (be && be.low != null && be.high != null) {
      breakEl = h(C.BreakevenGauge, { low: be.low, high: be.high, assumed: assumed, title: T.d.breakTitle });
    } else if (!insufficient) { // 비용 비율이 너무 높아 계산이 안 되는 경우: '자료 부족'이 아니라 이유를 알려요
      breakEl = h('div', null, h('p', { className: 'ms-chart__title' }, T.d.breakTitle), h(C.Badge, { tone: 'warning' }, '계산할 수 없어요'), h('p', { className: 'body-sm', style: { margin: '8px 0 0' } }, T.d.breakFail));
    } else {
      breakEl = h(C.BreakevenGauge, { title: T.d.breakTitle });
    }

    // 값 고치기 / 출처 / 용어 (숫자가 있을 때와 없을 때 모두 같은 모양으로 써요)
    var editCard = h(C.Card, { tone: 'emphasis', className: 'edit-card' },
      h('h4', { className: 'heading-2', style: { margin: 0 } }, T.d.editTitle),
      h('p', { className: 'body ink-muted', style: { margin: 0 } }, T.d.editLede),
      h(C.Notice, { tone: 'info' }, T.d.notSaved),
      anyEdited ? h('div', null, h(C.Button, { variant: 'secondary', size: 'sm', onClick: revertAll }, T.d.revertAll)) : null,
      h('div', { className: 'edit-grid' }, fields.map(function (f) {
        var v = vals[f.key] == null ? null : vals[f.key];
        var err = errorOf(f, v);
        var edited = v != null && !err;
        var isMissing = missing.indexOf(f.label) >= 0;
        return h('div', { key: f.key, className: 'edit-item' },
          h(C.NumberField, {
            id: 'ov-' + f.key, label: f.label, unit: f.unit, value: v, placeholder: T.d.defaultPlaceholder,
            error: err ? '오류: ' + err : undefined,
            hint: (isMissing && !otherMissing.length ? T.d.missingHint + ' ' : '') + '허용 범위 ' + limitText(f) + '. ' + T.d.numOnly,
            onChange: function (n) { edit(f.key, n); }
          }),
          edited ? h('div', { className: 'edit-item__tag' },
            h(C.Badge, { tone: 'neutral' }, T.d.editedBadge),
            h(C.Button, { variant: 'link', size: 'sm', onClick: function () { edit(f.key, null); var el = document.getElementById('ov-' + f.key); if (el) el.focus(); } }, T.d.revert)) : null);
      })),
      h('div', { role: 'status', className: 'body-sm' }, statusLine ? h('div', { className: 'ink-muted' }, statusLine) : null, hasErr ? h('div', null, T.d.skippedErr) : null),
      busy[0] === 'fail' ? h(C.Notice, { tone: 'danger' }, failMsg[0]) : null);

    // 출처: 출처·상태가 같은 항목은 한 줄로 묶고, 다른 항목(인건비 하한 등)만 따로 보여 줘요.
    var groups = {}, order = [];
    (est.trace || []).forEach(function (raw) {
      var t = traceView(raw), k = t.source + '|' + t.status + '|' + t.year + '|' + t.note;
      if (!t.note) { if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(t); } else { order.push(t); }
    });
    function dl(rows) {
      var kids = [];
      rows.forEach(function (r, j) { kids.push(h('dt', { key: 't' + j, className: 'body-sm ink-muted' }, r[0]), h('dd', { key: 'd' + j, className: 'body' }, r[1])); });
      return h('dl', null, kids);
    }
    var traceBlock = showTrace[0] ? h('div', { 'aria-live': 'polite', className: 'trace-wrap' },
      h('p', { className: 'body-sm ink-muted', style: { margin: '0 0 8px' } }, T.d.sourceLede),
      h('ul', { className: 'trace' }, order.map(function (o, i) {
        if (typeof o === 'string') {
          var g = groups[o], f0 = g[0];
          var rows = [['항목', g.map(function (x) { return x.item; }).join(', ')]];
          if (f0.source) rows.push(['출처', f0.source]);
          if (f0.year != null) rows.push([T.d.sourceYear, f0.year + '년']);
          rows.push([T.d.sourceStatus, f0.status]);
          return h('li', { key: i }, g.length > 1 ? h('p', { className: 'body-sm ink-muted', style: { margin: '0 0 4px' } }, T.d.sourceGroup(g.length)) : null, dl(rows));
        }
        var rows2 = [['항목', o.item], ['출처', o.source]];
        if (o.year != null) rows2.push([T.d.sourceYear, o.year + '년']);
        rows2.push([T.d.sourceStatus, o.status]);
        if (o.note) rows2.push(['설명', o.note]);
        return h('li', { key: i }, dl(rows2));
      }))) : null;
    var tail = [
      h('div', { className: 'row', key: 'src' },
        h(C.Button, { variant: 'link', onClick: function () { showTrace[1](!showTrace[0]); } }, showTrace[0] ? T.d.sourceClose : T.d.sourceOpen)),
      traceBlock ? h(React.Fragment, { key: 'trace' }, traceBlock) : null,
      h('div', { className: 'glossary', key: 'gl' },
        h('h4', { className: 'heading-3', style: { margin: 0 } }, T.d.glossaryTitle),
        h('p', { className: 'body-sm ink-muted', style: { margin: '4px 0 8px' } }, T.d.glossaryLede),
        h(U.Glossary, { terms: U.buildGlossary(opts) }))
    ];

    // 숫자를 만들지 않은 상태: '자료 부족'을 되풀이하지 않고, 없는 항목과 이유를 설명해요.
    if (insufficient) {
      var brandCause = otherMissing.length > 0;
      return h('div', { className: 'detail' },
        head,
        est.opening_cost ? h('div', { className: 'detail-grid' }, h(PublishedOpening, { opening: est.opening_cost, capital: input.capital })) : null,
        h(C.Notice, { tone: 'info', title: T.d.noNumbersTitle },
          h('div', null, T.d.noNumbersList),
          missing.length ? h('div', null, T.d.noNumbersMissing(missing)) : null,
          h('div', null, brandCause ? T.d.causeBrand : T.d.causeRegion)),
        labor ? h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, T.d.laborRef(U.fr(labor.low, labor.high), U.wonText(labor.min_wage_monthly_won))) : null,
        h(C.Notice, { tone: 'warn' }, T.d.contract),
        h(C.Notice, { tone: 'info', title: T.d.toReportTitle },
          h('p', { style: { margin: '0 0 12px' } }, T.d.toReportBody),
          h(C.Button, { variant: 'secondary', pill: true, size: 'sm', onClick: function () { props.onGoReport(card.id); } }, T.d.toReportBtn)),
        brandCause ? null : editCard,
        tail);
    }

    var districtPicked = input.district && input.district !== '__all';
    return h('div', { className: 'detail' },
      head,
      est.status === 'ok_user_values' ? h(C.Notice, { tone: 'info', title: T.d.userValuesTitle }, T.d.userValues) : null,
      overridden.length ? h(C.Notice, { tone: 'info', title: T.d.editedTitle }, T.d.editedBody(overNames)) : null,
      h('div', { className: 'detail-grid' },
        est.opening_cost ? h(PublishedOpening, { opening: est.opening_cost, capital: input.capital }) : null,
        h(C.Card, { className: 'detail-wide' },
          est.profit
            ? h(C.RangeFigure, { label: T.d.profit, low: est.profit.low, high: est.profit.high, size: 'lg', note: T.d.profitNote + basis })
            : h(C.RangeFigure, { label: T.d.profit, size: 'lg' }),
          est.profit ? h(C.RangeBar, { low: est.profit.low, high: est.profit.high, title: T.d.profit + ' 범위' }) : null,
          est.profit && est.profit.low < 0 && est.profit.high > 0 ? h('p', { className: 'body', style: { margin: 0 } }, T.d.mixed) : null),
        est.opening_cost ? null : h(C.Card, null,
          h(C.CapitalFitBar, { low: est.startup_cost ? est.startup_cost.low : undefined, high: est.startup_cost ? est.startup_cost.high : undefined, myCapital: input.capital, title: T.d.capitalTitle })),
        h(C.Card, null, breakEl, be && be.low != null ? h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, T.d.breakNote + basis) : null),
        h(C.Card, null,
          h(C.RangeFigure, labor
            ? { label: T.d.labor, low: labor.low, high: labor.high,
                note: h(React.Fragment, null,
                  T.d.laborNote(U.wonText(labor.min_wage_monthly_won), labor.min_wage_year) + (overridden.indexOf('wage_per_staff') >= 0 ? ' · ' + T.d.editedBasis : ''),
                  h('br'), U.clean(labor.owner_note || T.d.ownerNoteDefault)) }
            : { label: T.d.labor })),
        h(C.Card, null,
          h(C.AccuracyMeter, { level: acc.level, label: T.d.accLabel, texts: T.d.accTexts }),
          acc.level <= 1 ? h('p', { className: 'body-sm', style: { margin: '8px 0 0' } }, T.d.accLow) : null,
          districtPicked ? h('p', { className: 'body-sm ink-muted', style: { margin: '8px 0 0' } }, T.d.accDistrict) : null)),
      h(C.Notice, { tone: 'warn' }, T.d.contract),
      labor && labor.below_min_wage ? h(C.Notice, { tone: 'warn' }, T.d.belowMinWage) : null,
      h('div', { className: 'incl-grid' },
        h('div', null,
          h('h4', { className: 'heading-3', style: { margin: '0 0 8px' } }, est.opening_cost ? '월 손익 계산에 필요한 항목' : T.d.includedTitle),
          h('ul', { className: 'list-bullets' }, T.d.included.map(function (c, i) { return h('li', { key: i }, c); }))),
        h('div', null,
          h('h4', { className: 'heading-3', style: { margin: '0 0 8px' } }, T.d.excludedTitle),
          h('p', { className: 'body-sm ink-muted', style: { margin: '0 0 8px' } }, T.d.excludedLede),
          h('ul', { className: 'list-bullets' }, (props.excluded || []).map(function (c, i) { return h('li', { key: i }, U.clean(c)); })))),
      est.opening_cost ? null : h('p', { className: 'body-sm', style: { margin: 0 } }, T.d.paidNote + (props.brandNote ? ' ' + U.clean(props.brandNote) : '')),
      editCard,
      tail);
  }

  // ---------- 결과 영역 ----------
  function ResultSection(props) {
    var res = props.res, opts = props.opts;
    var step = useState(0);
    var limit = useState({}); // 필터별로 펼친 개수를 따로 기억해요
    var grid = useRef(null);
    useEffect(function () {
      if (res.phase !== 'loading') return undefined;
      step[1](0);
      var t1 = setTimeout(function () { step[1](1); }, 450);
      var t2 = setTimeout(function () { step[1](2); }, 950);
      return function () { clearTimeout(t1); clearTimeout(t2); };
    }, [res.phase, res.input]);

    var body;
    if (res.phase === 'loading') {
      body = h('div', { className: 'stack-lg' },
        h(FocusHead, { id: 'result-title', title: T.r.loadingTitle }),
        h(C.ProgressSteps, { steps: T.r.steps, current: step[0], label: T.r.stepsLabel }),
        h('div', { className: 'brand-grid' }, [0, 1, 2].map(function (i) { return h(C.Card, { key: i }, h(C.Skeleton, { lines: 4 })); })));
    } else if (res.phase === 'error') {
      body = h('div', { className: 'stack-lg' },
        h(FocusHead, { id: 'result-title', title: T.r.failTitle }),
        h(C.Notice, { tone: 'danger' }, T.loadFail),
        h('div', null, h(C.Button, { variant: 'secondary', onClick: props.onRetry }, T.retry)));
    } else {
      var d = res.data;
      var cards = d.brands || [];
      var counts = d.counts || {};
      var geo = d.geo || {};
      var filter = props.filter !== 'all' && !(props.filter === 'insufficient' ? counts.insufficient : counts[props.filter]) ? 'all' : props.filter;
      var allMissing = cards.length > 0 && counts.insufficient === cards.length;
      var filtered = cards.filter(function (c) {
        if (filter === 'all') return true;
        if (filter === 'insufficient') return !c.fit;
        return c.fit === filter;
      });
      var curLimit = limit[0][filter] || BRAND_PAGE_SIZE;
      var shown = filtered.slice(0, curLimit);
      var remaining = filtered.length - shown.length;
      var budgetSteps = d.capital_steps || [];
      function showMore() {
        var nl = Object.assign({}, limit[0]); nl[filter] = curLimit + BRAND_PAGE_SIZE; limit[1](nl);
        if (remaining <= BRAND_PAGE_SIZE) {
          requestAnimationFrame(function () {
            var next = grid.current && grid.current.children[shown.length];
            var button = next && next.querySelector('button');
            if (button) button.focus();
          });
        }
      }
      var maxHigh = cards.reduce(function (a, c) {
        var cost = c.opening_cost ? c.opening_cost.total : c.startup_cost;
        return cost ? Math.max(a, cost.high) : a;
      }, 0);
      var scaleMax = Math.max(maxHigh, d.capital) * 1.1;
      var sel = cards.filter(function (c) { return c.id === props.selected; })[0];
      var regionText = geo.region_label || '';
      if (geo.district_label && geo.district_code && geo.district_code !== '__all') regionText += ' ' + geo.district_label;
      var filterOpts = [{ value: 'all', label: T.r.filterAll, count: cards.length }].concat(ORDER.map(function (k) {
        return { value: k, label: T.r.countText[k], count: counts[k] || 0, disabled: !counts[k] };
      }));
      function toCards() { var g = document.getElementById('brand-grid'); U.scrollToEl(g); var b = g && g.querySelector('button'); if (b) setTimeout(function () { b.focus({ preventScroll: true }); }, 400); }
      if (allMissing) { // 모든 브랜드가 자료 부족이면 숫자 대신 안내만 보여 줘요
        body = h('div', { className: 'stack-lg' },
          h(FocusHead, { id: 'result-title', title: T.r.title }),
          h('div', { className: 'stack' },
            h('ul', { className: 'chips-static', 'aria-label': '내 조건' },
              h('li', null, T.r.chipCapital(U.won(d.capital))), h('li', null, regionText), h('li', null, T.r.chipStaff(d.staff))),
            h(C.Notice, { tone: 'info', title: T.r.allMissingTitle }, T.r.allMissing),
            h('div', null, h(C.Button, { variant: 'secondary', onClick: props.onChange }, T.r.changeRegion))));
        return h('section', { id: 'result', className: 'result ms-band', 'aria-labelledby': 'result-title' }, h('div', { className: 'ms-container' }, body));
      }
      body = h('div', { className: 'stack-lg' },
        h(FocusHead, { id: 'result-title', title: T.r.title }),
        h('div', { className: 'result__top' },
          h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, T.r.refreshNote),
          h(C.Button, { variant: 'secondary', size: 'sm', pill: true, onClick: props.onChange }, T.r.change)),
        // 1. 내 조건 요약
        h('div', { className: 'stack' },
          h('ul', { className: 'chips-static', 'aria-label': '내 조건' },
            h('li', null, T.r.chipCapital(U.won(d.capital))),
            h('li', null, regionText),
            h('li', null, T.r.chipStaff(d.staff))),
          h(C.DataStatus, { kind: 'partial' }, opts.dev_notice),
          h(C.Notice, { tone: 'info' }, T.r.regionNote)),
        // 2. 개수 요약 + 필터
        h('div', { className: 'stack' },
          h('h3', { className: 'heading-2' }, T.r.summaryTitle(counts.ok || 0)),
          h('p', { className: 'body ink-muted', style: { margin: 0 } }, T.r.summaryLede),
          h(StatusBar, { counts: counts }),
          h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, T.r.fitNote),
          budgetSteps.length ? h(BudgetSteps, { steps: budgetSteps }) : null,
          h(C.PillChips, { label: T.r.filterLabel, options: filterOpts, value: filter, onChange: function (value) {
            props.setFilter(value);
          } })),
        // 3. 카드 목록
        h('div', { className: 'stack' },
          h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, T.r.cardHint),
          shown.length
            ? h('div', { ref: grid, id: 'brand-grid', className: 'brand-grid', role: 'list', 'aria-label': T.r.gridLabel }, shown.map(function (c) {
              var opening = c.opening_cost;
              return h('div', { key: c.id, role: 'listitem' }, h(C.BrandCard, {
                id: c.id, name: brandName(c.name), category: c.industry, logo: h(BrandLogo, { brand: c }),
                capital: opening ? opening.total : c.startup_cost,
                capitalLabel: opening ? '본사 공개 개설비' : undefined,
                capitalText: opening ? publishedPrice(opening.total) : undefined,
                capitalNote: opening ? opening.area + ' · ' + opening.tax : undefined,
                capitalChart: opening ? h(React.Fragment, null, h(BrandBudgetChart, { cost: opening.total, capital: d.capital, max: scaleMax }),
                  c.summary && !c.summary.profit && c.summary.missing && c.summary.missing.length ? h('p', { className: 'body-sm ink-muted card-reason' }, T.r.noProfitReason(c.summary.missing)) : null) : null,
                capitalGap: opening ? capitalShortfall(c) : null,
                statusText: opening ? T.r.countText[c.fit || 'insufficient'] : undefined,
                netProfit: c.summary && c.summary.profit ? { low: c.summary.profit.low, high: c.summary.profit.high } : null,
                myCapital: d.capital, status: statusOf(c), scaleMax: scaleMax,
                selected: props.selected === c.id, onSelect: props.onPick
              }));
            }))
            : h('p', { className: 'body' }, T.r.filterNone),
          remaining > 0 ? h('div', { className: 'brand-more' }, h(C.Button, {
            variant: 'secondary', onClick: showMore
          }, '브랜드 더보기 (+' + Math.min(BRAND_PAGE_SIZE, remaining) + '곳)')) : null),
        // 4. 자세히
        h('section', { id: 'detail', className: 'detail-section', 'aria-labelledby': 'detail-heading' },
          h('div', { className: 'result__top' }, h('h3', { className: 'heading-2', id: 'detail-heading' }, T.d.title),
            h(C.Button, { variant: 'link', onClick: toCards }, T.r.toCards)),
          sel && filtered.indexOf(sel) < 0 ? h(C.Notice, { tone: 'info' }, T.r.hiddenByFilter) : null,
          sel
            ? h(BrandDetail, {
              key: inputKey(res.input) + ':' + sel.id, card: sel, opts: opts, input: res.input,
              initial: res.initial && res.initial.id === sel.id ? res.initial.data : null,
              excluded: d.excluded_costs, brandNote: d.brand_note, onGoReport: props.onGoReport
            })
            : h('p', { className: 'body' }, T.d.pickNone)),
        // 5. 의견
        h(Feedback, null),
        // 6. 결과 맨 아래: 프리미엄 리포트로 이어가기
        h(ReportCta, { onGo: props.onGoReport }));
    }
    return h('section', { id: 'result', className: 'result ms-band', 'aria-labelledby': 'result-title' },
      h('div', { className: 'ms-container' }, body));
  }

  // ---------- 홈 ----------
  function ScreenHome(props) {
    var opts = props.opts;
    var fs = useState(saved.form);
    var form = fs[0];
    var es = useState({});
    var errors = es[0];
    var rs = useState(saved.res);
    var res = rs[0];
    var ss = useState(saved.selected);
    var selected = ss[0];
    var fl = useState(saved.filter);
    var live = useState('');
    var srv = useState('');
    var seq = useRef(saved.run || 0);
    var scrolled = useRef(markOf(saved.res)); // 이미 스크롤한 상태(다시 들어왔을 때는 스크롤하지 않아요)

    useEffect(function () { saved.form = form; }, [form]);
    useEffect(function () { saved.res = res; saved.token = res.token || saved.token; }, [res]);
    useEffect(function () { saved.selected = selected; }, [selected]);
    useEffect(function () { saved.filter = fl[0]; }, [fl[0]]);

    // 지역 목록: { 시·도 이름: [시·군·구 글자...] }
    var regionObj = {};
    function dispName(r) { return r.name + (r.accuracy_level === 0 ? T.s1.pending : ''); } // 손익 자료가 없는 지역은 이름 뒤에 표시해요(선택은 가능)
    opts.regions.forEach(function (r) { regionObj[dispName(r)] = r.children.map(function (c) { return c.label; }); });
    function regionByName(name) { return opts.regions.filter(function (r) { return dispName(r) === name; })[0]; }

    function touch(field) {
      if (API.onceFlag('input_started')) API.event('input_started');
      API.event('field_set', { field: field });
    }
    function clearErr(key) { if (errors[key]) { var n = Object.assign({}, errors); delete n[key]; es[1](n); } srv[1](''); }
    function setCapital(v) {
      fs[1](Object.assign({}, form, { capital: v }));
      var n = Object.assign({}, errors); delete n.capital;
      if (v != null && v > CAP_MAX) n.capital = '오류: ' + T.s1.errCapital;
      es[1](n); srv[1]('');
      touch('capital');
    }
    function setRegion(v) {
      var field = v.sido !== form.region.sido ? 'region' : 'district';
      fs[1](Object.assign({}, form, { region: { sido: v.sido, sigungu: v.sigungu } }));
      clearErr('region'); touch(field);
    }
    function setStaff(v) { fs[1](Object.assign({}, form, { staff: v })); clearErr('staff'); touch('staff'); }

    function focusFirst(map) {
      var order = ['capital', 'region', 'staff'];
      var first = order.filter(function (k) { return map[k]; })[0];
      if (!first) return;
      setTimeout(function () {
        var el = first === 'capital' ? document.getElementById('ms-capital') : first === 'staff' ? document.getElementById('ms-staff') : document.querySelector('.search-region select');
        if (el) el.focus();
      }, 0);
    }

    function runRecommend(payload) {
      seq.current += 1;
      var mine = seq.current;
      saved.run = mine;
      rs[1]({ phase: 'loading', input: payload, token: saved.token, run: mine });
      live[1](T.r.loadingLive);
      API.recommend(payload).then(function (r) {
        if (mine !== seq.current) return;
        if (!(r.ok && r.data)) {
          var err = r.data && r.data.error;
          if (err && err.fields) { // 서버가 알려 준 칸별 오류를 검색 카드에 표시해요
            var map = { capital: 'capital', region: 'region', district: 'region', staff: 'staff' };
            var ne = {};
            Object.keys(err.fields).forEach(function (k) { if (map[k]) ne[map[k]] = '오류: ' + err.fields[k]; });
            es[1](ne); focusFirst(ne);
            rs[1](saved.res && saved.res.phase === 'done' ? saved.res : { phase: 'idle' });
            live[1]('');
            if (!Object.keys(ne).length) srv[1](err.message || T.loadFail);
            return;
          }
          rs[1]({ phase: 'error', input: payload, token: saved.token, run: mine });
          live[1]('');
          return;
        }
        var data = r.data;
        var cards = data.brands || [];
        var pickCard = cards.filter(function (c) { return c.fit === 'ok' || c.fit === 'tight'; })[0]
          || cards.filter(function (c) { return c.fit === 'short'; })[0] || null; // 기본으로 열어 둘 브랜드(정렬 1순위)
        var finish = function (initial) {
          if (mine !== seq.current) return;
          var token = (saved.token || 0) + 1;
          saved.token = token;
          rs[1]({ phase: 'done', input: payload, data: data, initial: initial, token: token });
          var key = inputKey(payload);
          var same = saved.lastKey === key && saved.selected;
          saved.lastKey = key;
          if (!same) { ovStore = {}; ss[1](pickCard ? pickCard.id : null); fl[1]('all'); } // 같은 조건이면 선택·필터·고친 값을 유지해요
          var c = data.counts || {}, g = data.geo || {};
          API.event('recommend_viewed', { region: g.region_code || payload.region, district: g.district_code || 'all', fit_ok: c.ok || 0, fit_tight: c.tight || 0, fit_short: c.short || 0, fit_insufficient: c.insufficient || 0 });
          if (API.onceFlag('result_viewed')) API.event('result_viewed', { region: payload.region, choice: 'recommend', status: 'ok' });
        };
        if (!pickCard) { finish(null); return; }
        var p = { brand_id: pickCard.id, region: payload.region, staff: payload.staff, capital: payload.capital };
        if (payload.district) p.district = payload.district;
        API.estimate(p).then(function (er) { finish(er.ok && er.data ? { id: pickCard.id, data: er.data } : null); });
      });
    }

    function submit() {
      var e = {};
      var cap = form.capital;
      if (cap == null || !(cap >= CAP_MIN && cap <= CAP_MAX)) e.capital = '오류: ' + T.s1.errCapital;
      if (!form.region.sido) e.region = '오류: ' + T.s1.errRegion;
      if (form.staff === '' || form.staff == null) e.staff = '오류: ' + T.s1.errStaff;
      var keys = Object.keys(e);
      if (keys.length) {
        es[1](e); srv[1]('');
        API.event('input_error', { fields: keys });
        focusFirst(e);
        return;
      }
      es[1]({}); srv[1]('');
      var payload = { capital: cap, region: regionByName(form.region.sido).code, staff: parseInt(form.staff, 10) };
      if (form.region.sigungu) {
        var child = regionByName(form.region.sido).children.filter(function (c) { return c.label === form.region.sigungu; })[0];
        if (child) payload.district = child.value;
      }
      runRecommend(payload);
    }

    // 로딩·오류·완성 어느 때든 #result 로 부드럽게 스크롤하고 제목으로 포커스를 옮겨요(해시는 그대로).
    useEffect(function () {
      var mark = markOf(res);
      if (!mark || mark === scrolled.current) return undefined;
      scrolled.current = mark;
      if (res.phase === 'done') live[1](T.r.live);
      if (res.phase === 'error') live[1](T.loadFail);
      var raf = requestAnimationFrame(function () {
        U.scrollToEl(document.getElementById('result'));
        var t = document.getElementById('result-title');
        if (t) t.focus({ preventScroll: true });
      });
      return function () { cancelAnimationFrame(raf); };
    }, [res.phase, res.token, res.run]);

    function pick(id) {
      ss[1](id);
      API.event('brand_picked', { brand_id: id });
      setTimeout(function () {
        U.scrollToEl(document.getElementById('detail'));
        var t = document.getElementById('detail-title'); if (t) t.focus({ preventScroll: true });
      }, 80);
    }
    function backToSearch() {
      U.scrollToEl(document.getElementById('search'));
      setTimeout(function () { var el = document.getElementById('ms-capital'); if (el) el.focus({ preventScroll: true }); }, 400);
    }

    useEffect(function () { // 서비스 소개에서 '비교해 보기'로 오면 검색 카드로 안내해요
      if (!U.nav.focusSearch) return undefined;
      U.nav.focusSearch = false;
      var tm = setTimeout(function () { U.scrollToEl(document.getElementById('search')); var el = document.getElementById('ms-capital'); if (el) el.focus({ preventScroll: true }); }, 250);
      return function () { clearTimeout(tm); };
    }, []);
    function goReport(brandId) { // 현재 입력과 고른 브랜드를 리포트 화면으로 가져가요
      var pick = typeof brandId === 'string' ? brandId : selected;
      U.nav.reportCarry = { form: { capital: form.capital, region: { sido: form.region.sido, sigungu: form.region.sigungu }, staff: form.staff }, brands: pick ? [pick] : [] };
      U.nav.reportFrom = 'home';
      U.goto('#/report');
    }

    var staffOpts = opts.staff_options.filter(function (n) { return n >= 1; }).map(function (n) { return { value: String(n), label: T.s1.staffLabel(n) }; });
    var errCount = Object.keys(errors).length;
    var busy = res.phase === 'loading';
    var sl = useState(1);
    var slide = T.home.slides[sl[0] - 1];
    var ann = useState(!U.announce.closed());
    var mobile = U.useMobile();
    function closeAnn() { U.announce.close(); ann[1](false); var m = document.getElementById('main'); if (m) m.focus({ preventScroll: true }); }

    return h(React.Fragment, null,
      h(C.HeroBand, {
        overlap: true, className: 'home-hero',
        top: ann[0] ? h(C.AnnounceBar, { label: T.home.announceLabel, tone: 'info', closeLabel: T.home.announceClose, onClose: closeAnn }, mobile ? T.home.announceShort : T.home.announce) : null,
        title: slide.title, subtitle: slide.sub,
        art: h(C.Illustration, { name: slide.art, tone: 'white', size: 168 }),
        controls: h(C.SlidePager, { current: sl[0], total: T.home.slides.length, onChange: sl[1], autoPlay: false, label: T.home.slidesLabel })
      }),
      h('div', { className: 'ms-container search-wrap', id: 'search' },
        h(C.FloatSearchCard, {
          label: T.home.cardLabel, weights: [3, 2.2, 1.3], submitLabel: busy ? T.s1.submitting : T.s1.submit, submitDisabled: busy, onSubmit: submit,
          slots: [
            h('div', { className: 'search-cap' },
              h(C.NumberField, {
                id: 'ms-capital', variant: 'bare', label: T.s1.capital, value: form.capital, onChange: setCapital, placeholder: T.s1.capitalPlaceholder,
                hint: T.s1.capitalHint + (form.capital != null ? ' = ' + U.won(form.capital) : ''), error: errors.capital
              }),
              h('div', { className: 'cap-presets', role: 'group', 'aria-label': T.s1.capital + ' 빠른 선택' }, [3000, 5000, 10000, 20000].map(function (n) {
                return h(C.Chip, { key: n, selected: form.capital === n, onClick: function () { setCapital(n); } }, U.won(n));
              }))),
            h('div', { className: 'search-region' }, h(C.RegionSelect, {
              variant: 'bare', regions: regionObj, value: form.region, onChange: setRegion, sidoLabel: T.s1.sido, sigunguLabel: T.s1.sigungu, error: errors.region
            })),
            h(C.SelectField, {
              id: 'ms-staff', className: 'search-staff', variant: 'bare', label: T.s1.staff, placeholder: T.s1.staffPlaceholder, options: staffOpts, value: form.staff,
              onChange: setStaff, error: errors.staff
            })
          ],
          note: T.s1.cardNote
        }),
        h('div', { className: 'search-after' },
          errCount ? h(C.Notice, { tone: 'danger' }, T.s1.errSummary) : null,
          srv[0] ? h(C.Notice, { tone: 'danger' }, srv[0]) : null)),
      h('div', { className: 'ms-sr', role: 'status', 'aria-live': 'polite', id: 'result-live' }, live[0]),
      res.phase !== 'idle' ? h(ResultSection, {
        key: res.token, res: res, opts: opts, selected: selected, onPick: pick, filter: fl[0], setFilter: fl[1],
        onChange: backToSearch, onRetry: function () { runRecommend(res.input); }, onGoReport: goReport
      }) : null,
      h(QuickSection, null));
  }

  window.MSHome = { ScreenHome: ScreenHome, BrandLogo: BrandLogo, brandName: brandName, statusBadge: statusBadge, lastInput: function () { return saved.res && saved.res.input ? saved.res.input : null; } };
})();
