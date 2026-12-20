(() => {
  'use strict';
  const entries = window.HarstokMemo;
  const {groupLetters, paginate} = window.HarstokPagination;
  const host = document.querySelector('harstok-library');
  const dom = host?.shadowRoot || document;
  const $ = (selector) => dom.querySelector(selector);
  const book = $('#book');
  if (!book) return;
  const scene = book.closest('.harstok-scene');
  const hall = $('#library-hall');
  const shelf = $('#library-shelf');
  const hallEntry = $('#hall-entry');
  const hallReturn = $('#hall-return');
  const hallCamera = $('.hall-camera');
  const hallTimeout = 1220;
  const entry = $('#library-entry');
  const entryArt = entry.querySelector('.entry-book-object');
  const entryTimeout = 1150;
  const spread = $('#spread');
  const cover = $('#cover');
  const lid = $('#lid');
  const before = $('#before');
  const workspace = $('#workspace');
  const query = $('#query');
  const under = $('#under');
  const pager = $('#pager');
  const probe = $('#probe');
  const status = $('#page-status');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const twoPage = matchMedia('(min-width: 700px) and (min-height: 501px), (min-width: 961px)');
  const back = $('.reader-back');
  const find = $('.reader-find');
  const counter = $('.leaf-count');
  const motion = () => !reduced.matches && !(host && document.body.classList.contains('still'));
  const categories = {contents: 'Герои и места', character: 'Персонажи', place: 'Места', term: 'Понятия'};
  const assetRoot = new URL('../', document.currentScript.src);
  const portrait = new URL('bonus/odi-author.jpg', assetRoot).href;
  const portraitRoot = new URL('portraits/', document.currentScript.src);
  const characterArtRoot = new URL('character-art-v1/', document.currentScript.src);
  const portraitSizes = '(width < 700px) min(580px, calc(100vw - 35px)), min(540px, calc((100vw - clamp(40px, 7vw, 108px)) / 2))';
  const odiId = 'entry-060';
  const reviewedProfiles = new Map(Object.entries(window.HarstokCharacterProfiles || {}));
  const profiles = new Map([
    ['entry-030', {image: 'gonnik'}],
    ['entry-057', {image: 'mitra'}],
    [odiId, {}],
    ['entry-073', {image: 'ruolan'}],
    ['entry-096', {image: 'yunsu'}],
    ...reviewedProfiles
  ]);
  const portraitEntries = entries.filter(({id}) => profiles.has(id));
  const profileIdFor = (id) => id === 'entry-088' ? 'entry-057' : id;
  const normalize = (text) => text.toLocaleLowerCase('ru').normalize('NFD').replace(/\u0301/gu, '').normalize('NFC').replace(/ё/gu, 'е');
  const safe = (text) => String(text).replace(/[&<>"']/gu, (char) => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  const ornament = '<span aria-hidden="true">◇</span>';
  const folio = (side, inner, extra = '') => `<div class="folio folio-${side} ${extra}"><div class="leaf-inner">${inner}</div></div>`;
  const frame = (left, right, leftClass, rightClass) => folio('left', left, leftClass) + folio('right', right, rightClass);
  const tag = (text) => `<p class="eyebrow ink-eyebrow">${text}</p>`;
  const heading = (text) => `<h1 tabindex="-1" id="view-title">${text}</h1>`;
  let view = 'contents';
  let page = 0;
  let total = 1;
  let openTimer;
  let entryTimer;
  let hallTimer;
  let searchTimer;
  let resizeTimer;
  let opened = false;
  let metrics;
  let cache;
  let turning;
  let returnIndex;
  let mobilePages;
  let readerWidth;
  let reading = false;

  function groupsMarkup(groups) {
    return `<div class="letter-list">${groups.map(([letter, list]) =>
      `<section class="letter-group" aria-label="Буква ${safe(letter)}"><h2>${safe(letter)}</h2><dl>${list.map(({id, name, description}) =>
        `<div class="reference" data-entry="${safe(id)}"><dt>${profiles.has(profileIdFor(id)) ? `<button type="button" data-profile="${profileIdFor(id)}" class="entry-link">${safe(name)} <span aria-hidden="true">→</span></button>` : safe(name)}</dt><dd>${safe(description)}</dd></div>`
      ).join('')}</dl></section>`
    ).join('')}</div>`;
  }

  function readMetrics() {
    if (metrics) return metrics;
    probe.innerHTML = folio('right', `<div class="index-heading"></div>${groupsMarkup(groupLetters(entries))}`);
    const leaf = probe.querySelector('.folio');
    const st = getComputedStyle(leaf);
    const headingHeight = leaf.querySelector('.index-heading').getBoundingClientRect().height;
    const height = Math.max(0, probe.clientHeight - parseFloat(st.paddingTop) - parseFloat(st.paddingBottom) - headingHeight - 3);
    const rowGap = parseFloat(getComputedStyle(leaf.querySelector('dl')).rowGap);
    const letterGap = parseFloat(getComputedStyle(leaf.querySelector('.letter-list')).rowGap);
    const rows = new Map();
    const letters = new Map();
    for (const group of leaf.querySelectorAll('.letter-group')) {
      letters.set(group.querySelector('h2').textContent, group.getBoundingClientRect().height - group.querySelector('dl').getBoundingClientRect().height);
      for (const row of group.querySelectorAll('[data-entry]')) rows.set(row.dataset.entry, row.getBoundingClientRect().height);
    }
    metrics = {
      maxHeight: height,
      measure(groups) {
        return groups.reduce((sum, [letter, list]) => sum + letters.get(letter) + (list.length - 1) * rowGap +
          list.reduce((n, row) => n + rows.get(row.id), 0), Math.max(0, groups.length - 1) * letterGap);
      }
    };
    probe.replaceChildren();
    return metrics;
  }

  function indexCache(kind, term) {
    const key = `${kind}:${term}`;
    if (!cache || cache.key !== key) {
      const list = entries.filter(({id, kind: category, name, description}) =>
        (kind === 'contents' || category === kind) &&
        (!term || normalize(`${name} ${description} ${reviewedProfiles.get(id)?.name || ''}`).includes(term)));
      const pairs = paginate(list, readMetrics());
      // The two leaves of a desktop spread are separate pages on phones.
      const spreads = twoPage.matches ? pairs : pairs.flatMap(({left, right}) =>
        right.length ? [{left}, {left:right}] : [{left}]);
      if (kind === 'contents' && !term) {
        if (twoPage.matches) {
          for (const {id} of portraitEntries) spreads.push(...paginateProfile(id));
        } else spreads.push(...(mobilePages ??= paginateMobileProfiles()));
        probe.replaceChildren();
      }
      cache = {key, count: list.length, spreads};
    }
    return cache;
  }

  function drawIndex(kind, term, keepEntry, keepProfile) {
    const {spreads, count} = indexCache(kind, term);
    const title = term ? 'Поиск по книге' : categories[kind];
    total = spreads.length;
    if (keepProfile || keepEntry) {
      const found = spreads.findLastIndex(({profile, start = 0, leaf, left, right}) => profile
        ? profile === keepProfile?.id && start <= keepProfile.start && (keepProfile.start || !leaf || leaf === 1)
        : [...left, ...(right || [])].some(([, list]) => list.some((entry) => entry.id === keepEntry)));
      if (found >= 0) page = found;
    }
    page = Math.max(0, Math.min(page, total - 1));
    const current = spreads[page];
    if (current.profile) {
      drawProfile(current);
      return;
    }
    const {left, right} = current;
    const searchCount = term ? tag(`Найдено: ${count}`) : '';
    const first = `<div class="index-heading">${heading(title)}${searchCount}</div>${left.length ? groupsMarkup(left) : '<p class="empty">Попробуйте другое имя или название.</p>'}`;
    if (!twoPage.matches) {
      spread.innerHTML = folio('right', first);
      return;
    }
    spread.innerHTML = frame(
      first,
      right.length
        ? `<div class="index-heading"><p class="display-title">${title}</p></div>${groupsMarkup(right)}`
        : `<div class="blank-page">${ornament}</div>`
    );
  }

  const odiStart = `<p><strong>Происхождение:</strong> Западный эбис</p>
    <p>Невысокий, немного сухопарый, белые кудрявые волосы, которые чаще всего носит в хвосте. Много улыбается.</p>
    <p>Несмотря на телосложение, является одним из лучших бойцов Йоса. Капитан отряда, превосходный наездник и лучник. Пользуется большой популярностью среди девушек.</p>
    <p>Оди не хотели принимать в Йос из-за происхождения (эбиситы славились невыносимым характером и отсутствием гуманности). Сам себя Оди называл неправильным эбиситом и утверждал, что должен был родиться в Северном Юшене. Позже капитан его первого отряда стал говорить так же.</p>`;
  const odiEnd = `<h2>Что он делает, когда никто не видит</h2>
    <p>Пишет письма пожилым родителям, которых был вынужден оставить в Эбисе.</p>
    <blockquote>«Ты достаточно усердно тренируешься, но суть в том, какой бы сильной ты ни была, всегда найдется тот, кто сильнее».</blockquote>`;
  function odiText(part) {
    return `${tag(part === 'end' ? 'Продолжение' : 'Из материалов автора')}${heading('Оди')}
      <div class="biography">${part !== 'end' ? odiStart : ''}${part !== 'start' ? odiEnd : ''}</div>
      ${part !== 'start' ? `<a class="source-link" href="${portrait}" download="Оди · авторская карточка.jpg">Скачать карточку <span aria-hidden="true">↓</span></a>` : ''}`;
  }
  function odi(part) {
    const reviewed = reviewedProfiles.get(odiId);
    const art = reviewed
      ? characterPortrait(reviewed)
      : `<figure class="portrait"><div class="portrait-window"><img src="${portrait}" width="533" height="800" alt="Оди, светловолосый воин, улыбается. Авторская иллюстрация Ри Гувы."></div></figure>`;
    return frame(
      art,
      odiText(part),
      reviewed ? 'photo-leaf profile-photo-leaf' : 'photo-leaf'
    );
  }
  // Browsers do not try the other srcset candidate after a loading error.
  book.addEventListener('error', ({target: img}) => {
    if (!img.matches('img[data-large-src]') || !img.srcset) return;
    const failed = img.currentSrc || img.src;
    const alternate = failed === img.src ? img.dataset.largeSrc : img.src;
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    img.src = alternate;
  }, true);

  function characterPortrait({name, portrait, image}) {
    const root = portrait ? characterArtRoot : portraitRoot;
    const [smallWidth, largeWidth] = portrait ? [480, 800] : [640, 1024];
    const asset = portrait || image;
    const small = new URL(`${asset}-${smallWidth}.webp`, root);
    const large = new URL(`${asset}-${largeWidth}.webp`, root);
    const depiction = portrait ? 'Портрет цветным карандашом.' : 'Иллюстрация для сайта.';
    return `<figure class="portrait"><img class="portrait-art" sizes="${portraitSizes}" srcset="${small} ${smallWidth}w, ${large} ${largeWidth}w" src="${small}" data-large-src="${large}" width="${largeWidth}" height="${largeWidth * 1.5}" fetchpriority="high" decoding="async" alt="${safe(name)}. ${depiction}"></figure>`;
  }

  function reviewedDescription(paragraphs, note) {
    const prose = paragraphs.map(({lead, text}) =>
      `<p>${lead ? `<strong>${safe(lead)}</strong>` : ''}${safe(text)}</p>`).join('');
    return prose + (note
      ? `<div class="profile-note"><h2>${safe(note.heading)}</h2><p>${safe(note.text)}</p></div>`
      : '');
  }

  function reviewedFigures(figures, name, measuring) {
    return `<div class="profile-figures">${figures.map(({image, caption, width, height}) => {
      if (measuring) return `<figure class="profile-figure"><span class="profile-figure-placeholder"></span><figcaption>${safe(caption)}</figcaption></figure>`;
      const small = new URL(`${image}-180.webp`, characterArtRoot);
      const large = new URL(`${image}-360.webp`, characterArtRoot);
      return `<figure class="profile-figure"><img src="${small}" data-large-src="${large}" srcset="${small} 180w, ${large} 360w" sizes="auto, 120px" width="${width}" height="${height}" loading="lazy" decoding="async" alt="${safe(name)}, ${safe(caption.toLocaleLowerCase('ru'))}, в полный рост"><figcaption>${safe(caption)}</figcaption></figure>`;
    }).join('')}</div>`;
  }
  function fitsProfile(markup, classes = '') {
    probe.innerHTML = folio('right', markup, classes);
    const leaf = probe.firstElementChild;
    leaf.dataset.faceView = 'profile';
    const style = getComputedStyle(leaf);
    const content = leaf.querySelector('.leaf-inner').getBoundingClientRect();
    return content.bottom <= leaf.getBoundingClientRect().bottom - parseFloat(style.paddingBottom) - 2;
  }

  function reviewedText(reviewed, {start = 0, end = Infinity, measuring = false, compactRail = false} = {}) {
    const {name, eyebrow, paragraphs, note, figures} = reviewed;
    const label = start ? 'Продолжение' : eyebrow;
    const text = reviewedDescription(paragraphs.slice(start, end), end > paragraphs.length && note);
    // The compact rail needs caption heights as well as width to measure text wrapped around it.
    const rail = !start && figures.length
      ? (measuring && !compactRail ? '<div class="profile-figures"></div>' : reviewedFigures(figures, name, measuring))
      : '';
    const biography = `<div class="biography">${text}</div>`;
    return `${label ? tag(safe(label)) : ''}${heading(safe(name))}<div class="profile-body">${compactRail ? rail + biography : biography + rail}</div>`;
  }

  function paginateProfile(profile) {
    if (profile === odiId) {
      return fitsProfile(odiText('full'))
        ? [{profile}]
        : [{profile, part: 'start'}, {profile, part: 'end', start: 1}];
    }
    const reviewed = reviewedProfiles.get(profile);
    if (!reviewed) return [{profile}];

    const parts = [];
    const last = reviewed.paragraphs.length + Number(Boolean(reviewed.note));
    const fits = (start, end) => fitsProfile(reviewedText(reviewed, {start, end, measuring: true}), 'reviewed-character-leaf');
    if (fits(0, last)) return [{profile}];
    if (reviewed.figures.length > 1 && fitsProfile(
      reviewedText(reviewed, {compactRail: true, measuring: true}), 'reviewed-character-leaf profile-rail-compact'
    )) return [{profile, compactRail: true}];

    for (let start = 0; start < last;) {
      let end = last;
      while (end > start + 1 && !fits(start, end)) {
        end -= 1;
      }
      // Keep the closing note with the preceding paragraph when they can share a continuation.
      if (reviewed.note && end === last - 1 && end > start + 1 && fits(end - 1, last)) end -= 1;
      parts.push({profile, start, end});
      start = end;
    }
    return parts;
  }

  function mobileHeading(id, person, continued, measuring = false) {
    const entry = entries.find(item => item.id === id);
    const label = continued ? 'Продолжение' : entry.description;
    const picture = measuring ? '' : characterPortrait(person);
    return `<div class="hero-head${continued ? ' continued' : ''}">
      <button type="button" class="hero-art" aria-label="Портрет целиком" aria-expanded="false">${picture}</button>
      <div class="hero-title">${person.eyebrow && !continued ? tag(safe(person.eyebrow)) : ''}
        ${heading(safe(person.name))}<p>${safe(label)}</p></div>
    </div>`;
  }

  function mobileBlocks(id, person, measuring = false) {
    const {name, paragraphs, note, figures} = person;
    const blocks = [];
    for (const [i, paragraph] of paragraphs.entries()) {
      if (paragraph.role === 'heading') continue;
      const previous = paragraphs[i - 1];
      if (previous?.role === 'heading') {
        blocks.push(reviewedDescription([], {heading:previous.text, text:paragraph.text}));
      } else if (paragraph.role === 'quote') {
        blocks.push(`<blockquote>${safe(paragraph.text)}</blockquote>`);
      } else blocks.push(reviewedDescription([paragraph]));
    }
    if (note) blocks.push(reviewedDescription([], note));
    if (figures.length) blocks.push(reviewedFigures(figures, name, measuring));
    if (id === odiId) {
      blocks[blocks.length - 1] += `<a class="source-link" href="${portrait}" download="Оди · авторская карточка.jpg">Скачать карточку ↓</a>`;
    }
    return blocks.map(block => `<div class="bio-block">${block}</div>`);
  }

  function paginateMobileProfiles() {
    // One layout pass for all biographies. The measuring copy contains no image URLs.
    probe.innerHTML = portraitEntries.map(({id}) => {
      const person = reviewedProfiles.get(id);
      return folio('right', mobileHeading(id, person, false, true) + mobileHeading(id, person, true, true)
        + mobileBlocks(id, person, true).join(''), 'mobile-profile');
    }).join('');
    return Array.from(probe.children).flatMap((pageElement, i) => {
      const profile = portraitEntries[i].id;
      const inner = pageElement.firstElementChild;
      const available = inner.getBoundingClientRect().height - 2;
      const gap = parseFloat(getComputedStyle(inner).rowGap);
      const [first, next, ...blocks] = Array.from(inner.children, node => node.getBoundingClientRect().height + gap);
      const pages = [];
      let start = 0;
      while (start < blocks.length) {
        let space = available + gap - (pages.length ? next : first);
        let end = start;
        while (end < blocks.length && blocks[end] <= space) space -= blocks[end++];
        // With a very short viewport the title and portrait get a leaf of their own.
        if (end === start && pages.length) end++;
        // Avoid a final page with only a short note if one paragraph can travel with it.
        if (end === blocks.length - 1 && end > start + 1 && reviewedProfiles.get(profile).note &&
            !reviewedProfiles.get(profile).figures.length && blocks[end - 1] + blocks[end] <= available + gap - next) end--;
        pages.push({profile, start, end, leaf:pages.length + 1});
        start = end;
      }
      return pages.map(item => ({...item, leaves:pages.length}));
    });
  }

  function drawProfile({profile, part = 'full', start = 0, end, compactRail = false, leaf, leaves}) {
    spread.dataset.view = 'profile';
    spread.dataset.profileId = profile;
    spread.dataset.profileStart = start;
    if (!twoPage.matches) {
      const person = reviewedProfiles.get(profile);
      const blocks = mobileBlocks(profile, person);
      const body = blocks.slice(start, end).join('');
      spread.innerHTML = folio('right', mobileHeading(profile, person, leaf > 1) + body, 'mobile-profile');
      spread.dataset.leaf = leaf;
      spread.dataset.leaves = leaves;
      return;
    }
    if (profile === odiId) {
      spread.innerHTML = odi(part);
      if (part !== 'full') spread.dataset.compact = '';
      return;
    }
    const reviewed = reviewedProfiles.get(profile);
    if (reviewed) {
      spread.innerHTML = frame(
        characterPortrait(reviewed),
        reviewedText(reviewed, {start, end, compactRail}),
        'photo-leaf profile-photo-leaf',
        compactRail ? 'reviewed-character-leaf profile-rail-compact' : 'reviewed-character-leaf'
      );
      return;
    }
    const {name, description} = entries.find((entry) => entry.id === profile);
    const {image} = profiles.get(profile);
    spread.innerHTML = frame(
      characterPortrait({name, image}),
      `${tag('Из памятки автора')}${heading(safe(name))}<div class="biography character-bio"><p>${safe(description)}</p></div>`,
      'photo-leaf profile-photo-leaf'
    );
  }

  function syncPageStacks() {
    if (view !== 'contents' || query.value.trim()) return;
    const progress = page / Math.max(1, total - 1);
    book.style.setProperty('--stack-left', `${(2 + progress * 6).toFixed(2)}px`);
    book.style.setProperty('--stack-right', `${(8 - progress * 6).toFixed(2)}px`);
  }

  function draw({focus = false, keepEntry, keepProfile, holdStacks = false} = {}) {
    const focusedTurn = pager.contains(dom.activeElement) ? dom.activeElement : null;
    const term = normalize(query.value).trim();
    spread.classList.remove('portrait-open');
    spread.dataset.view = term ? 'search' : view;
    delete spread.dataset.compact;
    delete spread.dataset.profileId;
    delete spread.dataset.profileStart;
    delete spread.dataset.leaf;
    delete spread.dataset.leaves;
    drawIndex(view, term, keepEntry, keepProfile);
    const wear = ['handled', 'crease', 'stained', ''];
    for (const [side, leaf] of Array.from(spread.children).entries()) {
      const number = 2 * page + side;
      const marks = wear[(3 * page + side) % wear.length];
      if (marks) leaf.dataset.wear = marks;
      if (twoPage.matches && number && (view === 'contents' && !term)) {
        const folioNumber = document.createElement('span');
        folioNumber.className = 'folio-number';
        folioNumber.textContent = number;
        folioNumber.setAttribute('aria-hidden', 'true');
        leaf.append(folioNumber);
      }
    }
    const inProfile = Boolean(spread.dataset.profileId);
    if (!inProfile) returnIndex = null;
    const searching = !twoPage.matches && !inProfile && (query.value || dom.activeElement === query);
    workspace.classList.toggle('searching', Boolean(searching));
    find.setAttribute('aria-expanded', String(Boolean(searching)));
    back.hidden = !searching;
    counter.textContent = inProfile && Number(spread.dataset.leaves) > 1
      ? `${spread.dataset.leaf} из ${spread.dataset.leaves}`
      : `${page + 1} / ${total}`;
    const unit = twoPage.matches ? 'Разворот' : 'Страница';
    status.textContent = `${unit} ${page + 1} из ${total}`;
    for (const button of pager.querySelectorAll('[data-turn]')) {
      const prev = button.dataset.turn === '-1';
      button.title = twoPage.matches ? (prev ? 'Предыдущий разворот' : 'Следующий разворот')
        : (prev ? 'Предыдущая страница' : 'Следующая страница');
      button.setAttribute('aria-label', button.title);
    }
    pager.querySelector('[data-turn="-1"]').setAttribute('aria-disabled', String(page === 0));
    pager.querySelector('[data-turn="1"]').setAttribute('aria-disabled', String(page >= total - 1));
    const selected = !twoPage.matches && inProfile && returnIndex ? returnIndex.view : view;
    for (const filter of workspace.querySelectorAll('[data-view]')) {
      filter.setAttribute('aria-pressed', String(filter.dataset.view === selected));
    }
    if (!holdStacks) syncPageStacks();
    if (focus || focusedTurn?.getAttribute('aria-disabled') === 'true') {
      spread.querySelector('h1')?.focus({preventScroll:true});
    }
  }

  function visualFace(leaf, view, compact) {
    leaf.dataset.faceView = view;
    leaf.toggleAttribute('data-face-compact', compact);
    leaf.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
    return leaf;
  }
  function stopTurn() {
    if (!turning) return;
    const active = turning;
    turning = null;
    active.cancel();
    active.sheet.remove();
    active.rest?.remove();
    active.restore?.();
    syncPageStacks();
  }
  function alignReader() {
    if (!host) return;
    const header = document.querySelector('.header');
    const bounds = book.getBoundingClientRect();
    const headerBottom = header?.getBoundingClientRect().bottom ?? 0;
    const readerTop = book.parentElement.getBoundingClientRect().top;
    if (readerTop < headerBottom - 1 || bounds.bottom + 8 > window.innerHeight) {
      const offset = scene.getBoundingClientRect().top - headerBottom;
      window.scrollBy({top:offset, behavior:'instant'});
    }
    readerWidth = window.innerWidth;
    reading = true;
  }
  // Keep the book in place across rotation, but let readers scroll to other sections.
  window.addEventListener('scroll', () => {
    if (!opened || readerWidth !== window.innerWidth) return;
    const bounds = scene.getBoundingClientRect();
    reading = bounds.bottom > innerHeight * .7 && bounds.top < innerHeight * .35;
  }, {passive:true});
  function withTurn(direction, change, focus, {duration, onFinish, render = draw, drag = false} = {}) {
    stopTurn();
    if (!twoPage.matches && motion() && book.dataset.state === 'open') {
      const front = spread.querySelector('.folio-right');
      const {width, height} = spread.getBoundingClientRect();
      if (front && width && height) {
        const previous = {page, returnIndex, zoom:spread.classList.contains('portrait-open')};
        const oldPager = pager.cloneNode(true);
        oldPager.removeAttribute('id');
        oldPager.querySelector('[aria-live]')?.remove();
        const sheet = document.createElement('div');
        sheet.inert = true;
        sheet.setAttribute('aria-hidden', 'true');
        change();
        render({focus:focus && !drag});
        // Reuse the detached leaf, including its loaded portrait, for the printed side.
        const curl = window.HarstokCurl.single({
          sheet, front:visualFace(front, '', false), pager:oldPager, width, height, direction,
          onFinish() { if (turning?.sheet === sheet) stopTurn(); }
        });
        if (previous.zoom) sheet.classList.add('portrait-open');
        turning = {sheet, ...curl};
        book.append(sheet);
        if (drag) {
          turning.restore = () => {
            page = previous.page;
            returnIndex = previous.returnIndex;
            draw({focus});
            if (previous.zoom && spread.querySelector('.hero-art')) togglePortrait();
          };
        } else {
          alignReader();
          curl.settle(true);
        }
        return turning;
      }
    }
    const animate = twoPage.matches && motion();
    const from = direction > 0 ? 'right' : 'left';
    const to = direction > 0 ? 'left' : 'right';
    const oldView = spread.dataset.view;
    const oldCompact = spread.hasAttribute('data-compact');
    const front = animate ? spread.querySelector(`.folio-${from}`) : null;
    const stationary = animate ? spread.querySelector(`.folio-${to}`) : null;
    const width = front?.getBoundingClientRect().width;
    const previousHeight = spread.getBoundingClientRect().height;
    change();
    render({focus, holdStacks: animate && Boolean(width)});
    const current = spread.querySelector(`.folio-${to}`);
    const heightChanged = Math.abs(previousHeight - spread.getBoundingClientRect().height) > 1;
    alignReader();
    if (!animate || !width || heightChanged) {
      if (heightChanged) syncPageStacks();
      onFinish?.();
      return;
    }
    const back = current.cloneNode(true);
    const rest = document.createElement('div');
    const sheet = document.createElement('div');
    sheet.className = `flip-sheet${direction < 0 ? ' backwards' : ''}`;
    rest.className = `turn-rest${direction < 0 ? ' backwards' : ''}`;
    for (const layer of [sheet, rest]) {
      layer.setAttribute('aria-hidden', 'true');
      layer.inert = true;
    }
    rest.append(visualFace(stationary, oldView, oldCompact));
    const cancel = window.HarstokCurl.play({
      sheet, rest, width, direction, duration,
      front: visualFace(front, oldView, oldCompact),
      back: visualFace(back, spread.dataset.view, spread.hasAttribute('data-compact')),
      onContact() {
        if (turning?.sheet === sheet) syncPageStacks();
      },
      onFinish() {
        if (turning?.sheet !== sheet) return;
        stopTurn();
        onFinish?.();
      }
    });
    turning = {sheet, rest, cancel};
    book.append(rest, sheet);
  }
  function turn(direction, drag = false) {
    if (!opened || book.dataset.state !== 'open') return;
    if (turning?.restore) stopTurn();
    if (page + direction < 0 || page + direction >= total) return;
    return withTurn(direction, () => { page += direction; }, spread.contains(dom.activeElement), {drag});
  }

  function finishOpening() {
    if (book.dataset.state !== 'endpapers' && book.dataset.state !== 'opening') return;
    clearTimeout(openTimer);
    book.dataset.state = 'open';
    spread.inert = false;
    spread.removeAttribute('aria-hidden');
    before.hidden = true;
    lid.hidden = true;
    workspace.hidden = false;
    pager.hidden = false;
    spread.querySelector('h1')?.focus({preventScroll:true});
  }
  function showEndpapers() {
    if (book.dataset.state !== 'opening') return;
    clearTimeout(openTimer);
    book.dataset.state = 'endpapers';
    openTimer = setTimeout(() => {
      lid.hidden = true;
      withTurn(1, () => {}, false, {duration:620, onFinish:finishOpening});
    }, 360);
  }
  function drawEndpapers() {
    spread.dataset.view = 'endpapers';
    delete spread.dataset.compact;
    delete spread.dataset.profileId;
    delete spread.dataset.profileStart;
    spread.innerHTML = folio('left', '', 'pasted-endpaper') + folio('right', '', 'free-endpaper');
  }
  function finishClosing() {
    clearTimeout(openTimer);
    const returning = book.dataset.state === 'closing';
    opened = false;
    reading = false;
    book.dataset.state = 'closed';
    before.hidden = false;
    under.hidden = false;
    workspace.hidden = true;
    pager.hidden = true;
    spread.inert = true;
    spread.setAttribute('aria-hidden', 'true');
    spread.replaceChildren();
    lid.hidden = false;
    if (returning) alignEntryCover();
    scene.dataset.mode = returning ? 'returning' : 'entrance';
    if (returning) entryTimer = setTimeout(finishReturn, entryTimeout);
    else finishReturn();
  }
  function finishReturn() {
    clearTimeout(entryTimer);
    scene.dataset.mode = 'entrance';
    shelf.inert = false;
    entry.setAttribute('aria-expanded', 'false');
    entry.focus({preventScroll:true});
  }
  function close() {
    if (book.dataset.state === 'closing-pages' || book.dataset.state === 'closing') return;
    clearTimeout(openTimer);
    clearTimeout(searchTimer);
    stopTurn();
    spread.inert = true;
    workspace.hidden = true;
    pager.hidden = true;
    if (!motion() || book.dataset.state !== 'open') {
      finishClosing();
      return;
    }
    book.dataset.state = 'closing-pages';
    withTurn(-1, () => {
      view = 'contents';
      page = 0;
      query.value = '';
    }, false, {
      duration: 420,
      render: drawEndpapers,
      onFinish() {
        lid.hidden = false;
        book.dataset.state = 'closing';
        openTimer = setTimeout(finishClosing, 580);
      }
    });
  }
  function openBook() {
    opened = true;
    returnIndex = null;
    view = 'contents';
    page = 0;
    total = 1;
    query.value = '';
    under.hidden = true;
    const play = motion();
    book.dataset.motion = play ? 'on' : 'off';
    if (play) {
      drawEndpapers();
      syncPageStacks();
      book.dataset.state = 'opening';
      openTimer = setTimeout(showEndpapers, 800);
    } else {
      book.dataset.state = 'opening';
      draw();
      finishOpening();
    }
  }
  function enterReader() {
    if (scene.dataset.mode !== 'entering') return;
    clearTimeout(entryTimer);
    scene.dataset.mode = 'reader';
    // Measure the visible, closed book before rotating its cover.
    book.getBoundingClientRect();
    alignReader();
    openBook();
  }
  function alignEntryCover() {
    const source = entryArt.getBoundingClientRect();
    const target = lid.getBoundingClientRect();
    entryArt.style.setProperty('--lid-width', `${target.width}px`);
    entryArt.style.setProperty('--lid-height', `${target.height}px`);
    entryArt.style.setProperty('--approach-x', `${target.x + target.width / 2 - source.x - source.width / 2}px`);
    entryArt.style.setProperty('--approach-y', `${target.y + target.height / 2 - source.y - source.height / 2}px`);
    entryArt.style.setProperty('--entry-zoom-x', target.width / source.width);
    entryArt.style.setProperty('--entry-zoom-y', target.height / source.height);
  }
  function finishHallTravel() {
    const mode = scene.dataset.mode;
    if (mode !== 'approaching' && mode !== 'withdrawing') return;
    clearTimeout(hallTimer);
    const arrivedAtShelf = mode === 'approaching';
    scene.dataset.mode = arrivedAtShelf ? 'entrance' : 'hall';
    hall.inert = arrivedAtShelf;
    shelf.inert = !arrivedAtShelf;
    (arrivedAtShelf ? entry : hallEntry).focus({preventScroll:true});
  }
  function moveHallCamera(mode) {
    if (host && twoPage.matches) {
      const header = document.querySelector('.header')?.getBoundingClientRect().height;
      if (Math.abs(scene.getBoundingClientRect().top - header) > 1) {
        window.RiWorlds?.navigate('bonus', {push:false,animate:false});
      }
    }
    hall.inert = true;
    shelf.inert = true;
    scene.dataset.mode = mode;
    if (motion()) hallTimer = setTimeout(finishHallTravel, hallTimeout);
    else finishHallTravel();
  }
  hallEntry.addEventListener('click', () => {
    if (scene.dataset.mode === 'hall') moveHallCamera('approaching');
  });
  hallReturn.addEventListener('click', () => {
    if (scene.dataset.mode === 'entrance') moveHallCamera('withdrawing');
  });
  hallCamera.addEventListener('animationend', (event) => {
    if (event.target === hallCamera && event.animationName === 'harstok-hall-camera') finishHallTravel();
  });
  entry.addEventListener('click', () => {
    if (scene.dataset.mode !== 'entrance') return;
    const play = motion();
    if (play) {
      alignReader();
      alignEntryCover();
    }
    shelf.inert = true;
    entry.setAttribute('aria-expanded', 'true');
    scene.dataset.mode = 'entering';
    if (play) entryTimer = setTimeout(enterReader, entryTimeout);
    else enterReader();
  });
  entryArt.addEventListener('animationend', (event) => {
    if (event.target !== entryArt || event.animationName !== 'harstok-enter-book') return;
    if (scene.dataset.mode === 'returning') finishReturn();
    else enterReader();
  });
  cover.addEventListener('click', () => {
    if (!opened && scene.dataset.mode === 'reader') openBook();
  });
  lid.addEventListener('transitionend', (event) => {
    if (event.target === lid && event.propertyName === 'transform') showEndpapers();
  });
  function togglePortrait() {
    const expanded = spread.classList.toggle('portrait-open');
    const art = spread.querySelector('.hero-art');
    art.setAttribute('aria-expanded', String(expanded));
    art.setAttribute('aria-label', expanded ? 'Вернуться к тексту' : 'Портрет целиком');
    for (const el of spread.querySelectorAll('.hero-title,.bio-block')) el.inert = expanded;
  }
  $('#close').addEventListener('click', close);
  find.addEventListener('click', () => {
    stopTurn();
    clearTimeout(searchTimer);
    workspace.classList.add('searching');
    const saved = returnIndex;
    if (saved) view = saved.view;
    query.value = saved?.query || '';
    page = query.value ? saved.page : 0;
    if (!query.value) query.focus({preventScroll:true});
    draw({focus:Boolean(query.value), keepEntry:query.value && saved.entry});
    alignReader();
  });
  query.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !twoPage.matches) {
      event.preventDefault();
      stopTurn();
      clearTimeout(searchTimer);
      query.blur();
      page = 0;
      draw({focus:true});
      alignReader();
    }
  });
  back.addEventListener('click', () => {
    stopTurn();
    clearTimeout(searchTimer);
    query.blur();
    page = 0;
    query.value = '';
    draw({focus:true});
    alignReader();
  });
  query.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { stopTurn(); page = 0; draw(); }, 75);
  });
  dom.addEventListener('click', (event) => {
    if (!opened || book.dataset.state !== 'open') return;
    if (event.target.closest('.hero-art')) {
      stopTurn();
      if (spread.contains(event.target)) togglePortrait();
      return;
    }
    const next = event.target.closest('button[data-view], button[data-turn], button[data-profile]');
    if (!next) return;
    if ('turn' in next.dataset) {
      next.focus({preventScroll:true});
      turn(Number(next.dataset.turn));
      return;
    }
    clearTimeout(searchTimer);
    stopTurn();
    if ('profile' in next.dataset) {
      if (!spread.contains(next)) return;
      const profile = next.dataset.profile;
      if (profile === spread.dataset.profileId) return;
      returnIndex = {view, page, query:query.value, entry:next.closest('[data-entry]').dataset.entry};
      const index = indexCache('contents', '').spreads.findIndex((item) => item.profile === profile);
      if (index < 0) return;
      withTurn(1, () => {
        view = 'contents';
        page = index;
        query.value = '';
      }, true);
      return;
    }
    const destination = next.dataset.view;
    next.focus({preventScroll:true});
    if (destination === view && !page && !query.value) return;
    const saved = !twoPage.matches && destination === returnIndex?.view ? returnIndex : null;
    view = destination;
    page = saved && !saved.query ? saved.page : 0;
    query.value = '';
    draw({keepEntry:saved?.entry});
  });
  let touchStart;
  book.addEventListener('pointerdown', (event) => {
    if (book.dataset.state !== 'open' || !event.isPrimary || event.button !== 0 || event.target.closest('a,input')) return;
    const corner = event.target.closest('[data-turn]');
    if (twoPage.matches && event.target.closest('button')) return;
    if (event.pointerType === 'mouse') {
      if (!corner || !motion()) return;
      corner.setPointerCapture(event.pointerId);
    }
    touchStart = {x: event.clientX, y: event.clientY, id: event.pointerId};
  }, {passive: true});
  book.addEventListener('pointermove', (event) => {
    const touch = touchStart;
    if (touch?.id !== event.pointerId || twoPage.matches || !motion()) return;
    const dx = event.clientX - touch.x;
    const dy = event.clientY - touch.y;
    if (!touch.curl) {
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
      touch.direction = dx < 0 ? 1 : -1;
      // Keep receiving the swipe when the old leaf leaves the document.
      if (event.isTrusted) book.setPointerCapture(event.pointerId);
      touch.width = spread.clientWidth;
      touch.curl = turn(touch.direction, true);
      if (!touch.curl) { touchStart = null; return; }
    }
    if (touch.curl === turning) touch.curl.seek(-dx * touch.direction / touch.width);
  }, {passive:true});
  function releaseTouch(event) {
    if (touchStart?.id !== event.pointerId) return;
    if (event.type === 'lostpointercapture' && event.target !== book) return;
    const touch = touchStart;
    touchStart = null;
    const dx = event.clientX - touch.x;
    const dy = event.clientY - touch.y;
    const swipe = event.type === 'pointerup' && Math.abs(dx) >= 55 && Math.abs(dx) > 1.35 * Math.abs(dy);
    if (!touch.curl) {
      if (swipe) turn(dx < 0 ? 1 : -1);
    } else if (touch.curl === turning) {
      const complete = swipe && dx * touch.direction < 0;
      if (complete) {
        turning.restore = null;
        alignReader();
      }
      touch.curl.settle(complete);
    }
  }
  book.addEventListener('pointerup', releaseTouch, {passive:true});
  book.addEventListener('pointercancel', releaseTouch, {passive:true});
  book.addEventListener('lostpointercapture', releaseTouch, {passive:true});
  document.addEventListener('keydown', (event) => {
    if (!opened || (host && !host.getClientRects().length) || document.querySelector('dialog[open]')) return;
    const focused = dom.activeElement;
    if (host && !focused) return;
    if (event.key === 'Escape') {
      if (book.dataset.state === 'open') stopTurn();
      if (spread.classList.contains('portrait-open')) togglePortrait();
      else if (workspace.classList.contains('searching')) back.click();
      else if (focused === query && query.value) {
        clearTimeout(searchTimer);
        query.value = '';
        page = 0;
        draw();
      } else close();
      return;
    }
    if (!['ArrowLeft','ArrowRight'].includes(event.key) || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
        focused?.closest('input,textarea,select,[contenteditable=true]')) return;
    if (!focused || (!book.contains(focused) && !pager.contains(focused) && !workspace.contains(focused))) return;
    event.preventDefault();
    turn(event.key === 'ArrowLeft' ? -1 : 1);
  });

  function resize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      metrics = cache = mobilePages = null;
      if (!opened || book.dataset.state !== 'open' || !book.clientWidth) return;
      stopTurn();
      const keepProfile = spread.dataset.profileId
        ? {id:spread.dataset.profileId, start:Number(spread.dataset.profileStart)}
        : null;
      const previewing = spread.classList.contains('portrait-open');
      draw({focus:spread.contains(dom.activeElement), keepEntry:spread.querySelector('[data-entry]')?.dataset.entry, keepProfile});
      if (previewing && spread.querySelector('.hero-art')) togglePortrait();
      const rotated = readerWidth !== window.innerWidth;
      readerWidth = window.innerWidth;
      if (twoPage.matches || (rotated && reading)) alignReader();
    }, 90);
  }
  new ResizeObserver(resize).observe(probe);
  twoPage.addEventListener('change', resize);
  document.fonts.addEventListener('loadingdone', resize);
  // The host site's deferred scene scripts have finished shaping the lake
  // above the book. Place this initial route after those layout changes.
  if (host && location.hash === '#shatserak/bonus') window.RiWorlds?.navigate('bonus', {push:false,animate:false});
})();
