/* 프리미엄 리포트 소개 화면(#/premium). 리포트 체험 자체는 #/report (report.js)에 있어요.
   문구는 text.js, 가격은 config.js, 후기는 testimonials.js 에 있어요. */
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
  var P = T.p;

  var ITEM_ART = ['checklist', 'coins', 'chart', 'compass', 'report', 'checklist', 'key', 'report'];
  var ITEM_TONE = ['blue', 'mint', 'sun', 'coral', 'blue', 'mint', 'sun', 'coral'];

  function goReport(from) { U.nav.reportCarry = null; U.nav.reportFrom = from; U.goto('#/report'); }

  function PremiumHero(props) {
    return h(C.HeroBand, {
      className: 'prem-hero',
      eyebrow: P.eyebrow + ' · ' + P.badge,
      title: P.title, subtitle: P.lede,
      art: h(C.Illustration, { name: 'report', tone: 'white', size: 156 }),
      actions: h(C.Button, { variant: 'light', pill: true, size: 'lg', onClick: function () { goReport('premium'); } }, P.tryReport),
      controls: h('div', { className: 'prem-hero__price' },
        h('p', { className: 'body-sm', style: { margin: 0 } }, P.heroPrice),
        h(C.Button, { variant: 'link', className: 'prem-hero__link', onClick: props.onCompare }, P.compareLink))
    });
  }

  function WhatSection() {
    return h('section', { className: 'section ms-band', 'aria-labelledby': 'what-h' },
      h('div', { className: 'ms-container stack-lg' },
        h(C.SectionHead, { id: 'what-h', title: P.whatTitle, subtitle: P.whatLede }),
        h('div', { className: 'what-grid' }, P.items.map(function (it, i) {
          return h(C.ListCard, {
            key: i, title: it.title, description: it.body,
            icon: h(C.Illustration, { name: ITEM_ART[i], tone: ITEM_TONE[i], size: 64 })
          });
        }))));
  }

  function CompareSection(props) {
    var ref = useRef(null);
    useEffect(function () {
      var el = ref.current; var fired = false;
      function fire() { if (fired) return; fired = true; API.event('premium_compare_viewed', { from: props.from }); }
      if (!el) return undefined;
      if (typeof IntersectionObserver === 'undefined') { fire(); return undefined; }
      var io = new IntersectionObserver(function (en) { if (en[0] && en[0].isIntersecting) { fire(); io.disconnect(); } }, { threshold: 0.2 });
      io.observe(el);
      return function () { io.disconnect(); };
    }, []);
    return h('section', { className: 'section', id: 'compare', 'aria-labelledby': 'compare-h' },
      h('div', { className: 'ms-container stack-lg', ref: ref },
        h(C.SectionHead, { id: 'compare-h', title: P.compareTitle, subtitle: P.compareLede }),
        h(C.CompareTable, { caption: P.compareCaption, columns: { free: '무료', premium: '프리미엄 리포트' }, rows: P.rows }),
        h(C.Notice, { tone: 'info' }, P.aiNote)));
  }

  function TestimonialSection() {
    var list = window.TESTIMONIALS || [];
    return h('section', { className: 'section ms-band', 'aria-labelledby': 'testi-h' },
      h('div', { className: 'ms-container stack-lg' },
        h(C.SectionHead, { id: 'testi-h', title: P.testiTitle, subtitle: P.testiLede }),
        h('div', { className: 'testi-grid' }, list.map(function (t, i) {
          return h(C.TestimonialCard, { key: i, kind: t.kind, sampleLabel: P.testiBadge, quote: t.quote, name: t.name, role: t.role, shape: t.shape, tone: t.tone });
        }))));
  }

  function PriceSection() {
    var st = useState('idle'); // idle | sending | done | fail
    function alertMe() {
      st[1]('sending');
      API.event('preorder_clicked');
      API.preorder({ choice: 'launch_alert' }).then(function (r) { st[1](r.ok ? 'done' : 'fail'); });
    }
    return h('section', { className: 'section', 'aria-labelledby': 'price-h' },
      h('div', { className: 'ms-container stack-lg' },
        h(C.SectionHead, { id: 'price-h', title: P.priceTitle }),
        h('div', { className: 'price-wrap' },
          h(C.PriceCard, {
            name: P.priceName, price: P.priceAmount, priceNote: P.priceNote, features: P.priceFeatures, highlight: true,
            badge: h(C.Badge, { tone: 'info' }, P.badge),
            action: h(C.Button, { variant: 'secondary', fullWidth: true, pill: true, onClick: function () { goReport('premium_price'); } }, P.tryReport)
          }),
          h('div', { className: 'stack' },
            h(C.Notice, { tone: 'info', title: '결제 기능은 아직 없어요' }, P.priceNotice),
            h(C.Card, { className: 'alert-card' },
              h('h3', { className: 'heading-3', style: { margin: 0 } }, P.alertTitle),
              h('p', { className: 'body-sm ink-muted', style: { margin: '8px 0 12px' } }, P.alertLede),
              h(C.Button, { variant: 'secondary', pill: true, onClick: alertMe, disabled: st[0] === 'sending' || st[0] === 'done' }, P.alertBtn),
              h('div', { role: 'status' },
                st[0] === 'done' ? h(C.Notice, { tone: 'info' }, P.alertDone) : null,
                st[0] === 'fail' ? h(C.Notice, { tone: 'danger' }, P.alertFail) : null))))));
  }

  function FaqPreview() {
    var items = T.faq.filter(function (it) { return /프리미엄 리포트는|어떻게 만들어지나요|내보내나요/.test(it.q); });
    return h('section', { className: 'section ms-band', 'aria-labelledby': 'faqp-h' },
      h('div', { className: 'ms-container faq-wrap stack-lg' },
        h(C.SectionHead, { id: 'faqp-h', title: P.faqTitle, moreHref: '#/faq', moreLabel: P.faqMore }),
        h(C.Accordion, { items: items.map(function (it) { return { q: it.q, a: h('p', { style: { margin: 0 } }, it.a) }; }) })));
  }

  function ScreenPremium() {
    var from = useRef(U.nav.premiumFrom || 'menu');
    useEffect(function () {
      API.event('premium_viewed', { from: from.current });
      U.nav.premiumFrom = 'menu';
    }, []);
    function toCompare() { U.scrollToEl(document.getElementById('compare')); }
    return h(React.Fragment, null,
      h(PremiumHero, { onCompare: toCompare }),
      h(WhatSection, null),
      h(CompareSection, { from: from.current }),
      h(TestimonialSection, null),
      h(PriceSection, null),
      h(FaqPreview, null));
  }

  window.MSPremium = { ScreenPremium: ScreenPremium };
})();
