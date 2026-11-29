/* 프리미엄 리포트 체험 화면(#/report). 결제는 없고, 서버 POST /api/report 가 규칙으로 만든 결과를 보여 줘요.
   흐름: 조건 입력 -> 분석 진행 -> 리포트(같은 페이지 아래에 펼쳐져요) -> 인쇄 / CSV 내보내기.
   문구는 text.js 의 rp, 가격은 소개 화면에서만 써요(config.js). */
(function () {
  var React = window.React;
  var C = window.MiriSajang;
  var T = window.TEXT;
  var API = window.MSApi;
  var U = window.MSUI;
  var H = window.MSHome;
  var h = React.createElement;
  var useState = React.useState;
  var useEffect = React.useEffect;
  var useRef = React.useRef;
  var R = T.rp;

  var MAX_BRANDS = 3;
  var CAP_MIN = 500, CAP_MAX = 100000;
  // 내 가정 칸(서버 규칙과 같은 범위). 가맹 비용 두 칸은 리포트에서만 써요.
  var FIELDS = [
    { key: 'monthly_sales', label: '월 매출', unit: '만 원', min: 0, max: 100000 },
    { key: 'rent', label: '월 임대료', unit: '만 원', min: 0, max: 10000 },
    { key: 'cogs_rate', label: '재료비 비율', unit: '%', min: 0, max: 90 },
    { key: 'wage_per_staff', label: '1인당 월 인건비', unit: '만 원', min: 0, max: 2000 },
    { key: 'franchise_rate', label: '가맹 비용 비율', unit: '%', min: 0, max: 30, hint: '로열티·차액가맹금 등 월 매출 대비 합계예요.' },
    { key: 'franchise_fixed', label: '월 고정 가맹 비용', unit: '만 원', min: 0, max: 1000, hint: '매출과 상관없이 매달 본사에 내는 돈이에요.' }
  ];
  var GOAL = { label: '목표 월 순수익(선택)', unit: '만 원', min: 0, max: 5000 };
  var FIT_TAG = { ok: { tone: 'success', label: '가능' }, tight: { tone: 'warning', label: '빠듯해요' }, short: { tone: 'danger', label: '자본이 모자라요' } };
  var FIT_BADGE = { ok: 'success', tight: 'warning', short: 'danger' };
  var ORIGIN_TONE = { '내 입력': 'info', '시험용 가상 값': 'warning', '본사 공개': 'success', '공개 자료': 'neutral', '고시 기준': 'neutral', '자료 없음': 'neutral' };

  // 화면 밖 보관(같은 탭에서 다른 페이지에 다녀와도 남아요. 새로고침하면 사라져요).
  var saved = {
    form: { capital: null, region: { sido: '', sigungu: '' }, staff: '', brands: [], a: {}, goal: null },
    phase: 'input', data: null, openAssume: false, seq: 0
  };

  // ---------- 숫자 글자 만들기 (서버가 준 값을 그대로, 소수 둘째 자리까지) ----------
  function n2(x) { return Math.round(x * 100) / 100; }
  function loc(x) { return x.toLocaleString('ko-KR', { maximumFractionDigits: 2 }); }
  function fm(n) {
    if (n == null) return '';
    var neg = n < 0, a = Math.abs(n2(n)), out;
    if (a >= 10000) {
      var e = Math.floor(a / 10000), r = n2(a - e * 10000);
      out = e.toLocaleString('ko-KR') + '억' + (r ? ' ' + loc(r) + '만' : '');
    } else { out = loc(a) + '만'; }
    return (neg ? '−' : '') + out;
  }
  function fr(lo, hi) {
    if (lo == null || hi == null) return '자료 부족';
    return lo === hi ? fm(lo) + ' 원' : fm(lo) + ' ~ ' + fm(hi) + ' 원';
  }
  function plain(lo, hi) { return lo === hi ? loc(lo) : loc(lo) + ' ~ ' + loc(hi); }
  function months(p) {
    if (!p || (p.low == null && p.high == null)) return null;
    return p.high != null ? (p.low === p.high ? p.low : p.low + ' ~ ' + p.high) + '개월' : null;
  }
  function bname(b) { return H.brandName(b.name); }
  function fitText(fit) { return T.r.countText[fit || 'insufficient']; }
  function fitBadge(fit) { return h(C.Badge, { tone: FIT_BADGE[fit] || 'neutral', size: 'md' }, fitText(fit)); }
  function remainText(rem) {
    if (!rem) return '자료 부족';
    if (rem.high < 0) return '부족 ' + fr(-rem.high, -rem.low);
    if (rem.low < 0) return '최대 ' + fm(-rem.low) + ' 원 부족할 수 있고, 최대 ' + fm(rem.high) + ' 원이 남을 수 있어요';
    return '남는 금액 ' + fr(rem.low, rem.high);
  }

  var lastKeys = {}; // 이미 스크롤한 표시(다른 페이지에 다녀왔을 때 다시 스크롤하지 않아요)
  function useScrollFocus(target, focusId, key) { // 새 구역이 생기면 부드럽게 스크롤하고 제목으로 포커스를 옮겨요
    useEffect(function () {
      if (!key || lastKeys[target] === key) return undefined;
      lastKeys[target] = key;
      var tm = setTimeout(function () {
        U.scrollToEl(document.getElementById(target));
        var t = document.getElementById(focusId); if (t) t.focus({ preventScroll: true });
      }, 30);
      return function () { clearTimeout(tm); };
    }, [key]);
  }

  function TabbableHead(props) { // SectionHead 제목이 포커스를 받을 수 있게 해요
    useEffect(function () { var el = document.getElementById(props.id); if (el) el.setAttribute('tabindex', '-1'); });
    return h(C.SectionHead, { id: props.id, title: props.title, subtitle: props.subtitle });
  }

  // ---------- CSV (엑셀에서 열리게 UTF-8 BOM을 붙여요) ----------
  function cell(v) {
    if (v == null) return '';
    if (typeof v === 'number') return String(v);
    var s = String(v);
    if (/^[=+@\t\r]/.test(s) || /^-[^0-9]/.test(s)) s = "'" + s; // 엑셀 수식으로 읽히지 않게
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function buildCsv(d) {
    var rows = [];
    function row() { rows.push([].slice.call(arguments)); }
    function section(title, head) { rows.push([]); row('[' + title + ']'); row.apply(null, head); }
    var m = d.meta, inp = d.input, B = d.brands;
    row('미리사장 프리미엄 리포트(공개 베타, 결제 없음)');
    row('만든 시각(서버 기준)', m.generated_at);
    row('분석 방식', m.engine_label + ' · AI가 쓴 글이 아니에요');
    row('금액 단위', '만 원(열 머리에 적은 단위를 따라요)');
    row('안내', '모든 금액은 추정 범위예요. ' + R.contract);
    if (m.is_dev_data) row('시험용 가상 값 안내', m.data_notice || '시험용 가상 값이 일부 쓰였어요. 실제 판단에 쓰지 마세요.');

    section('요약', ['항목', '값']);
    row('한 줄 요약', d.summary.headline);
    row('내 자본(만 원)', inp.capital);
    row('지역', inp.region.label + (inp.district.code && inp.district.code !== '__all' ? ' ' + inp.district.label : ''));
    row('일하는 사람 수(사장님 포함)', inp.staff);
    row('선택한 브랜드', B.map(bname).join(', '));
    row('내 자본 안에 들어오는 브랜드', d.summary.within_capital.length ? B.filter(function (b) { return d.summary.within_capital.indexOf(b.id) >= 0; }).map(bname).join(', ') : '없음');

    section('개설비 항목', ['브랜드', '항목', '최소(만 원)', '최대(만 원)', '비중(%)', '기준 면적', '부가세 기준', '추정 여부']);
    B.forEach(function (b) {
      if (!b.cost_structure) { row(bname(b), '자료 부족', '', '', '', '', '', ''); return; }
      b.cost_structure.items.forEach(function (it) {
        row(bname(b), it.name, it.low, it.high, it.share_pct, b.opening_cost.area, b.opening_cost.tax, '본사 공개 금액(실제와 다를 수 있어요)');
      });
    });

    section('필요 자금', ['브랜드', '내 자본(만 원)', '필요 자금 최소(만 원)', '필요 자금 최대(만 원)', '남는 금액 최소(만 원, 음수는 부족)', '남는 금액 최대(만 원, 음수는 부족)', '상태', '추정 여부']);
    B.forEach(function (b) {
      var c = b.capital, n = c.needed_total, r = c.remaining_after;
      row(bname(b), c.my, n ? n.low : '자료 부족', n ? n.high : '자료 부족', r ? r.low : '자료 부족', r ? r.high : '자료 부족', fitText(c.fit), '추정 범위');
    });

    section('월 손익', ['브랜드', '계산 상태', '월 순수익 최소(만 원)', '월 순수익 최대(만 원)', '손익분기 월 매출 최소(만 원)', '손익분기 월 매출 최대(만 원)', '인건비 최소(만 원)', '인건비 최대(만 원)', '회수 기간 최소(개월)', '회수 기간 최대(개월)', '회수 기간 설명', '목표 월 순수익(만 원)', '목표까지 부족 최소(만 원, 음수는 이미 넘음)', '목표까지 부족 최대(만 원, 음수는 이미 넘음)', '메모']);
    B.forEach(function (b) {
      var o = b.monthly, p = o.profit, be = o.breakeven, pb = o.payback_months, g = o.goal_gap;
      var note = o.status === 'insufficient' ? '자료 부족: ' + o.missing.join(', ') + ' · ' + R.insufficientFix : (o.status === 'ok_user_values' ? '내가 입력한 값을 포함해 계산했어요(추정)' : '추정 범위');
      row(bname(b), o.status === 'insufficient' ? '자료 부족' : '계산함',
        p ? p.low : '자료 부족', p ? p.high : '자료 부족', be && be.low != null ? be.low : '자료 부족', be && be.high != null ? be.high : '자료 부족',
        o.labor.low, o.labor.high, pb && pb.low != null ? pb.low : '자료 부족', pb && pb.high != null ? pb.high : '자료 부족', pb && pb.reason ? pb.reason : '',
        g ? g.target : '', g ? g.gap_low : '', g ? g.gap_high : '', note);
    });

    section('사용한 가정', ['브랜드', '항목', '단위', '값 또는 최소', '최대', '출처 구분']);
    B.forEach(function (b) {
      b.monthly.assumptions_used.forEach(function (u) {
        row(bname(b), u.item, u.unit, u.value != null ? u.value : (u.range ? u.range.low : '자료 부족'), u.range ? u.range.high : (u.value != null ? u.value : ''), u.origin);
      });
    });

    section('매출 변화표', ['브랜드', '월 매출 변화(%)', '월 매출(만 원)', '월 순수익 최소(만 원)', '월 순수익 최대(만 원)', '추정 여부']);
    B.forEach(function (b) {
      if (!b.monthly.sensitivity) { row(bname(b), '자료 부족', '', '', '', ''); return; }
      b.monthly.sensitivity.forEach(function (s) { row(bname(b), s.change_pct, s.sales, s.profit.low, s.profit.high, '추정 범위'); });
    });

    if (B.length > 1) {
      section('브랜드 비교', ['브랜드', '개설비 합계 최소(만 원)', '개설비 합계 최대(만 원)', '월 순수익 최소(만 원)', '월 순수익 최대(만 원)', '회수 기간 최소(개월)', '회수 기간 최대(개월)']);
      B.forEach(function (b, i) {
        var o = d.compare.opening_total[i], p = d.compare.profit[i], pb = d.compare.payback[i];
        row(bname(b), o && o.low != null ? o.low : '자료 부족', o && o.high != null ? o.high : '자료 부족', p ? p.low : '자료 부족', p ? p.high : '자료 부족', pb && pb.low != null ? pb.low : '자료 부족', pb && pb.high != null ? pb.high : '자료 부족');
      });
      d.compare.notes.forEach(function (n) { row('비교 참고', n); });
    }

    section('자동 분석 코멘트', ['브랜드', '분석 방식', '구분', '문장']);
    var toneName = { info: '참고', good: '좋은 점', warn: '주의' };
    B.forEach(function (b) { b.comments.forEach(function (c) { row(bname(b), m.engine_label, toneName[c.tone] || '참고', c.text); }); });

    section('본사에 물을 질문', ['브랜드', '질문']);
    B.forEach(function (b) { b.questions_for_hq.forEach(function (q) { row(bname(b), q); }); });
    d.checklist_common.forEach(function (q) { row('공통 확인 항목', q); });

    section('출처', ['브랜드', '출처 이름', '주소', '기준 연도', '상태']);
    B.forEach(function (b) { b.sources.forEach(function (s) { row(bname(b), U.clean(s.name), s.url || '', s.year == null ? '' : s.year, s.status); }); });

    section('안내 문구', ['구분', '문구']);
    m.notices.forEach(function (n) { row('안내', n); });
    d.disclaimers.forEach(function (n) { row('주의', n); });
    row('주의', '시험용 가상 값이 쓰인 항목은 실제 창업 판단에 쓰지 마세요.');
    return '﻿' + rows.map(function (r) { return r.map(cell).join(','); }).join('\r\n') + '\r\n';
  }
  function todayStamp() {
    var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate());
  }
  function downloadCsv(d) {
    var text = buildCsv(d);
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = '미리사장_프리미엄리포트_' + todayStamp() + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  // ---------- 리포트 본문 ----------
  function Tbl(props) { // 좁은 화면에서는 표 안에서만 옆으로 밀어요
    return h('div', { className: 'rp-scroll', tabIndex: 0, role: 'region', 'aria-label': props.caption },
      h('table', { className: 'rp-table' },
        h('caption', { className: 'ms-sr' }, props.caption),
        h('thead', null, h('tr', null, props.head.map(function (x, i) { return h('th', { key: i, scope: 'col', className: (props.cols || [])[i] }, x); }))),
        h('tbody', null, props.rows.map(function (r, i) {
          return h('tr', { key: i, className: r.strong ? 'is-total' : '' }, r.cells.map(function (c, j) {
            return j === 0 ? h('th', { key: j, scope: 'row' }, c) : h('td', { key: j, className: (props.cols || [])[j] }, c);
          }));
        }))));
  }
  function BrandHead(props) {
    var b = props.b;
    return h('div', { className: 'rp-bhead' },
      h(H.BrandLogo, { brand: b, size: 'sm' }),
      h('h3', { className: 'heading-3' }, bname(b)),
      h('div', { className: 'rp-bhead__tags' }, h(C.Badge, { tone: 'neutral' }, b.industry || ''), props.noFit ? null : fitBadge(b.capital.fit)));
  }
  function ExtLinks(props) { // 출처 링크는 새 탭에서 열고 안전 속성을 붙여요
    var ref = useRef(null);
    useEffect(function () {
      var as = ref.current ? ref.current.querySelectorAll('a[href]') : [];
      for (var i = 0; i < as.length; i++) { as[i].setAttribute('target', '_blank'); as[i].setAttribute('rel', 'noopener noreferrer'); }
    });
    return h('div', { ref: ref }, props.children);
  }

  function costItems(cs) { // 그래프는 항목을 6개까지만 그려서 작은 항목은 '그 밖의 항목'으로 묶어요
    var items = cs.items.map(function (it) { return { label: it.name, value: (it.low + it.high) / 2, share: it.share_pct }; });
    var sorted = items.slice().sort(function (a, b) { return b.value - a.value; });
    var out = sorted.filter(function (x) { return x.value > 0; });
    if (out.length > 6) {
      var rest = out.slice(5);
      out = out.slice(0, 5).concat([{ label: '그 밖의 항목 ' + rest.length + '개', value: rest.reduce(function (a, b) { return a + b.value; }, 0), share: rest.reduce(function (a, b) { return a + b.share; }, 0) }]);
    }
    return out;
  }

  function SecSummary(props) {
    var d = props.d, B = d.brands, inp = d.input;
    var needs = B.map(function (b) { return b.capital.needed_total; }).filter(Boolean);
    var profits = B.map(function (b) { return b.monthly.profit; }).filter(Boolean);
    var minLow = function (a) { return Math.min.apply(null, a.map(function (x) { return x.low; })); };
    var maxHigh = function (a) { return Math.max.apply(null, a.map(function (x) { return x.high; })); };
    var within = B.filter(function (b) { return d.summary.within_capital.indexOf(b.id) >= 0; });
    var regionText = inp.region.label + (inp.district.code && inp.district.code !== '__all' ? ' ' + inp.district.label : '');
    var multi = B.length > 1;
    return h(C.ReportSection, { number: 1, id: 'rp-s1', title: '요약', summary: '내 조건과 선택한 브랜드의 핵심을 먼저 봐요.' },
      h('p', { className: 'body-lg', style: { margin: 0 } }, d.summary.headline),
      h('ul', { className: 'chips-static', 'aria-label': '내 조건' },
        h('li', null, '자본 ' + fm(inp.capital) + ' 원'), h('li', null, regionText), h('li', null, '일하는 사람 ' + inp.staff + '명'),
        h('li', null, '브랜드 ' + B.length + '곳 비교')),
      h('div', { className: 'rp-stats' },
        h(C.StatTile, { label: '내 자본', value: fm(inp.capital), unit: '원', badge: null }),
        h(C.StatTile, needs.length ? { label: multi ? '필요 자금 범위(선택한 브랜드 전체)' : '필요 자금 범위', low: minLow(needs), high: maxHigh(needs), note: multi ? '가장 낮은 값부터 가장 높은 값까지예요.' : '본사 공개 개설비 합계예요.' } : { label: '필요 자금 범위', missing: true }),
        h(C.StatTile, profits.length ? { label: multi ? '월 순수익 범위(계산된 브랜드 전체)' : '월 순수익 범위', low: minLow(profits), high: maxHigh(profits), emphasis: true, note: '입력한 가정 기준 추정이에요. 세전이에요.' } : { label: '월 순수익 범위', missing: true, missingNote: '월 손익은 자료 부족이에요. 가맹 비용을 입력하면 계산해 보여 드려요.' })),
      h('div', { className: 'stack' },
        h('p', { className: 'label', style: { margin: 0 } }, '내 자본 안에 들어오는 브랜드'),
        h('div', { className: 'rp-chiprow' }, within.length ? within.map(function (b) { return h(C.Badge, { key: b.id, tone: 'success', size: 'md' }, bname(b)); }) : h('span', { className: 'body' }, '없어요. 자본이 필요 자금 범위 안에 모두 들어오는 브랜드가 없어요.'))));
  }

  function SecOpening(props) {
    var B = props.d.brands;
    return h(C.ReportSection, { number: 2, id: 'rp-s2', title: '개설비 항목별 내역', summary: '본사가 공개한 항목별 금액 범위와 비중, 기준과 출처예요.', allowBreak: true },
      B.map(function (b) {
        var oc = b.opening_cost, cs = b.cost_structure;
        if (!oc || !cs) {
          return h('div', { key: b.id, className: 'rp-brand' }, h(BrandHead, { b: b, noFit: true }),
            h(C.DataStatus, { kind: 'missing' }, '이 브랜드는 본사 공개 개설비 자료가 없어요. 자료 부족으로 표시하고 숫자를 만들지 않았어요.'));
        }
        var chart = costItems(cs), tot = chart.reduce(function (a, x) { return a + x.value; }, 0);
        var mismatch = chart.some(function (x) { return Math.round(x.value / tot * 100) !== x.share; });
        var src = oc.source || {};
        return h('div', { key: b.id, className: 'rp-brand' },
          h(BrandHead, { b: b, noFit: true }),
          h(C.StackedBar, { title: '개설비 항목별 비중', items: chart.map(function (x) { return { label: x.label, value: x.value }; }), totalLabel: '개설비 합계' }),
          h(Tbl, {
            caption: bname(b) + ' 개설비 항목표',
            head: ['항목', '금액 범위', '비중', '비고'], cols: ['', '', 'rp-nw', 'rp-hide-sm'],
            rows: cs.items.map(function (it) { return { cells: [it.name, fr(it.low, it.high), it.share_pct + '%', it.high > it.low ? '범위로 안내돼요' : '-'] }; })
              .concat([{ strong: true, cells: ['합계', fr(b.capital.needed_total.low, b.capital.needed_total.high), '100%', oc.area + ' · ' + oc.tax] }])
          }),
          mismatch ? h('p', { className: 'caption ink-muted', style: { margin: 0 } }, '표의 비중은 서버가 정수로 맞춘 값이에요. 그래프는 반올림 방식이 달라 1%p 안팎으로 다를 수 있어요.') : null,
          h('p', { className: 'body-sm', style: { margin: 0 } }, '기준 면적 ' + oc.area + ' · 부가세 기준 ' + oc.tax + (oc.note ? ' · ' + oc.note : '')),
          h(ExtLinks, null, h('p', { className: 'body-sm', style: { margin: 0 } }, '출처 ', h('a', { href: src.url }, src.name || '본사 공개 자료'), (src.year ? ' · ' + src.year + '년 자료' : '') + (src.checked_at ? ' · ' + src.checked_at + ' 확인' : ''))));
      }));
  }

  function SecCapital(props) {
    var B = props.d.brands, cap = props.d.input.capital;
    return h(C.ReportSection, { number: 3, id: 'rp-s3', title: '내 자본과 필요 자금', summary: '내 자본이 필요 자금 범위의 어디에 있는지 봐요.', allowBreak: true },
      B.map(function (b) {
        var n = b.capital.needed_total, rem = b.capital.remaining_after;
        return h('div', { key: b.id, className: 'rp-brand' },
          h(BrandHead, { b: b }),
          h(C.CapitalFitBar, n ? { low: n.low, high: n.high, myCapital: cap } : {}),
          h('p', { className: 'body', style: { margin: 0 } }, '필요 자금 ' + (n ? fr(n.low, n.high) : '자료 부족') + ' · 내 자본 ' + fm(cap) + ' 원 → ', h('b', null, remainText(rem)), ' ', n ? h(C.Badge, { tone: 'estimate' }) : null));
      }));
  }

  function PaybackBlock(props) {
    var pb = props.pb;
    var body;
    if (!pb || (pb.low == null && pb.high == null && !pb.reason)) body = h('p', { className: 'body', style: { margin: 0 } }, '회수 기간을 정할 수 없어요.');
    else if (pb.low == null && pb.high == null) body = h('p', { className: 'body', style: { margin: 0 } }, pb.reason || '회수 기간을 정할 수 없어요.');
    else if (pb.high == null) body = h('div', { className: 'stack' }, h('p', { className: 'stat-xl', style: { margin: 0 } }, '가장 빠르면 ' + pb.low + '개월'), h('p', { className: 'body-sm', style: { margin: 0 } }, pb.reason));
    else body = h('p', { className: 'stat-xl', style: { margin: 0 } }, months(pb));
    return h('div', { className: 'rp-payback' }, h('p', { className: 'label', style: { margin: 0 } }, '투자 회수 기간 ', pb && pb.low != null ? h(C.Badge, { tone: 'estimate' }) : null), body);
  }

  function SecMonthly(props) {
    var B = props.d.brands;
    var anyInsufficient = B.some(function (b) { return b.monthly.status === 'insufficient'; });
    return h(C.ReportSection, { number: 4, id: 'rp-s4', title: '월 손익', summary: '입력한 가정으로 계산한 월 순수익과 손익분기, 회수 기간이에요.', allowBreak: true },
      h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, R.originNote),
      B.map(function (b) {
        var o = b.monthly, ins = o.status === 'insufficient';
        var laborTile = h(C.StatTile, { label: '인건비(월)', low: o.labor.low, high: o.labor.high, note: '최저임금 기준 하한부터 계산했고 사장님 몫이 포함돼 있어요.' });
        var used = h(Tbl, {
          caption: bname(b) + ' 계산에 쓴 가정',
          head: ['항목', '값', '출처 구분'],
          rows: o.assumptions_used.map(function (u) {
            var v;
            if (u.value != null) v = u.unit === '%' ? loc(u.value) + '%' : fm(u.value) + ' 원';
            else if (u.range) v = u.unit === '%' ? plain(u.range.low, u.range.high) + '%' : fr(u.range.low, u.range.high);
            else v = '자료 없음';
            return { cells: [u.item, v, h(C.Badge, { tone: ORIGIN_TONE[u.origin] || 'neutral' }, u.origin)] };
          })
        });
        if (ins) {
          return h('div', { key: b.id, className: 'rp-brand' },
            h(BrandHead, { b: b }),
            h(C.Notice, { tone: 'info', title: R.insufficientTitle },
              h('div', null, o.reason || R.insufficientBody),
              o.missing.length ? h('div', null, '자료가 없는 항목: ' + o.missing.join(', ') + '.') : null,
              h('div', null, R.insufficientFix)),
            h('div', { className: 'rp-stats' }, h(C.StatTile, { label: '월 순수익', missing: true }), h(C.StatTile, { label: '손익분기 월 매출', missing: true }), laborTile),
            used);
        }
        var p = o.profit, be = o.breakeven, g = o.goal_gap;
        return h('div', { key: b.id, className: 'rp-brand' },
          h(BrandHead, { b: b }),
          h('div', { className: 'rp-stats' },
            h(C.StatTile, p ? { label: '월 순수익', low: p.low, high: p.high, emphasis: true, note: '세전·감가상각 전 금액이에요.' } : { label: '월 순수익', missing: true }),
            h(C.StatTile, be && be.low != null ? { label: '손익분기 월 매출', low: be.low, high: be.high, note: '이 매출을 넘으면 이익이 나기 시작해요.' } : { label: '손익분기 월 매출', missing: true, missingNote: (be && be.reason) || '비용 비율이 높아 계산할 수 없어요.' }),
            laborTile),
          p ? h(C.RangeBar, { title: '월 순수익 범위', low: p.low, high: p.high }) : null,
          o.sensitivity ? h(Tbl, {
            caption: bname(b) + ' 월 매출이 달라질 때의 월 순수익 범위',
            head: ['월 매출 변화', '월 매출', '월 순수익 범위(추정)'],
            rows: o.sensitivity.map(function (s) { return { strong: s.change_pct === 0, cells: [(s.change_pct > 0 ? '+' : s.change_pct < 0 ? '−' : '') + Math.abs(s.change_pct) + '%', fm(s.sales) + ' 원', fr(s.profit.low, s.profit.high)] }; })
          }) : null,
          h(PaybackBlock, { pb: o.payback_months }),
          g ? h('p', { className: 'body', style: { margin: 0 } }, '목표 월 순수익 ' + fm(g.target) + ' 원 · ' + (g.gap_high <= 0 ? '월 순수익 범위 전체가 목표를 넘어요.' : g.gap_low <= 0 ? '목표가 월 순수익 범위 안에 있어요. 높은 쪽에서만 달성돼요.' : '목표까지 ' + fr(g.gap_low, g.gap_high) + ' 부족해요.')) : null,
          used);
      }),
      anyInsufficient ? h('div', { className: 'ms-no-print' }, h(C.Button, { variant: 'secondary', pill: true, onClick: props.onRedo }, R.redo)) : null);
  }

  function SecCompare(props) {
    var d = props.d, B = d.brands, cmp = d.compare;
    function rangeItems(arr) { return B.map(function (b, i) { var x = arr[i]; return x && x.low != null && x.high != null ? { label: bname(b), low: x.low, high: x.high } : { label: bname(b) }; }); }
    return h(C.ReportSection, { number: 5, id: 'rp-s5', title: '브랜드 나란히 비교', summary: '선택한 브랜드를 같은 축에서 견줘 봐요.', allowBreak: true },
      h(C.BarCompare, { title: '개설비 합계(필요 자금)', items: rangeItems(cmp.opening_total) }),
      h(C.BarCompare, { title: '월 순수익', items: rangeItems(cmp.profit) }),
      h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, '입력한 가정은 선택한 모든 브랜드에 같게 적용돼서 월 순수익 범위가 같게 나올 수 있어요. 브랜드마다 다른 가맹 비용은 본사 안내를 받아 다시 넣어 보세요.'),
      h('div', { className: 'rp-payrow' }, h('p', { className: 'chart-title label', style: { margin: 0 } }, '투자 회수 기간'),
        h('ul', { className: 'rp-paylist' }, B.map(function (b, i) {
          var pb = cmp.payback[i], txt = !pb ? '자료 부족' : (pb.high != null ? months(pb) : pb.low != null ? '가장 빠르면 ' + pb.low + '개월(높은 쪽은 정할 수 없어요)' : '정할 수 없어요');
          return h('li', { key: b.id }, h('span', null, bname(b)), h('b', null, txt));
        }))),
      cmp.notes.length ? h(C.Notice, { tone: 'info', title: '비교할 때 참고해 주세요' }, h('ul', { className: 'list-bullets' }, cmp.notes.map(function (n, i) { return h('li', { key: i }, n); }))) : null);
  }

  function SecComments(props) {
    var d = props.d, engine = d.meta.engine_label;
    return h(C.ReportSection, { number: props.n, id: 'rp-s6', title: '자동 분석 코멘트', summary: '정해 둔 규칙으로 쓴 코멘트예요.', allowBreak: true },
      h('p', { className: 'body', style: { margin: 0 } }, R.commentRule),
      h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, R.aiNext),
      d.brands.map(function (b) {
        return h('div', { key: b.id, className: 'rp-brand' }, h(BrandHead, { b: b, noFit: true }),
          h('div', { className: 'stack' }, b.comments.map(function (c, i) {
            return h(C.CommentCard, { key: i, engine: engine, tone: c.tone }, h('p', { style: { margin: 0 } }, c.text));
          })));
      }));
  }

  function SecQuestions(props) {
    var d = props.d;
    return h(C.ReportSection, { number: props.n, id: 'rp-s7', title: '본사에 물을 질문', summary: '계약 전에 확인하면서 체크해 보세요. 체크는 이 화면에서만 유지돼요.', allowBreak: true },
      d.brands.map(function (b) {
        return h('div', { key: b.id, className: 'rp-brand' },
          h(C.ChecklistBlock, { title: bname(b) + ' · 본사에 물을 질문', items: b.questions_for_hq.map(function (q, i) { return { id: b.id + '-' + i, label: q }; }) }));
      }),
      h(C.ChecklistBlock, { title: '공통 확인 항목', items: d.checklist_common.map(function (q, i) { return { id: 'c-' + i, label: q }; }) }));
  }

  function SecBasis(props) {
    var d = props.d;
    var seen = {};
    function dedupe(list) { return list.filter(function (x) { if (x === R.contract || seen[x]) return false; seen[x] = true; return true; }); }
    var notes = dedupe(d.meta.notices.concat(d.disclaimers));
    return h(C.ReportSection, { number: props.n, id: 'rp-s8', title: '계산 근거와 출처', summary: '어떻게 계산했는지와 자료가 어디서 왔는지예요.', allowBreak: true },
      h(C.Accordion, { items: d.explain.map(function (e) { return { q: e.topic, a: h('p', { style: { margin: 0 } }, e.text) }; }) }),
      d.brands.map(function (b) {
        var oc = b.opening_cost || {};
        var checked = {};
        [oc.source, oc.monthly_royalty && oc.monthly_royalty.source, oc.disclosure && oc.disclosure.source].forEach(function (s) { if (s && s.url && s.checked_at) checked[s.url] = s.checked_at; });
        var items = b.sources.map(function (s) {
          var sample = s.status === '시험용 가상 값';
          return { name: U.clean(s.name), kind: s.status, href: s.url || undefined, sample: sample,
            date: checked[s.url] ? checked[s.url] + ' 확인' : (s.year != null ? s.year + '년 자료' : undefined),
            note: sample ? '실제 판단에 쓰지 마세요.' : '' };
        });
        return h('div', { key: b.id, className: 'rp-brand' }, h(ExtLinks, null, h(C.SourceList, { title: bname(b) + ' 출처', items: items })));
      }),
      h(C.Notice, { tone: 'warn', title: '계약 전에 확인해 주세요' },
        h('div', null, R.contract),
        notes.length ? h('ul', { className: 'list-bullets' }, notes.map(function (n, i) { return h('li', { key: i }, n); })) : null));
  }

  function ReportView(props) {
    var d = props.d, multi = d.brands.length > 1;
    return h('section', { id: 'report-result', className: 'rp-result ms-band', 'aria-labelledby': 'report-title' },
      h('div', { className: 'ms-container stack-lg' },
        h('div', { className: 'stack' },
          h(TabbableHead, { id: 'report-title', title: R.reportTitle, subtitle: '만든 시각 ' + U.kst(d.meta.generated_at) + ' (한국 시간)' }),
          h('div', { className: 'rp-chiprow rp-chiprow--center' }, h(C.Badge, { tone: 'info', size: 'md' }, R.betaBadge), h(C.Badge, { tone: 'neutral', size: 'md' }, d.meta.engine_label)),
          h(C.Notice, { tone: 'info' }, R.notSaved),
          d.meta.is_dev_data ? h(C.DataStatus, { kind: 'sample' }, d.meta.data_notice || undefined) : null),
        h(SecSummary, { d: d }),
        h(SecOpening, { d: d }),
        h(SecCapital, { d: d }),
        h(SecMonthly, { d: d, onRedo: props.onRedo }),
        multi ? h(SecCompare, { d: d }) : null,
        h(SecComments, { d: d, n: multi ? 6 : 5 }),
        h(SecQuestions, { d: d, n: multi ? 7 : 6 }),
        h(SecBasis, { d: d, n: multi ? 8 : 7 }),
        h(C.ExportBar, { onPrint: props.onPrint, onCsv: props.onCsv, printLabel: R.printLabel, csvLabel: R.csvLabel, note: R.exportNote })));
  }

  // ---------- 조건 입력 ----------
  function numErr(f, v) { if (v != null && (v < f.min || v > f.max)) return f.label + ' 칸은 ' + f.min + '~' + f.max + (f.unit === '%' ? '%' : '만 원') + ' 사이로 적어 주세요.'; return ''; }

  function ScreenReport(props) {
    var opts = props.opts;
    // 홈에서 넘어온 값이 있으면 한 번만 가져와요.
    var carried = useRef(false);
    if (!carried.current) {
      carried.current = true;
      var cd = U.nav.reportCarry;
      if (cd) {
        saved.form = Object.assign({}, saved.form, { capital: cd.form.capital, region: cd.form.region, staff: cd.form.staff, brands: (cd.brands || []).slice(0, MAX_BRANDS) });
        saved.phase = 'input'; saved.data = null; saved.seq += 1;
        U.nav.reportCarry = null;
      }
      if (saved.phase === 'running') saved.phase = 'input';
    }
    var fromRef = useRef(U.nav.reportFrom || 'menu');
    useEffect(function () { API.event('report_viewed', { from: fromRef.current }); U.nav.reportFrom = 'menu'; }, []);

    var regions = U.buildRegions(opts);
    var fs = useState(saved.form), form = fs[0];
    var es = useState({}), errors = es[0];
    var ph = useState(saved.phase), phase = ph[0];
    var st = useState(0), step = st[0];
    var ds = useState(saved.data), data = ds[0];
    var oa = useState(saved.openAssume), openAssume = oa[0];
    var live = useState(''), maxMsg = useState(false);
    var rec = useState({ status: 'idle', cards: [] });
    var runRef = useRef(0);

    useEffect(function () { saved.form = form; }, [form]);
    useEffect(function () { saved.phase = phase; }, [phase]);
    useEffect(function () { saved.data = data; }, [data]);
    useEffect(function () { saved.openAssume = openAssume; }, [openAssume]);

    var formRef = useRef(form); formRef.current = form;
    function setF(patch) { formRef.current = Object.assign({}, formRef.current, patch); fs[1](formRef.current); }
    function clearErr(k) { if (errors[k]) { var n = Object.assign({}, errors); delete n[k]; es[1](n); } }

    // 조건 -> 서버 입력 모양(지역 코드 등). 칸이 덜 채워졌으면 null
    function basePayload() {
      var cap = form.capital;
      if (cap == null || cap < CAP_MIN || cap > CAP_MAX || !form.region.sido || !form.staff) return null;
      var r = regions.byName(form.region.sido); if (!r) return null;
      var p = { capital: cap, region: r.code, staff: parseInt(form.staff, 10) };
      if (form.region.sigungu) { var c = r.children.filter(function (x) { return x.label === form.region.sigungu; })[0]; if (c) p.district = c.value; }
      return p;
    }
    var baseKey = JSON.stringify(basePayload());

    // 브랜드 목록의 상태 태그(자본 대비)는 추천 결과로 보여 줘요.
    useEffect(function () {
      var p = basePayload();
      if (!p) { rec[1]({ status: 'idle', cards: [] }); return undefined; }
      var alive = true;
      rec[1]({ status: 'loading', cards: [] });
      var t = setTimeout(function () {
        API.recommend(p).then(function (r) {
          if (!alive) return;
          rec[1](r.ok && r.data ? { status: 'ok', cards: r.data.brands || [] } : { status: 'fail', cards: [] });
        });
      }, 400);
      return function () { alive = false; clearTimeout(t); };
    }, [baseKey]);

    function toggleBrand(id) {
      var cur = formRef.current.brands, i = cur.indexOf(id);
      if (i >= 0) { setF({ brands: cur.filter(function (x) { return x !== id; }) }); maxMsg[1](false); clearErr('brands'); return; }
      if (cur.length >= MAX_BRANDS) { maxMsg[1](true); return; }
      maxMsg[1](false); clearErr('brands');
      setF({ brands: cur.concat([id]) });
    }
    function setA(key, v) { var a = Object.assign({}, formRef.current.a); a[key] = v; setF({ a: a }); clearErr('a.' + key); }

    function focusError(map) {
      var order = ['capital', 'region', 'staff', 'brands'].concat(FIELDS.map(function (f) { return 'a.' + f.key; }), ['goal']);
      var first = order.filter(function (k) { return map[k]; })[0];
      if (!first) return;
      if (first.indexOf('a.') === 0 || first === 'goal') { oa[1](true); }
      setTimeout(function () {
        var el = first === 'capital' ? document.getElementById('rp-capital') : first === 'staff' ? document.getElementById('rp-staff')
          : first === 'region' ? document.querySelector('.rp-region select') : first === 'brands' ? document.getElementById('rp-brands')
          : first === 'goal' ? document.getElementById('rp-goal') : document.getElementById('rp-' + first.replace('.', '-'));
        if (el) el.focus();
      }, 60);
    }

    function validate() {
      var e = {};
      if (form.capital == null || form.capital < CAP_MIN || form.capital > CAP_MAX) e.capital = '오류: ' + R.errCapital;
      if (!form.region.sido) e.region = '오류: ' + R.errRegion;
      if (!form.staff) e.staff = '오류: ' + R.errStaff;
      if (form.brands.length < 1 || form.brands.length > MAX_BRANDS) e.brands = '오류: ' + R.errBrands;
      FIELDS.forEach(function (f) { var m = numErr(f, form.a[f.key]); if (m) e['a.' + f.key] = '오류: ' + m; });
      var gm = numErr(GOAL, form.goal); if (gm) e.goal = '오류: ' + gm;
      return e;
    }

    function submit() {
      var e = validate();
      if (Object.keys(e).length) { es[1](e); focusError(e); return; }
      es[1]({});
      var p = basePayload();
      p.brand_ids = form.brands.slice();
      var as = {};
      FIELDS.forEach(function (f) { if (form.a[f.key] != null) as[f.key] = form.a[f.key]; });
      var any = Object.keys(as).length > 0 || form.goal != null;
      if (Object.keys(as).length) p.assumptions = as;
      if (form.goal != null) p.goal = { monthly_profit: form.goal };
      API.event('report_started', { brand_count: p.brand_ids.length, has_assumptions: any ? 'yes' : 'no' });
      run(p);
    }

    function run(payload) {
      saved.seq += 1; var mine = saved.seq; runRef.current = mine;
      var reduce = U.reduced(), t0 = Date.now(), timers = [];
      ph[1]('running'); ds[1](null); st[1](reduce ? 4 : 0);
      live[1](R.runLive);
      if (!reduce) [300, 600, 900, 1200].forEach(function (ms, i) { timers.push(setTimeout(function () { if (runRef.current === mine) st[1](i + 1); }, ms)); });
      API.report(payload).then(function (r) {
        var wait = reduce ? 0 : Math.max(0, 1300 - (Date.now() - t0));
        setTimeout(function () {
          if (runRef.current !== mine) return;
          timers.forEach(clearTimeout);
          if (r.ok && r.data) {
            ds[1](r.data); ph[1]('done'); live[1](R.doneLive);
            API.event('report_generated', { brand_count: r.data.brands.length, ok_count: (r.data.summary.counts || {}).ok || 0 });
            return;
          }
          var err = r.data && r.data.error;
          if (err && err.fields) {
            var map = { capital: 'capital', region: 'region', district: 'region', staff: 'staff', brand_ids: 'brands', goal: 'goal', 'goal.monthly_profit': 'goal' };
            var ne = {};
            Object.keys(err.fields).forEach(function (k) {
              var key = map[k] || (k.indexOf('assumptions.') === 0 ? 'a.' + k.slice(12) : null);
              if (key) ne[key] = '오류: ' + err.fields[k];
            });
            if (Object.keys(ne).length) { es[1](ne); ph[1]('input'); live[1](''); focusError(ne); return; }
          }
          ph[1]('error'); live[1](R.fail);
        }, wait);
      });
    }
    function retry() {
      var e = validate();
      if (Object.keys(e).length) { ph[1]('input'); es[1](e); focusError(e); return; }
      submit();
    }
    function redo() { // 입력 단계로 올라가 값을 그대로 두고 가정 칸을 열어요
      oa[1](true);
      setTimeout(function () {
        U.scrollToEl(document.getElementById('rp-input'));
        var el = document.getElementById('rp-a-franchise_rate'); if (el) setTimeout(function () { el.focus({ preventScroll: true }); }, 450);
      }, 60);
    }

    // 분석 시작/오류/완성 때 스크롤과 포커스
    useScrollFocus('report-run', 'rp-run-h', phase === 'running' ? 'run' + saved.seq : '');
    useScrollFocus('report-error', 'rp-error', phase === 'error' ? 'err' + saved.seq : '');
    useScrollFocus('report-result', 'report-title', phase === 'done' && data ? 'done' + saved.seq : '');

    // ----- 화면 -----
    var staffOpts = opts.staff_options.map(function (n) { return { value: String(n), label: T.s1.staffLabel(n) }; });
    var cards = {}; rec[0].cards.forEach(function (c) { cards[c.id] = c; });
    var royaltyNotes = form.brands.map(function (id) {
      var c = cards[id], roy = c && c.opening_cost && c.opening_cost.monthly_royalty;
      if (!roy) return null;
      var br = (opts.brands || []).filter(function (b) { return b.id === id; })[0] || c;
      return h('li', { key: id }, R.royalty(bname(br), plain(roy.low, roy.high), roy.tax || '부가세 기준 미표기'));
    }).filter(Boolean);
    var errCount = Object.keys(errors).length;
    var busy = phase === 'running';

    var brandList = h('div', { className: 'rp-brandlist', role: 'group', 'aria-labelledby': 'rp-brands-legend' }, opts.brands.map(function (b) {
      var c = cards[b.id], oc = c && c.opening_cost;
      var desc = c ? (c.industry || '') + ' · ' + (oc ? R.costOf(fr(oc.total.low, oc.total.high)) : R.costNone) : undefined;
      return h(C.ListCard, {
        key: b.id, id: b.id, title: H.brandName(b.name), description: desc,
        tag: c ? (FIT_TAG[c.fit] || { tone: 'neutral', label: '자료 부족' }) : undefined,
        selected: form.brands.indexOf(b.id) >= 0, onClick: toggleBrand,
        icon: h(H.BrandLogo, { brand: c || b, size: 'sm' })
      });
    }));

    return h(React.Fragment, null,
      h(C.HeroBand, {
        tone: 'soft', className: 'rp-hero ms-no-print', eyebrow: R.heroEyebrow, title: R.heroTitle, subtitle: R.heroSub,
        art: h(C.Illustration, { name: 'report', size: 132 })
      }),
      h('section', { id: 'rp-input', className: 'section rp-input ms-no-print', 'aria-labelledby': 'rp-input-h' },
        h('div', { className: 'ms-container' },
          h('form', { className: 'rp-form stack-lg', noValidate: true, onSubmit: function (e) { e.preventDefault(); if (!busy) submit(); } },
            h('h2', { className: 'heading-2', id: 'rp-input-h' }, R.stepInput),
            h('div', { className: 'rp-grid' },
              h(C.NumberField, {
                id: 'rp-capital', label: R.capital, value: form.capital, placeholder: T.s1.capitalPlaceholder, hint: R.capitalHint,
                error: errors.capital, presets: [3000, 5000, 10000, 20000],
                onChange: function (v) { setF({ capital: v }); clearErr('capital'); }
              }),
              h('div', { className: 'rp-region' }, h(C.RegionSelect, {
                regions: regions.obj, value: form.region, sidoLabel: T.s1.sido, sigunguLabel: T.s1.sigungu, error: errors.region,
                onChange: function (v) { setF({ region: { sido: v.sido, sigungu: v.sigungu } }); clearErr('region'); }
              })),
              h(C.SelectField, {
                id: 'rp-staff', label: T.s1.staff, placeholder: T.s1.staffPlaceholder, options: staffOpts, value: form.staff, error: errors.staff,
                onChange: function (v) { setF({ staff: v }); clearErr('staff'); }
              })),
            h('div', { className: 'stack' },
              h('div', { id: 'rp-brands', tabIndex: -1, className: 'rp-brands-head' },
                h('p', { className: 'label', id: 'rp-brands-legend', style: { margin: 0 } }, R.brandsLegend),
                h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, R.brandsHint + ' ' + R.brandsCount(form.brands.length))),
              errors.brands ? h('p', { className: 'field-error' }, errors.brands) : null,
              h('div', { role: 'status' }, maxMsg[0] ? h(C.Notice, { tone: 'warn' }, R.brandsMax) : null,
                rec[0].status === 'fail' ? h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, R.brandsFailed) : null),
              rec[0].status === 'idle' ? h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, R.brandsNeedInput) : null,
              rec[0].status === 'loading' ? h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, R.brandsLoading) : null,
              brandList,
              royaltyNotes.length ? h(C.Notice, { tone: 'info', title: R.royaltyTitle }, h('ul', { className: 'list-bullets' }, royaltyNotes)) : null),
            h('details', { className: 'rp-assume', open: openAssume, onToggle: function (e) { if (e.target.open !== openAssume) oa[1](e.target.open); } },
              h('summary', null, R.assumeSummary),
              h('div', { className: 'rp-assume__body stack' },
                h('p', { className: 'body ink-muted', style: { margin: 0 } }, R.assumeLede),
                h(C.Notice, { tone: 'info' }, h('ul', { className: 'list-bullets' }, [R.assumeSame, R.assumeFranchise, R.assumePair, R.assumeSample].map(function (t, i) { return h('li', { key: i }, t); }))),
                h('div', { className: 'rp-grid' }, FIELDS.map(function (f) {
                  return h(C.NumberField, {
                    key: f.key, id: 'rp-a-' + f.key, label: f.label + (f.unit === '%' ? '(%)' : ''), unit: f.unit, value: form.a[f.key] == null ? null : form.a[f.key],
                    placeholder: '비워 두면 기본값', hint: (f.hint ? f.hint + ' ' : '') + f.min + '~' + f.max + (f.unit === '%' ? '%' : '만 원') + ' 사이로 적어요.',
                    error: errors['a.' + f.key], onChange: function (v) { setA(f.key, v); }
                  });
                }).concat([h(C.NumberField, {
                  key: 'goal', id: 'rp-goal', label: GOAL.label, unit: GOAL.unit, value: form.goal, placeholder: '비워 두면 목표 없이 계산',
                  hint: '0~5,000만 원 사이로 적어요.', error: errors.goal,
                  onChange: function (v) { setF({ goal: v }); clearErr('goal'); }
                })])))),
            errCount ? h(C.Notice, { tone: 'danger' }, R.errSummary) : null,
            h('div', { className: 'rp-submit' },
              h(C.Button, { type: 'submit', size: 'lg', pill: true, disabled: busy }, busy ? R.submitting : R.submit)))),
        h('div', { className: 'ms-sr', role: 'status', 'aria-live': 'polite' }, live[0])),
      phase === 'running' ? h('section', { id: 'report-run', className: 'section ms-band rp-run ms-no-print', 'aria-labelledby': 'rp-run-h' },
        h('div', { className: 'ms-container stack-lg' },
          h('div', { className: 'stack' },
            h('h2', { className: 'heading-2', id: 'rp-run-h', tabIndex: -1 }, R.runTitle),
            h('p', { className: 'body ink-muted', style: { margin: 0 } }, R.runSub)),
          h(C.ProgressSteps, { steps: R.steps, current: step, label: R.stepsLabel }),
          h('div', { className: 'rp-skel' }, [0, 1, 2].map(function (i) { return h(C.Card, { key: i }, h(C.Skeleton, { lines: 4, label: '리포트를 만드는 중이에요' })); })))) : null,
      phase === 'error' ? h('section', { id: 'report-error', className: 'section ms-band ms-no-print' },
        h('div', { className: 'ms-container stack' },
          h('div', { id: 'rp-error', tabIndex: -1, role: 'alert', className: 'rp-error' }, h(C.Notice, { tone: 'danger', title: R.failTitle }, R.fail)),
          h('div', null, h(C.Button, { variant: 'secondary', pill: true, onClick: retry }, R.retry)))) : null,
      phase === 'done' && data ? h(ReportView, {
        d: data, onRedo: redo,
        onPrint: function () { API.event('report_exported', { format: 'print' }); if (window.print) window.print(); },
        onCsv: function () { downloadCsv(data); API.event('report_exported', { format: 'csv' }); }
      }) : null);
  }

  window.MSReport = { ScreenReport: ScreenReport, buildCsv: buildCsv };
})();
