/* 서비스 소개 화면(#/about). 문구는 text.js 의 about, 가격은 config.js 한 곳에서만 가져와요. */
(function () {
  var React = window.React;
  var C = window.MiriSajang;
  var T = window.TEXT;
  var U = window.MSUI;
  var h = React.createElement;
  var A = T.about;

  function toCompare() { U.nav.focusSearch = true; U.goto('#/'); }
  function toReport() { U.nav.reportCarry = null; U.nav.reportFrom = 'about'; U.goto('#/report'); }

  function CardGrid(props) {
    return h('div', { className: 'about-grid' }, props.items.map(function (it, i) {
      return h(C.ListCard, {
        key: i, title: it.title, description: it.desc, titleAs: 'h3',
        icon: h(C.Illustration, { name: it.art, tone: it.tone, size: 72 })
      });
    }));
  }

  function Block(props) {
    return h('section', { className: 'section' + (props.band ? ' ms-band' : ''), 'aria-labelledby': props.id },
      h('div', { className: 'ms-container stack-lg' },
        h(C.SectionHead, { id: props.id, title: props.title, subtitle: props.subtitle }),
        props.children));
  }

  function ScreenAbout() {
    var price = window.priceText ? window.priceText() : '';
    return h(React.Fragment, null,
      h(C.HeroBand, {
        className: 'about-hero', eyebrow: A.eyebrow, title: A.title, subtitle: A.sub,
        art: h(C.Illustration, { name: 'compass', tone: 'white', size: 156 }),
        actions: [
          h(C.Button, { key: 'a', variant: 'light', pill: true, size: 'lg', onClick: toCompare }, A.heroBtn1),
          h(C.Button, { key: 'b', variant: 'light', pill: true, size: 'lg', onClick: toReport }, A.heroBtn2)],
        controls: h('p', { className: 'body-sm about-hero__note' }, A.heroNote)
      }),
      h(Block, { id: 'about-worry', title: A.worryTitle, subtitle: A.worryLede, band: true }, h(CardGrid, { items: A.worries })),
      h(Block, { id: 'about-steps', title: A.stepsTitle, subtitle: A.stepsLede },
        h('ol', { className: 'about-steps' }, A.steps.map(function (s, i) {
          return h('li', { key: i }, h(C.ListCard, { title: s.title, description: s.desc, titleAs: 'h3', icon: h(C.Illustration, { name: s.art, tone: s.tone, size: 72 }) }));
        }))),
      h(Block, { id: 'about-show', title: A.showTitle, subtitle: A.showLede, band: true },
        h('div', { className: 'about-cols' },
          h(C.Card, { as: 'section', 'aria-label': A.freeName },
            h('h3', { className: 'heading-2' }, A.freeName),
            h('ul', { className: 'list-bullets' }, A.freeItems.map(function (x, i) { return h('li', { key: i }, x); }))),
          h(C.Card, { as: 'section', tone: 'emphasis', 'aria-label': A.premName },
            h('h3', { className: 'heading-2' }, A.premName, ' ', h(C.Badge, { tone: 'info', size: 'md' }, A.premBadge)),
            h('ul', { className: 'list-bullets' }, A.premItems.map(function (x, i) { return h('li', { key: i }, x); })),
            h('p', { className: 'body-sm', style: { margin: 0 } }, A.priceLine(price))))),
      h(Block, { id: 'about-rules', title: A.rulesTitle, subtitle: A.rulesLede },
        h('div', { className: 'about-grid' }, A.rules.map(function (r, i) {
          return h(C.ListCard, {
            key: i, title: r.title, titleAs: 'h3', icon: h(C.Illustration, { name: r.art, tone: r.tone, size: 72 })
          }, h('p', { className: 'body-sm ink-muted', style: { margin: 0 } }, h('b', null, A.where), r.where));
        }))),
      h(Block, { id: 'about-limit', title: A.limitTitle, band: true },
        h(C.Notice, { tone: 'warn' }, h('ul', { className: 'list-bullets' }, A.limits.map(function (x, i) { return h('li', { key: i }, x); })))),
      h('section', { className: 'section', 'aria-labelledby': 'about-cta' },
        h('div', { className: 'ms-container stack-lg about-cta' },
          h(C.SectionHead, { id: 'about-cta', title: A.ctaTitle }),
          h('div', { className: 'about-cta__btns' },
            h(C.Button, { size: 'lg', pill: true, onClick: toCompare }, A.ctaBtn),
            h(C.Button, { variant: 'link', pill: true, href: '#/faq' }, A.ctaFaq),
            h(C.Button, { variant: 'link', pill: true, href: '#/articles' }, A.ctaArticles)))));
  }

  window.MSAbout = { ScreenAbout: ScreenAbout };
})();
