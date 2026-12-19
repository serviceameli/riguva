/* resource-loading-v101.js?v=114 */
/* One queue for original illustrations, product images and canvas consumers.
   Current viewport first, then a short lookahead; skip distant art until scroll. */
(() => {
  'use strict';

  const groups = [
    {world:'bw', bounds:'#bw-bonus-lamp',
      background:{id:'bw-bonus-lamp',property:'--ri-parking-image-v101',src:'assets/fast-v1/parking-night.webp'}},
    {world:'bw', bounds:'#story',
      background:{id:'story',property:'--ri-forest-image-v101',src:'assets/lossless-v113/bw-v88/grey-forest.jpg'}},
    {world:'bw', bounds:'#author-qa',
      background:{id:'author-qa',property:'--ri-radio-image-v101',src:'assets/performance-v101/bw-v31/jeep-radio.webp'}},
    {world:'shatserak', bounds:'#story', portrait:true},
    {bounds:'.author-next-worlds',
      background:{selector:'.author-next-world[href$="#world-black-white"]',property:'--ri-author-bw-v108',src:'assets/fast-v1/parking-night.webp'}},
    {bounds:'.author-next-worlds',
      background:{selector:'.author-next-world[href$="#world-shatserak"]',property:'--ri-author-shatserak-v108',src:'assets/fast-v1/hood-portrait-cutout.webp'}}
  ];
  const imageSets = {
    switch:{width:768,src:'assets/fast-v1/switch-states-768.webp'},
    pineapple:{width:1024,src:'assets/responsive-v111/pineapple-pieces-1024.webp'}
  };

  // Capture this while the deferred external script is executing. The author
  // page is one directory deeper, while its deferred asset paths are unchanged.
  const assetBase = new URL('../../',document.currentScript.src).href;
  const tasks = new Map();
  const embeddedURLs = new Map();
  const external = new Map();
  const maximumActive = 4;
  const ordinaryActive = 3;
  let frame = 0;
  let ready = document.readyState !== 'loading';
  let layoutSettled = false;
  let backgroundReady = false;
  let printing = false;
  let lastY = scrollY;
  let direction = 1;
  let rendered = new WeakMap();
  let releaseTimer;

  let openDialog = null;
  let initialRoute = true;
  let viewportTop = 0;

  function backgroundURL(src) {
    // The standalone HTML can embed >2 MB data URLs. A short blob URL avoids
    // Chromium's CSS custom-property limit without changing any image bytes.
    if (!src.startsWith('data:')) return src;
    if (embeddedURLs.has(src)) return embeddedURLs.get(src);
    const split = src.indexOf(',');
    const header = src.slice(0, split);
    const binary = header.includes(';base64')
      ? atob(src.slice(split + 1)) : decodeURIComponent(src.slice(split + 1));
    const bytes = new Uint8Array(binary.length);
    for (let n = 0; n < binary.length; n++) bytes[n] = binary.charCodeAt(n);
    const url = URL.createObjectURL(new Blob([bytes], {type:header.slice(5).split(';')[0]}));
    embeddedURLs.set(src, url);
    return url;
  }

  function isRendered(node) {
    if (!node || !node.isConnected) return false;
    if (rendered.has(node)) return rendered.get(node);
    const visible = !node.hidden &&
      !(node.tagName === 'DIALOG' && !node.open) &&
      getComputedStyle(node).display !== 'none' &&
      (!node.parentElement || isRendered(node.parentElement));
    rendered.set(node, visible);
    return visible;
  }

  function belongsToWorld(node, world) {
    for (let parent = node; parent; parent = parent.parentElement) {
      const owner = parent.dataset.riWorld || parent.dataset.atmoWorld ||
        parent.dataset.bookWorld || parent.dataset.series;
      if ((owner === 'bw' || owner === 'shatserak') && owner !== world) return false;
    }
    return true;
  }

  function boundsFor(node) {
    if (!isRendered(node)) return null;
    // A perspective-corrected source photo may sit far outside its final
    // surface in DOM coordinates. Queue its visible frame, not that texture.
    let first=node;
    const context=node.dataset?.riContext;
    if(context==='zoom')first=node.closest('#photo-view')||node;
    else if(context==='detail')first=node.closest('.merch-photo-stage,.detail-image')||node;
    else if(context==='thumb')first=node.closest('.gallery-thumb')||node;
    else if(context==='card')first=node.closest('.merch-sheet,.book-mockup,.product-visual')||node;
    // A source-less image can have zero height. Use its first real layout box,
    // but only after checking its ancestors, so a hidden desktop/mobile variant
    // cannot accidentally borrow the visible section's bounds.
    for (let parent = first; parent && parent !== document.body; parent = parent.parentElement) {
      const rect = parent.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        let left=rect.left,right=rect.right,top=rect.top,bottom=rect.bottom;
        for(let ancestor=parent.parentElement;ancestor&&ancestor!==document.body;ancestor=ancestor.parentElement){
          const style=getComputedStyle(ancestor);
          const x=/(hidden|clip|auto|scroll)/.test(style.overflowX||style.overflow);
          const y=/(hidden|clip|auto|scroll)/.test(style.overflowY||style.overflow);
          if(x||y){const r=ancestor.getBoundingClientRect();if(x){left=Math.max(left,r.left);right=Math.min(right,r.right);}if(y){top=Math.max(top,r.top);bottom=Math.min(bottom,r.bottom);}}
        }
        if(right<=left||bottom<=top||right<=0||left>=innerWidth)return null;
        return {left,right,top,bottom,width:right-left,height:bottom-top};
      }
    }
    return null;
  }

  function sourceFor(image, force) {
    const deferred = image.dataset.riDeferred;
    const sourceBase=image.dataset.riBase==='document'?document.baseURI:assetBase;
    const variant = imageSets[image.dataset.riImageSet];
    if (!variant) {
      return {src:deferred || image.currentSrc || image.getAttribute('src'),
        base:deferred ? sourceBase : document.baseURI};
    }
    if (!image.dataset.riMaster) {
      const master = deferred || image.getAttribute('src') || image.currentSrc;
      if (!master) return null;
      // Keep the full-resolution URL/URI after data-ri-deferred is consumed.
      image.dataset.riMaster = new URL(master, deferred ? sourceBase : document.baseURI).href;
    }
    // Sprite width includes both states. Compare that full rendered strip to
    // its raster width so each state retains enough pixels on Retina screens.
    const width = image.getBoundingClientRect().width;
    const requiredWidth = width * (globalThis.devicePixelRatio || 1);
    return !force && width > 0 && requiredWidth <= variant.width
      ? {src:variant.src,base:assetBase}
      : {src:image.dataset.riMaster,base:assetBase};
  }

  function rank(rect, force) {
    const visibleHeight=Math.max(0,Math.min(rect.bottom,innerHeight)-Math.max(rect.top,viewportTop));
    if (force || visibleHeight>=Math.min(64,rect.height*.25)) return {priority:0,distance:Math.max(0,rect.top-viewportTop)};
    if (!backgroundReady) return null;
    const ahead = innerHeight * (navigator.connection?.saveData ? .35 : 1.15);
    const behind = innerHeight;
    const top = direction > 0 ? -behind : -ahead;
    const bottom = innerHeight + (direction > 0 ? ahead : behind);
    const nearby = rect.bottom >= top && rect.top <= bottom;
    const distance = rect.top > innerHeight ? rect.top - innerHeight : -rect.bottom;
    if(!nearby)return null;
    return {priority:1,distance:Math.max(0,distance)};
  }

  function applyTarget(task, target) {
    if (target.property) {
      const value = 'url("' + backgroundURL(task.src).replace(/"/g, '%22') + '")';
      if (target.node.style.getPropertyValue(target.property) !== value) {
        target.node.style.setProperty(target.property, value);
      }
      return;
    }
    const image = target.image || target.node;
    image.decoding = 'async';
    image.loading = 'eager';
    image.fetchPriority = task.priority === 0 ? 'high' : 'low';
    if (image.getAttribute('src') !== task.src && image.src !== task.src) image.src = task.src;
    if (target.deferred) delete image.dataset.riDeferred;
  }

  function applyTargets(task) {
    task.targets.forEach(target => applyTarget(task, target));
  }

  function finish(task, loaded) {
    if (task.status !== 'running') return;
    task.status = loaded ? 'loaded' : 'error';
    task.preloader.onload = task.preloader.onerror = null;
    task.preloader = null;
    if(loaded){
      // Keep already received pixels on their original element even after a
      // fast scroll. This does not start a new transfer and avoids a late
      // attachment when the reader returns to a section.
      task.receivers.forEach(target=>{
        if(target.property){if(target.node.isConnected)applyTarget(task,target);return;}
        if(target.image){const owner=external.get(target.node);if(owner?.image===target.image&&new URL(owner.src,owner.base).href===task.src)applyTarget(task,target);return;}
        if(!target.node.isConnected)return;
        const source=target.node.dataset.riPortrait?{src:target.node.dataset.riPortrait,base:assetBase}:sourceFor(target.node,printing);
        if(source?.src&&new URL(source.src,source.base).href===task.src)applyTarget(task,target);
      });
      task.receivers=[];
    }
    if(!loaded&&task.attempts<2){task.status='queued';task.retryAt=performance.now()+1000;setTimeout(schedule,1050);}
    // Rebuild eligibility before starting another task. A completed old-world
    // request must never release stale queued work after a world switch.
    schedule();
  }

  function start(task) {
    task.status = 'running';
    task.attempts++;
    task.startedAt=performance.now();
    const image = new Image();
    task.preloader = image;
    image.decoding = 'async';
    image.fetchPriority = task.priority === 0 ? 'high' : 'low';
    image.onload = () => finish(task, true);
    image.onerror = () => finish(task, false);
    // Image requests work with connect-src 'none'; no fetch/XHR is used here.
    image.src = task.css ? backgroundURL(task.src) : task.src;
    if (image.complete && image.naturalWidth > 0) finish(task, true);
  }

  function allowed(node,force){
    if(!isRendered(node))return false;
    if(force)return true;
    if(openDialog)return node===openDialog||openDialog.contains(node);
    // The first font/layout pass can briefly put a neighbouring section under
    // a deep-link viewport. Start that route's own art, not that transient box.
    if(initialRoute&&!layoutSettled){
      const hash=location.hash;
      const match=/^#(?:black-white|shatserak)\/([a-z-]+)$/.exec(hash);
      let id=match?.[1]||(/#world-/.test(hash)?'world-view':hash==='#contacts'||hash==='#author'?'contacts':!hash||hash==='#home'?'home':null);
      if(id==='field-notes'||id==='bw-finale'||id==='worlds')id='books';
      const section=id&&document.getElementById(id);
      if(section&&node!==section&&!section.contains(node))return false;
    }
    return true;
  }

  function register(src, target, rect, force, base = assetBase) {
    if (!src || !rect) return;
    const order = rank(rect, force);
    if (!order) return;
    const url = new URL(src, base).href;
    let task = tasks.get(url);
    if (!task) {
      task = {src:url,status:'queued',priority:Infinity,distance:Infinity,importance:Infinity,targets:[],receivers:[],css:false,preloader:null,attempts:0,retryAt:0};
      tasks.set(url, task);
    }
    const node=target.node;
    const interactive=!target.property&&(target.image||node.dataset?.riImageSet==='switch'||['detail','zoom'].includes(node.dataset?.riContext)||node.matches?.('.bw-worklamp-art,.qa-jeep-art')||node.closest?.('.book-shelf-card-v93,.mockup-fan-slot:first-child,.mockup-bookmark-slot'));
    const hiddenHorde=node.closest?.('.p35-parking-horde')&&document.querySelector('#bw-bonus-lamp')?.dataset.lit!=='true';
    const decoration=node.closest?.('.bw-five-seven,.merch-pineapple-v92');
    if(hiddenHorde&&!force&&order.priority===0)order.priority=1;
    // The visible control is prepared within the same lookahead; it
    // never pulls its whole distant scene ahead of the current viewport.
    if(order.priority===1&&node.dataset?.riImageSet==='switch')order.priority=.5;
    task.priority = Math.min(task.priority, order.priority);
    task.distance = Math.min(task.distance, order.distance);
    task.importance=Math.min(task.importance,interactive?0:hiddenHorde||decoration?2:1);
    task.targets.push(target);
    if(task.status!=='loaded'&&!task.receivers.some(t=>t.node===target.node&&t.image===target.image&&t.property===target.property))task.receivers.push(target);
    task.css ||= !!target.property;
    // Native product images may already be in the browser cache. Track that
    // completion rather than creating a second request for the same URL.
    const current = !target.property && (target.image||target.node).currentSrc;
    const currentURL = current ? new URL(current, document.baseURI).href : null;
    const image=target.image||target.node;
    if (task.status === 'queued' && !target.property && image.complete && image.naturalWidth > 0 && !target.deferred && currentURL === url) {
      task.status = 'loaded';
    }
  }

  function releaseBackground() {
    if (backgroundReady) return;
    backgroundReady = true;
    clearTimeout(releaseTimer);
    schedule();
  }

  function update(force = false) {
    frame = 0;
    if (!ready) return;
    force = force || printing;
    rendered = new WeakMap();
    const world = document.body.dataset.world;
    openDialog=force?null:[...document.querySelectorAll('dialog[open]')].at(-1);
    const header=document.querySelector('.header'),headerRect=header?.getBoundingClientRect();
    viewportTop=!force&&!openDialog&&headerRect&&headerRect.top<=0?Math.max(0,Math.min(innerHeight*.25,headerRect.bottom)):0;
    // Every event rebuilds the queue's eligible targets. Completed resources
    // remain cached by URL, but hidden/other-world queued work loses its place.
    tasks.forEach(task => {
      task.priority = Infinity;
      task.distance = Infinity;
      task.importance = Infinity;
      task.targets = [];
    });

    groups.forEach(group => {
      if (group.world && group.world !== world) return;
      const bounds = document.querySelector(group.bounds);
      const rect = boundsFor(bounds);
      if (group.background) {
        const item = group.background;
        const node = item.selector ? document.querySelector(item.selector) : document.getElementById(item.id);
        if (allowed(node,force)) register(item.src, {node,property:item.property}, rect, force);
      }
      if (group.portrait) {
        document.querySelectorAll('img[data-ri-portrait]').forEach(node => {
          if (allowed(node,force)) register(node.dataset.riPortrait, {node}, rect, force);
        });
      }
    });

    document.querySelectorAll('img[data-ri-deferred],img[src]').forEach(node => {
      if(node.closest('#allrecords,.ri-portal-poster'))return;
      if (!belongsToWorld(node, world)||!allowed(node,force)) return;
      const source = sourceFor(node, force);
      if (source) register(source.src, {node,deferred:!!node.dataset.riDeferred}, boundsFor(node), force, source.base);
    });

    external.forEach(item=>{
      if(item.world&&world&&item.world!==world)return;
      if(allowed(item.bounds,force))register(item.src,{node:item.owner,image:item.image},boundsFor(item.bounds),force,item.base);
    });

    const eligible = [...tasks.values()].filter(task => task.targets.length)
      .sort((a,b) => a.priority - b.priority || (a.priority===0?a.importance-b.importance||a.distance-b.distance:a.distance-b.distance||a.importance-b.importance));
    eligible.forEach(task => {
      if (task.status === 'loaded') applyTargets(task);
      else if (task.status === 'running') {
        task.preloader.fetchPriority=task.priority===0?'high':'low';
      }
    });
    // Keep partial downloads in flight: abandoning them wastes bandwidth when
    // the reader scrolls back. A fourth slot is reserved for newly visible art.
    tasks.forEach(task=>{if(task.status==='running'&&!task.targets.length)task.preloader.fetchPriority='low';});
    const running=()=>[...tasks.values()].filter(task=>task.status==='running');
    for(const task of eligible){
      if(task.status!=='queued'||task.retryAt>performance.now())continue;
      let active=running();
      if(!force&&active.length>=maximumActive)continue;
      if(!force&&active.length>=ordinaryActive&&!(task.priority===0&&active.some(t=>t.priority>0)))continue;
      if(!force&&task.priority>0&&(active.some(t=>t.priority>0&&t.targets.length)||eligible.some(t=>t.status==='queued'&&t.priority===0)))continue;
      if(!force&&task.priority===2&&eligible.some(t=>t.priority<2&&(t.status==='running'||t.status==='queued')))continue;
      start(task);
    }
    if (layoutSettled && !eligible.some(task => task.priority === 0 && task.status === 'running')) {
      releaseBackground();
    }
  }

  function schedule() {
    if (ready && !frame) frame = requestAnimationFrame(() => update());
  }

  function initialize() {
    ready = true;
    schedule();
    // Prioritize the real first viewport while the route and initial font
    // layout settle. No input is needed to unlock preloading, and slow fonts or
    // a stalled critical image cannot hold the rest of the world indefinitely.
    releaseTimer = setTimeout(releaseBackground, 1000);

    setTimeout(()=>{initialRoute=false;schedule();},2500);
    Promise.resolve(document.fonts?.ready).then(() => {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        layoutSettled = true;
        schedule();
      }));
    });
  }

  addEventListener('ri:atmosphere', schedule);
  addEventListener('scroll', () => {
    const y = scrollY;
    if (Math.abs(y - lastY) > 4) direction = y < lastY ? -1 : 1;
    lastY = y;

    schedule();
  }, {passive:true});
  addEventListener('resize', schedule, {passive:true});
  addEventListener('hashchange', schedule);
  addEventListener('pageshow', schedule);
  ['wheel','touchstart','pointerdown','keydown'].forEach(type=>addEventListener(type,()=>{initialRoute=false;schedule();},{passive:true}));
  addEventListener('online',()=>{tasks.forEach(t=>{if(t.status==='error'){t.status='queued';t.attempts=0;}});schedule();});
  addEventListener('beforeprint', () => {
    printing = true;
    update(true);
  });
  addEventListener('afterprint', () => {
    printing = false;
    schedule();
  });
  const mutations=new MutationObserver(records=>{
    if(records.some(r=>r.type==='childList'||['open','hidden','data-world','data-lit'].includes(r.attributeName)))schedule();
  });
  mutations.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['open','hidden','data-world','data-lit']});
  window.RiImageLoading=Object.freeze({
    refresh:schedule,
    request(image,src,{owner,bounds=owner,world}={}){
      if(!image||!src||!owner)return;
      const previous=external.get(owner);
      if(previous?.image===image&&previous.src===src&&previous.bounds===bounds&&previous.world===world)return;
      external.set(owner,{image,src,owner,bounds,world,base:assetBase});schedule();
    },
    snapshot:()=>({active:[...tasks.values()].filter(t=>t.status==='running').length,max:maximumActive,external:external.size,tasks:[...tasks.values()].map(t=>({src:t.src,status:t.status,priority:t.priority,distance:t.distance,attempts:t.attempts}))})
  });
  if (ready) initialize();
  else document.addEventListener('DOMContentLoaded', initialize, {once:true});
})();

;
/* focus-input-v110.js?v=110 */
/* Keep focus movement for reading and dialogs; show control outlines for keyboard use. */
(() => {
  'use strict';
  if(window.RiFocusInput)return;
  const root=document.documentElement;
  function setMode(mode){
    if(root.dataset.riFocusInput!==mode)root.dataset.riFocusInput=mode;
  }
  let initial='pointer';
  try{
    const active=document.activeElement;
    if(active&&active!==document.body&&active.matches(':focus-visible')&&!active.matches('[tabindex="-1"]'))initial='keyboard';
  }catch{}
  setMode(initial);
  const pointer=()=>setMode('pointer');
  ['pointerdown','touchstart','mousedown'].forEach(type=>document.addEventListener(type,pointer,{capture:true,passive:true}));
  const navigation=new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','PageUp','PageDown','Enter',' ','Escape']);
  document.addEventListener('keydown',event=>{
    if(event.isComposing||event.metaKey||event.altKey||event.ctrlKey)return;
    const editable=event.target instanceof Element&&event.target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]');
    if(event.key==='Tab'||(!editable&&navigation.has(event.key)))setMode('keyboard');
  },true);
  window.RiFocusInput=Object.freeze({get mode(){return root.dataset.riFocusInput;}});
})();

;
/* arrow-icons-v109.js?v=109 */
/* Draw navigation arrows as vectors so mobile emoji fonts cannot replace them. */
(() => {
  'use strict';
  if (window.RiArrowIcons) return;
  const paths = {
    '↗':'M5 19 19 5M5 5h14v14',
    '↘':'M5 5 19 19M5 19h14V5',
    '↙':'M19 5 5 19M5 5v14h14',
    '↖':'M19 19 5 5M5 19V5h14',
    '↑':'M12 20V4M5 11l7-7 7 7',
    '↓':'M12 4v16M5 13l7 7 7-7',
    '←':'M20 12H4m7-7-7 7 7 7',
    '→':'M4 12h16m-7-7 7 7-7 7',
    '↔':'M4 12h16M9 7l-5 5 5 5m6-10 5 5-5 5',
    '↕':'M12 4v16M7 9l5-5 5 5M7 15l5 5 5-5',
    '⤢':'M14 4h6v6m0-6-6 6M10 20H4v-6m0 6 6-6'
  };
  const arrows = /([↗↘↙↖↑↓←→↔↕⤢])[\uFE0E\uFE0F]?/gu;
  const skip = 'script,style,textarea,input,select,option,code,pre,svg,math,[contenteditable],[data-ri-arrows-skip]';
  const ns = 'http://www.w3.org/2000/svg';
  function create(character) {
    const svg = document.createElementNS(ns,'svg');
    svg.setAttribute('class','ri-arrow-icon-v109');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('width','1em');svg.setAttribute('height','1em');
    svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
    svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');
    svg.setAttribute('stroke-width','1.5');
    svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
    const path = document.createElementNS(ns,'path');
    path.setAttribute('d',paths[character]);svg.append(path);
    return svg;
  }
  function repairText(node) {
    const parent = node.parentElement;
    if (!parent || parent.closest(skip)) return;
    const text = node.data;
    arrows.lastIndex = 0;
    if (!arrows.test(text)) return;
    arrows.lastIndex = 0;
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const match of text.matchAll(arrows)) {
      if (match.index > cursor) fragment.append(document.createTextNode(text.slice(cursor,match.index)));
      fragment.append(create(match[1]));cursor = match.index + match[0].length;
    }
    if (cursor < text.length) fragment.append(document.createTextNode(text.slice(cursor)));
    node.replaceWith(fragment);
  }
  function repair(root) {
    if (root.nodeType === Node.TEXT_NODE) {repairText(root);return;}
    if (root.nodeType !== Node.ELEMENT_NODE || root.closest(skip)) return;
    const walker = document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=[];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(repairText);
  }
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'characterData') repairText(record.target);
      else record.addedNodes.forEach(repair);
    }
  });
  repair(document.body);
  observer.observe(document.body,{subtree:true,childList:true,characterData:true});
  window.RiArrowIcons = Object.freeze({refresh:repair});
})();

;
/* questions-data-v16.js?v=45 */
/* Titles are editorial paraphrases; question retains the source text. No video answers reproduced. */
window.RiQAData = {
  "sources": [
    {
      "id": 201,
      "title": "Ваза 1",
      "url": "https://t.me/riguva/201",
      "publishedAt": "2023-11-19T17:21:30+00:00"
    },
    {
      "id": 798,
      "title": "Ваза 2",
      "url": "https://t.me/riguva/798",
      "publishedAt": "2024-05-18T14:45:17+00:00"
    },
    {
      "id": 1054,
      "title": "Ваза 3",
      "url": "https://t.me/riguva/1054",
      "publishedAt": "2024-09-28T09:08:04+00:00"
    }
  ],
  "categories": [
    {
      "id": "world",
      "label": "Мир после Катастрофы"
    },
    {
      "id": "characters",
      "label": "Герои и их прошлое"
    },
    {
      "id": "relationships",
      "label": "Чувства и отношения"
    },
    {
      "id": "plot",
      "label": "Сюжет и финал"
    },
    {
      "id": "writing",
      "label": "Как создавались книги"
    },
    {
      "id": "books",
      "label": "Книги и издания"
    },
    {
      "id": "author",
      "label": "Об авторе"
    }
  ],
  "questions": [
    {
      "id": "q201-001",
      "category": "author",
      "title": "Что такое «Ваза с вопросами»?",
      "question": "Что такое ваза с вопросами?",
      "url": "https://t.me/riguva/199",
      "source": 201,
      "sourceQuestionId": "q-201-1-1-s1",
      "publishedAt": "2023-11-19T17:16:11+00:00",
      "answerType": "video",
      "duration": "2:37"
    },
    {
      "id": "q201-002",
      "category": "books",
      "title": "Когда будет следующая книга?",
      "question": "Когда будет следующая книга?",
      "url": "https://t.me/riguva/199",
      "source": 201,
      "sourceQuestionId": "q-201-1-1-s2",
      "publishedAt": "2023-11-19T17:16:11+00:00",
      "answerType": "video",
      "duration": "2:37"
    },
    {
      "id": "q201-003",
      "category": "books",
      "title": "Будет ли продолжение «Черного Белого»?",
      "question": "Будет ли продолжение ЧБ?",
      "url": "https://t.me/riguva/200",
      "source": 201,
      "sourceQuestionId": "q-201-2-1",
      "publishedAt": "2023-11-19T17:16:56+00:00",
      "answerType": "video",
      "duration": "1:24"
    },
    {
      "id": "q201-004",
      "category": "characters",
      "title": "Что случилось с отцом Райана?",
      "question": "Что случилось с отцом Райана?",
      "url": "https://t.me/riguva/222",
      "source": 201,
      "sourceQuestionId": "q-201-3-1",
      "publishedAt": "2023-11-23T15:40:51+00:00",
      "answerType": "video",
      "duration": "2:20"
    },
    {
      "id": "q201-005",
      "category": "writing",
      "title": "Как долго Ри писала серию?",
      "question": "Как долго я писала серию? И смогу ли так ещё?",
      "url": "https://t.me/riguva/235",
      "source": 201,
      "sourceQuestionId": "q-201-4-1",
      "publishedAt": "2023-11-27T11:12:30+00:00",
      "answerType": "video",
      "duration": "2:07"
    },
    {
      "id": "q201-006",
      "category": "world",
      "title": "Откуда у Блэка столько машин?",
      "question": "Откуда у Блэка столько машин? И откуда появляются новые?",
      "url": "https://t.me/riguva/268",
      "source": 201,
      "sourceQuestionId": "q-201-5-1",
      "publishedAt": "2023-12-05T13:56:22+00:00",
      "answerType": "video",
      "duration": "2:27"
    },
    {
      "id": "q201-007",
      "category": "writing",
      "title": "Жалко ли автору героев и можно ли с ними договориться?",
      "question": "Не жалко ли мне героев? И удалось ли мне договориться с кем-то из персонажей?",
      "url": "https://t.me/riguva/273",
      "source": 201,
      "sourceQuestionId": "q-201-6-1",
      "publishedAt": "2023-12-06T07:13:23+00:00",
      "answerType": "video",
      "duration": "2:53"
    },
    {
      "id": "q201-008",
      "category": "writing",
      "title": "Был ли у Джека реальный прототип?",
      "question": "Джек — это реальный человек? Были ли у него прототипы?",
      "url": "https://t.me/riguva/309",
      "source": 201,
      "sourceQuestionId": "q-201-7-1",
      "publishedAt": "2023-12-10T16:02:09+00:00",
      "answerType": "video",
      "duration": "2:24"
    },
    {
      "id": "q201-009",
      "category": "writing",
      "title": "Кто первым прочитал книги?",
      "question": "Кто стал первым читателем? И какая была реакция?",
      "url": "https://t.me/riguva/322",
      "source": 201,
      "sourceQuestionId": "q-201-8-1",
      "publishedAt": "2023-12-13T19:40:10+00:00",
      "answerType": "video",
      "duration": "2:09"
    },
    {
      "id": "q201-010",
      "category": "world",
      "title": "Почему действие происходит в Америке?",
      "question": "Почему действие происходит в Америке?",
      "url": "https://t.me/riguva/339",
      "source": 201,
      "sourceQuestionId": "q-201-9-1",
      "publishedAt": "2023-12-17T17:06:15+00:00",
      "answerType": "video",
      "duration": "2:44"
    },
    {
      "id": "q201-011",
      "category": "relationships",
      "title": "Почему Райан не выслушал Лексу после свадьбы?",
      "question": "Почему Райан не дал Лексе объясниться после свадьбы? Ведь он говорил \"я все вижу, я все замечаю\", а тут поступил как мудак.",
      "url": "https://t.me/riguva/348",
      "source": 201,
      "sourceQuestionId": "q-201-10-1",
      "publishedAt": "2023-12-20T09:08:43+00:00",
      "answerType": "video",
      "duration": "11:16"
    },
    {
      "id": "q201-012",
      "category": "world",
      "title": "Откуда в мире ЧБ ананасы и как устроены общины?",
      "question": "Откуда там ананасы? И немножко про общины в целом.",
      "url": "https://t.me/riguva/387",
      "source": 201,
      "sourceQuestionId": "q-201-11-1",
      "publishedAt": "2023-12-24T15:02:14+00:00",
      "answerType": "video",
      "duration": "3:48"
    },
    {
      "id": "q201-013",
      "category": "relationships",
      "title": "Мог ли Блэк так долго воздерживаться?",
      "question": "Вы считаете, Блэк мог столько времени воздерживаться от секса?",
      "url": "https://t.me/riguva/399",
      "source": 201,
      "sourceQuestionId": "q-201-12-1-s1",
      "publishedAt": "2023-12-28T05:46:13+00:00",
      "answerType": "video",
      "duration": "3:57"
    },
    {
      "id": "q201-014",
      "category": "books",
      "title": "Будет ли история Пирса и Кайлы?",
      "question": "Будет ли история Пирса и Кайлы?",
      "url": "https://t.me/riguva/399",
      "source": 201,
      "sourceQuestionId": "q-201-12-1-s2",
      "publishedAt": "2023-12-28T05:46:13+00:00",
      "answerType": "video",
      "duration": "3:57"
    },
    {
      "id": "q201-015",
      "category": "relationships",
      "title": "Что Джейс сказал Райану об инциденте на свадьбе?",
      "question": "Что такого сказал Джейс про инцидент на свадьбе, что Райан все простил?",
      "url": "https://t.me/riguva/410",
      "source": 201,
      "sourceQuestionId": "q-201-13-1",
      "publishedAt": "2023-12-31T15:00:05+00:00",
      "answerType": "linked-text",
      "duration": null
    },
    {
      "id": "q201-016",
      "category": "plot",
      "title": "Какой была первоначальная концовка с гибелью Райана?",
      "question": "Как бы все закончилось, если бы Райан умер от взрыва? \n(Первоначальная концовка)",
      "url": "https://t.me/riguva/419",
      "source": 201,
      "sourceQuestionId": "q-201-14-1",
      "publishedAt": "2024-01-03T16:47:32+00:00",
      "answerType": "video",
      "duration": "8:10"
    },
    {
      "id": "q201-017",
      "category": "characters",
      "title": "Почему Лексе нравится Рианна?",
      "question": "Лексе нравилась Рианна, потому что она нравится мне? Почему именно Рианна?",
      "url": "https://t.me/riguva/432",
      "source": 201,
      "sourceQuestionId": "q-201-15-1",
      "publishedAt": "2024-01-13T11:44:07+00:00",
      "answerType": "video",
      "duration": "3:10"
    },
    {
      "id": "q201-018",
      "category": "writing",
      "title": "Ри писала ради денег или удовольствия?",
      "question": "Когда писала книги, думала о деньгах? Писала, чтобы заработать или ради удовольствия?",
      "url": "https://t.me/riguva/441",
      "source": 201,
      "sourceQuestionId": "q-201-16-1",
      "publishedAt": "2024-01-14T14:26:10+00:00",
      "answerType": "video",
      "duration": "3:51"
    },
    {
      "id": "q201-019",
      "category": "author",
      "title": "Какие книги любит Ри?",
      "question": "Ваши любимые книги?",
      "url": "https://t.me/riguva/444",
      "source": 201,
      "sourceQuestionId": "q-201-17-1",
      "publishedAt": "2024-01-15T14:20:02+00:00",
      "answerType": "video",
      "duration": "5:55"
    },
    {
      "id": "q201-020",
      "category": "relationships",
      "title": "Любил ли Блэк Клэр?",
      "question": "Блэк любил Клэр?",
      "url": "https://t.me/riguva/448",
      "source": 201,
      "sourceQuestionId": "q-201-18-1-s1",
      "publishedAt": "2024-01-17T15:20:42+00:00",
      "answerType": "video",
      "duration": "4:50"
    },
    {
      "id": "q201-021",
      "category": "writing",
      "title": "Планировала ли Ри убить Лексу?",
      "question": "Была ли мысль убить Лексу?",
      "url": "https://t.me/riguva/448",
      "source": 201,
      "sourceQuestionId": "q-201-18-1-s2",
      "publishedAt": "2024-01-17T15:20:42+00:00",
      "answerType": "video",
      "duration": "4:50"
    },
    {
      "id": "q201-022",
      "category": "plot",
      "title": "Что было в видеопослании Ричарда?",
      "question": "Что Ричард записал в видео-послании?",
      "url": "https://t.me/riguva/461",
      "source": 201,
      "sourceQuestionId": "q-201-19-1",
      "publishedAt": "2024-01-21T20:41:58+00:00",
      "answerType": "video",
      "duration": "10:00"
    },
    {
      "id": "q201-023",
      "category": "plot",
      "title": "Судьба Джека была задумана с самого начала?",
      "question": "У Джека сразу была такая судьба?",
      "url": "https://t.me/riguva/470",
      "source": 201,
      "sourceQuestionId": "q-201-20-1",
      "publishedAt": "2024-01-24T14:18:19+00:00",
      "answerType": "video",
      "duration": "5:31"
    },
    {
      "id": "q201-024",
      "category": "relationships",
      "title": "Почему Блэк приехал в «Аляску» с Бьянкой после болезни Лексы?",
      "question": "Почему после убийства Гаварданера и болезни Лексы, Блэк не прислал за ней машину, а появился в \"Аляске\" с Бьянкой?",
      "url": "https://t.me/riguva/483",
      "source": 201,
      "sourceQuestionId": "q-201-21-1",
      "publishedAt": "2024-01-28T14:16:56+00:00",
      "answerType": "video",
      "duration": "3:23"
    },
    {
      "id": "q201-025",
      "category": "writing",
      "title": "Что сложнее всего в написании книг?",
      "question": "Что самое сложное в написании книг?",
      "url": "https://t.me/riguva/507",
      "source": 201,
      "sourceQuestionId": "q-201-22-1",
      "publishedAt": "2024-01-31T16:11:39+00:00",
      "answerType": "video",
      "duration": "6:14"
    },
    {
      "id": "q201-026",
      "category": "books",
      "title": "Будет ли история от лица Райана?",
      "question": "Будет ли история от лица Райана?",
      "url": "https://t.me/riguva/519",
      "source": 201,
      "sourceQuestionId": "q-201-23-1",
      "publishedAt": "2024-02-04T11:24:24+00:00",
      "answerType": "video",
      "duration": "5:00"
    },
    {
      "id": "q201-027",
      "category": "writing",
      "title": "Как появилась тетрадь-шпаргалка и училась ли Ри писательству?",
      "question": "Вопрос по тетради-шпаргалке. Как ты это придумала? Какие-то курсы писательства были?",
      "url": "https://t.me/riguva/533",
      "source": 201,
      "sourceQuestionId": "q-201-24-1",
      "publishedAt": "2024-02-07T17:24:58+00:00",
      "answerType": "video",
      "duration": "13:13"
    },
    {
      "id": "q201-028",
      "category": "books",
      "title": "Сколько книг планировалось в продолжении?",
      "question": "Сколько книг планируется в продолжении?",
      "url": "https://t.me/riguva/542",
      "source": 201,
      "sourceQuestionId": "q-201-25-1-s1",
      "publishedAt": "2024-02-11T15:20:46+00:00",
      "answerType": "video",
      "duration": "12:39"
    },
    {
      "id": "q201-029",
      "category": "plot",
      "title": "Почему Лекса не уберегла Джека от укусов у пещеры?",
      "question": "Объясните тупость Лексы, когда Джека укусили у пещеры два раза?",
      "url": "https://t.me/riguva/542",
      "source": 201,
      "sourceQuestionId": "q-201-25-1-s2",
      "publishedAt": "2024-02-11T15:20:46+00:00",
      "answerType": "video",
      "duration": "12:39"
    },
    {
      "id": "q201-030",
      "category": "plot",
      "title": "О чём Блэк и Генерал говорили по рации после захвата Глондара?",
      "question": "О чем по рации говорили Блэк с Генералом, выйдя из переговорной после захвата Глондара?",
      "url": "https://t.me/riguva/549",
      "source": 201,
      "sourceQuestionId": "q-201-26-1",
      "publishedAt": "2024-02-13T17:45:10+00:00",
      "answerType": "video",
      "duration": "3:54"
    },
    {
      "id": "q201-031",
      "category": "plot",
      "title": "Подсказки после «Цвета тишины» и эпилог: спойлеры или новая история?",
      "question": "В своем тг-канале ты даешь много подсказок, рассказываешь о том, что происходит после ЦТ. Это подогрев интереса к книге, которая скоро выйдет? Или это спойлер? И является ли эпилог спойлером?",
      "url": "https://t.me/riguva/581",
      "source": 201,
      "sourceQuestionId": "q-201-27-1",
      "publishedAt": "2024-02-17T16:24:57+00:00",
      "answerType": "video",
      "duration": "7:43"
    },
    {
      "id": "q201-032",
      "category": "writing",
      "title": "Как Ри изучала Five-seveN, оружие и кевлар для ЧБ?",
      "question": "Расскажите, откуда вы узнали про оружие для ЧБ? Про Файв-Севен и про кевлар?",
      "url": "https://t.me/riguva/590",
      "source": 201,
      "sourceQuestionId": "q-201-28-1",
      "publishedAt": "2024-02-20T15:40:12+00:00",
      "answerType": "video",
      "duration": "5:47"
    },
    {
      "id": "q201-033",
      "category": "plot",
      "title": "Почему Президент поверил в смерть Блэка?",
      "question": "Почему Президент поверил в смерть Блэка? Ведь убийца должен был сгореть вместе с ним. Тел должно было быть два.",
      "url": "https://t.me/riguva/607",
      "source": 201,
      "sourceQuestionId": "q-201-29-1",
      "publishedAt": "2024-02-24T12:51:38+00:00",
      "answerType": "video",
      "duration": "4:24"
    },
    {
      "id": "q201-034",
      "category": "plot",
      "title": "Как погибли Пирс и Трой?",
      "question": "Как погибли Пирс и Трой?",
      "url": "https://t.me/riguva/607",
      "source": 201,
      "sourceQuestionId": "q-201-29-2",
      "publishedAt": "2024-02-24T12:51:38+00:00",
      "answerType": "video",
      "duration": "4:24"
    },
    {
      "id": "q201-035",
      "category": "characters",
      "title": "Кто родители Бьянки и как она подружилась с Наитой?",
      "question": "Кто родители Бьянки? Она же явно не из простых? Как она оказалась подругой Наиты?",
      "url": "https://t.me/riguva/616",
      "source": 201,
      "sourceQuestionId": "q-201-30-1",
      "publishedAt": "2024-02-27T15:41:38+00:00",
      "answerType": "video",
      "duration": "5:10"
    },
    {
      "id": "q201-036",
      "category": "writing",
      "title": "Как Ри относится к фанфикам и историям по мотивам ЧБ?",
      "question": "Интересно узнать, как вы относитесь к тому, что люди могут вдохновляться вашей историей и писать аналоги или даже фанфики?",
      "url": "https://t.me/riguva/636",
      "source": 201,
      "sourceQuestionId": "q-201-31-1",
      "publishedAt": "2024-03-03T13:19:02+00:00",
      "answerType": "video",
      "duration": "11:06"
    },
    {
      "id": "q201-037",
      "category": "writing",
      "title": "Что Ри думает о сходстве ЧБ с «Пеплом» Мери Ли?",
      "question": "Как вы относитесь к тому, что книги Мери Ли \"Пепел\" очень похожи на ваши? Вы знакомы с автором? Кто кого вдохновил первый?",
      "url": "https://t.me/riguva/642",
      "source": 201,
      "sourceQuestionId": "q-201-32-1",
      "publishedAt": "2024-03-05T14:13:47+00:00",
      "answerType": "video",
      "duration": "10:02"
    },
    {
      "id": "q201-038",
      "category": "characters",
      "title": "Какое прошлое связывает Блэка и Джейса?",
      "question": "Что за кусок общей истории у Блэка и Джейса?",
      "url": "https://t.me/riguva/650",
      "source": 201,
      "sourceQuestionId": "q-201-33-1",
      "publishedAt": "2024-03-09T15:34:20+00:00",
      "answerType": "video",
      "duration": "8:41"
    },
    {
      "id": "q201-039",
      "category": "characters",
      "title": "Как нормальный человек оказался среди людоедов?",
      "question": "Как среди людоедов оказался нормальный человек? Почему они его не съели?",
      "url": "https://t.me/riguva/655",
      "source": 201,
      "sourceQuestionId": "q-201-34-1",
      "publishedAt": "2024-03-12T17:08:58+00:00",
      "answerType": "video",
      "duration": "8:22"
    },
    {
      "id": "q201-040",
      "category": "relationships",
      "title": "Почему Блэк снова спас Лексу после свадьбы?",
      "question": "Что было с Блэком после того, как Лексу увезли в Сферу после свадьбы? Что побудило в очередной раз ее спасти? И как он скоординировал генерала Кронга?",
      "url": "https://t.me/riguva/655",
      "source": 201,
      "sourceQuestionId": "q-201-34-2",
      "publishedAt": "2024-03-12T17:08:58+00:00",
      "answerType": "video",
      "duration": "8:22"
    },
    {
      "id": "q201-041",
      "category": "relationships",
      "title": "Зачем Блэк предложил Лексе ананас?",
      "question": "Зачем Блэк предложил мисс Ройс ананас? Ведь в тот момент он к ней ничего не испытывал.",
      "url": "https://t.me/riguva/660",
      "source": 201,
      "sourceQuestionId": "q-201-35-1",
      "publishedAt": "2024-03-16T14:10:41+00:00",
      "answerType": "video",
      "duration": "2:36"
    },
    {
      "id": "q201-042",
      "category": "world",
      "title": "Куда исчезли домашние и фермерские животные?",
      "question": "Где домашние животные? Кошки, собаки? И фермерские: коровы, овцы и тд?",
      "url": "https://t.me/riguva/668",
      "source": 201,
      "sourceQuestionId": "q-201-36-1",
      "publishedAt": "2024-03-19T15:15:42+00:00",
      "answerType": "video",
      "duration": "5:56"
    },
    {
      "id": "q201-043",
      "category": "world",
      "title": "Что вызвало Катастрофу и появление мутантов?",
      "question": "Что было причиной Катастрофы? Из-за чего люди превратились в мутантов?",
      "url": "https://t.me/riguva/672",
      "source": 201,
      "sourceQuestionId": "q-201-37-1",
      "publishedAt": "2024-03-23T14:47:26+00:00",
      "answerType": "video",
      "duration": "4:12"
    },
    {
      "id": "q201-044",
      "category": "world",
      "title": "Откуда в Гродже небоскрёбы и кто обслуживает лифты?",
      "question": "Откуда небоскрёбы в Гродже? Кто обслуживает лифты?",
      "url": "https://t.me/riguva/672",
      "source": 201,
      "sourceQuestionId": "q-201-37-2",
      "publishedAt": "2024-03-23T14:47:26+00:00",
      "answerType": "video",
      "duration": "4:12"
    },
    {
      "id": "q201-045",
      "category": "writing",
      "title": "Есть ли у героев реальные прототипы?",
      "question": "Есть ли у героев реальные прототипы?",
      "url": "https://t.me/riguva/672",
      "source": 201,
      "sourceQuestionId": "q-201-37-3",
      "publishedAt": "2024-03-23T14:47:26+00:00",
      "answerType": "video",
      "duration": "4:12"
    },
    {
      "id": "q201-046",
      "category": "author",
      "title": "Кем Ри стала бы в мире ЧБ?",
      "question": "Вы попаданка в мире ЧБ. Кто вы? Что будете делать?",
      "url": "https://t.me/riguva/688",
      "source": 201,
      "sourceQuestionId": "q-201-38-1",
      "publishedAt": "2024-04-02T16:20:17+00:00",
      "answerType": "video",
      "duration": "2:48"
    },
    {
      "id": "q201-047",
      "category": "relationships",
      "title": "Почему Лекса доверилась Пирсу перед аукционом?",
      "question": "Почему Лекса так легко взяла таблетку от Пирса перед аукционом? Она ему настолько доверяла?",
      "url": "https://t.me/riguva/695",
      "source": 201,
      "sourceQuestionId": "q-201-39-1",
      "publishedAt": "2024-04-06T17:00:11+00:00",
      "answerType": "video",
      "duration": "3:58"
    },
    {
      "id": "q201-048",
      "category": "books",
      "title": "Почему после ЧБ долго не выходили новые книги?",
      "question": "Почему вы больше не выпустили ни одной книги?",
      "url": "https://t.me/riguva/698",
      "source": 201,
      "sourceQuestionId": "q-201-40-1",
      "publishedAt": "2024-04-09T14:27:06+00:00",
      "answerType": "video",
      "duration": "23:48"
    },
    {
      "id": "q201-049",
      "category": "writing",
      "title": "Ожидала ли Ри популярности серии?",
      "question": "Думали ли вы, что книги станут популярными?",
      "url": "https://t.me/riguva/705",
      "source": 201,
      "sourceQuestionId": "q-201-41-1",
      "publishedAt": "2024-04-16T14:07:38+00:00",
      "answerType": "video",
      "duration": "3:29"
    },
    {
      "id": "q201-050",
      "category": "characters",
      "title": "Как Блэк провёл свой день рождения?",
      "question": "Как мистер Блэк провел свой день рождения?",
      "url": "https://t.me/riguva/705",
      "source": 201,
      "sourceQuestionId": "q-201-41-2",
      "publishedAt": "2024-04-16T14:07:38+00:00",
      "answerType": "video",
      "duration": "3:29"
    },
    {
      "id": "q201-051",
      "category": "relationships",
      "title": "Почему Райан так странно рассказывал Лексе о суде и свадьбе?",
      "question": "Почему Райан был такой странный, когда рассказывал Лексе про суд и свадьбу? Почему решил, что ее должно от этого тошнить?",
      "url": "https://t.me/riguva/713",
      "source": 201,
      "sourceQuestionId": "q-201-42-1",
      "publishedAt": "2024-04-20T17:15:33+00:00",
      "answerType": "video",
      "duration": "3:38"
    },
    {
      "id": "q201-052",
      "category": "world",
      "title": "Откуда берутся контейнеры с едой?",
      "question": "Откуда контейнеры с едой?",
      "url": "https://t.me/riguva/720",
      "source": 201,
      "sourceQuestionId": "q-201-43-1",
      "publishedAt": "2024-04-23T16:27:35+00:00",
      "answerType": "video",
      "duration": "6:06"
    },
    {
      "id": "q201-053",
      "category": "relationships",
      "title": "Изменились бы отношения Лексы и Райана, если бы Гаварданер выжил?",
      "question": "Если бы Лекса не убила Гаварданера, это бы повлияло на их отношения с Райаном?",
      "url": "https://t.me/riguva/720",
      "source": 201,
      "sourceQuestionId": "q-201-43-2",
      "publishedAt": "2024-04-23T16:27:35+00:00",
      "answerType": "video",
      "duration": "6:06"
    },
    {
      "id": "q201-054",
      "category": "writing",
      "title": "Как появились мир, история и герои ЧБ?",
      "question": "Как зародилась история, мир и герои?",
      "url": "https://t.me/riguva/727",
      "source": 201,
      "sourceQuestionId": "q-201-44-1",
      "publishedAt": "2024-04-27T17:49:35+00:00",
      "answerType": "video",
      "duration": "11:12"
    },
    {
      "id": "q201-055",
      "category": "relationships",
      "title": "О чём Райан думал, увидев Лексу в Нью-Йорке после ссоры?",
      "question": "О чем думал Райан, когда увидел Лексу в Нью-Йорке после ссоры?",
      "url": "https://t.me/riguva/732",
      "source": 201,
      "sourceQuestionId": "q-201-45-1",
      "publishedAt": "2024-04-30T15:15:21+00:00",
      "answerType": "video",
      "duration": "2:36"
    },
    {
      "id": "q201-056",
      "category": "plot",
      "title": "Райан предвидел покушение или случайно спасся в сейфе?",
      "question": "Райан предполагал как будет совершенно покушение? Сейф — это удачное стечение обстоятельств, или Райан так рассчитывал на случай взрыва?",
      "url": "https://t.me/riguva/746",
      "source": 201,
      "sourceQuestionId": "q-201-46-1",
      "publishedAt": "2024-05-04T18:04:33+00:00",
      "answerType": "video",
      "duration": "5:53"
    },
    {
      "id": "q201-057",
      "category": "characters",
      "title": "Как Президент отреагировал, узнав, что глава Гроджтауна его пасынок?",
      "question": "Как отреагировал Президент, когда узнал, что главнокомандующий Гроджтауна — его пасынок?",
      "url": "https://t.me/riguva/759",
      "source": 201,
      "sourceQuestionId": "q-201-47-1",
      "publishedAt": "2024-05-07T12:56:25+00:00",
      "answerType": "video",
      "duration": "5:09"
    },
    {
      "id": "q201-058",
      "category": "characters",
      "title": "Почему Джек пропустил день рождения Лексы?",
      "question": "Почему Джек не пришел на день рождения Лексы? Где он был?",
      "url": "https://t.me/riguva/776",
      "source": 201,
      "sourceQuestionId": "q-201-48-1",
      "publishedAt": "2024-05-11T07:33:18+00:00",
      "answerType": "video",
      "duration": "3:03"
    },
    {
      "id": "q201-059",
      "category": "characters",
      "title": "Почему Лекса такая тупица?",
      "question": "Почему Лекса такая тупица?",
      "url": "https://t.me/riguva/787",
      "source": 201,
      "sourceQuestionId": "q-201-49-1",
      "publishedAt": "2024-05-14T12:06:14+00:00",
      "answerType": "video",
      "duration": "9:02"
    },
    {
      "id": "q798-001",
      "category": "author",
      "title": "Есть ли у Ри мужчина?",
      "question": "У вас есть мужчина?",
      "url": "https://t.me/riguva/797",
      "source": 798,
      "sourceQuestionId": "q-798-1-1",
      "publishedAt": "2024-05-18T14:43:07+00:00",
      "answerType": "video",
      "duration": "4:24"
    },
    {
      "id": "q798-002",
      "category": "relationships",
      "title": "Как Блэк реагировал на кошмары Лексы?",
      "question": "Как Блэк реагировал на кошмары Лексы?",
      "url": "https://t.me/riguva/797",
      "source": 798,
      "sourceQuestionId": "q-798-1-2",
      "publishedAt": "2024-05-18T14:43:07+00:00",
      "answerType": "video",
      "duration": "4:24"
    },
    {
      "id": "q798-003",
      "category": "relationships",
      "title": "Почему Пирс так трепетно относится к Лексе в «Цвете тишины»?",
      "question": "Что случилось с Пирсом, что в ЦТ он с трепетом относился к Лексе?",
      "url": "https://t.me/riguva/797",
      "source": 798,
      "sourceQuestionId": "q-798-1-3",
      "publishedAt": "2024-05-18T14:43:07+00:00",
      "answerType": "video",
      "duration": "4:24"
    },
    {
      "id": "q798-004",
      "category": "books",
      "title": "Планировались ли переводы книг на другие языки?",
      "question": "Планируется ли перевод книг на другие языки?",
      "url": "https://t.me/riguva/811",
      "source": 798,
      "sourceQuestionId": "q-798-2-1",
      "publishedAt": "2024-05-26T13:41:27+00:00",
      "answerType": "video",
      "duration": "10:20"
    },
    {
      "id": "q798-005",
      "category": "relationships",
      "title": "Когда Блэк расстался с Бьянкой?",
      "question": "В какой момент Блэк расстался с Бьянкой?",
      "url": "https://t.me/riguva/814",
      "source": 798,
      "sourceQuestionId": "q-798-3-1",
      "publishedAt": "2024-05-28T13:16:04+00:00",
      "answerType": "video",
      "duration": "3:23"
    },
    {
      "id": "q798-006",
      "category": "books",
      "title": "Почему Ри не печаталась в издательстве?",
      "question": "Почему не печатаетесь в издательстве?",
      "url": "https://t.me/riguva/838",
      "source": 798,
      "sourceQuestionId": "q-798-4-1",
      "publishedAt": "2024-06-17T15:19:00+00:00",
      "answerType": "video",
      "duration": "6:01"
    },
    {
      "id": "q798-007",
      "category": "writing",
      "title": "Тяжело ли было прощаться с Райаном и остальными героями?",
      "question": "Тяжело ли было расстаться с таким героем как Райан? Как прошло прощание с героями в целом?",
      "url": "https://t.me/riguva/838",
      "source": 798,
      "sourceQuestionId": "q-798-4-2",
      "publishedAt": "2024-06-17T15:19:00+00:00",
      "answerType": "video",
      "duration": "6:01"
    },
    {
      "id": "q798-008",
      "category": "relationships",
      "title": "Почему Лексу поселили именно в комнате Блэка?",
      "question": "Зачем Лексу положили в комнате Блэка? Ведь в его доме полно гостевых.",
      "url": "https://t.me/riguva/838",
      "source": 798,
      "sourceQuestionId": "q-798-4-3",
      "publishedAt": "2024-06-17T15:19:00+00:00",
      "answerType": "video",
      "duration": "6:01"
    },
    {
      "id": "q798-009",
      "category": "writing",
      "title": "Хотелось ли Ри переписать книги и какие ошибки она в них видит?",
      "question": "Было ли желание переписать книги? И что за косяки вы в них видите?",
      "url": "https://t.me/riguva/845",
      "source": 798,
      "sourceQuestionId": "q-798-5-1",
      "publishedAt": "2024-06-22T13:50:15+00:00",
      "answerType": "video",
      "duration": "14:22"
    },
    {
      "id": "q798-010",
      "category": "plot",
      "title": "Что Блэк сделал с Реввера в конце?",
      "question": "Что Блэк сделал с Реввера в конце?",
      "url": "https://t.me/riguva/852",
      "source": 798,
      "sourceQuestionId": "q-798-6-1",
      "publishedAt": "2024-06-26T14:36:56+00:00",
      "answerType": "video",
      "duration": "8:13"
    },
    {
      "id": "q798-011",
      "category": "characters",
      "title": "Что Наита хотела изменить в своей жизни?",
      "question": "Наита сказала, что она недовольна своей жизнью и хотела бы ее изменить. Чем недовольна, и что изменить?",
      "url": "https://t.me/riguva/852",
      "source": 798,
      "sourceQuestionId": "q-798-6-2",
      "publishedAt": "2024-06-26T14:36:56+00:00",
      "answerType": "video",
      "duration": "8:13"
    },
    {
      "id": "q798-012",
      "category": "world",
      "title": "Есть ли другие люди, похожие на Джека?",
      "question": "Есть ли ещё такие люди как Джек?",
      "url": "https://t.me/riguva/870",
      "source": 798,
      "sourceQuestionId": "q-798-7-1",
      "publishedAt": "2024-06-30T13:18:48+00:00",
      "answerType": "video",
      "duration": "11:54"
    },
    {
      "id": "q798-013",
      "category": "author",
      "title": "Кто любимый герой Ри?",
      "question": "Ваш любимый герой?",
      "url": "https://t.me/riguva/870",
      "source": 798,
      "sourceQuestionId": "q-798-7-2",
      "publishedAt": "2024-06-30T13:18:48+00:00",
      "answerType": "video",
      "duration": "11:54"
    },
    {
      "id": "q798-014",
      "category": "writing",
      "title": "Как Ри относится к сценам 18+?",
      "question": "Как вы относитесь к сценам 18+?",
      "url": "https://t.me/riguva/870",
      "source": 798,
      "sourceQuestionId": "q-798-7-3",
      "publishedAt": "2024-06-30T13:18:48+00:00",
      "answerType": "video",
      "duration": "11:54"
    },
    {
      "id": "q798-015",
      "category": "plot",
      "title": "Что происходило на Карибах: мутанты, провизия и взрыв машины?",
      "question": "Почему на Карибах не было мутантов? Кто им скидывал провизию, если все считали их погибшими? Кто взорвал машину? Сыновья? Может, они все же не погибли?",
      "url": "https://t.me/riguva/882",
      "source": 798,
      "sourceQuestionId": "q-798-8-1",
      "publishedAt": "2024-07-09T15:23:38+00:00",
      "answerType": "video",
      "duration": "18:23"
    },
    {
      "id": "q798-016",
      "category": "plot",
      "title": "Почему у Лексы и Райана такой эпилог?",
      "question": "Почему вы решили сделать именно такую концовку-эпилог, где Лекса и Райан умирают?",
      "url": "https://t.me/riguva/882",
      "source": 798,
      "sourceQuestionId": "q-798-8-2",
      "publishedAt": "2024-07-09T15:23:38+00:00",
      "answerType": "video",
      "duration": "18:23"
    },
    {
      "id": "q798-017",
      "category": "writing",
      "title": "Как писалась линия потери Дэйтона и переживаний Лексы?",
      "question": "Как вы описывали чувства Лексы после смерти Дэйтона? Откуда вдохновились психиатрической линией? Вы планировали убивать Дэя?",
      "url": "https://t.me/riguva/882",
      "source": 798,
      "sourceQuestionId": "q-798-8-3",
      "publishedAt": "2024-07-09T15:23:38+00:00",
      "answerType": "video",
      "duration": "18:23"
    },
    {
      "id": "q798-018",
      "category": "plot",
      "title": "Почему Райан не увидел видео Ричарда?",
      "question": "Почему Райану не показали видео Ричарда?",
      "url": "https://t.me/riguva/882",
      "source": 798,
      "sourceQuestionId": "q-798-8-4",
      "publishedAt": "2024-07-09T15:23:38+00:00",
      "answerType": "video",
      "duration": "18:23"
    },
    {
      "id": "q798-019",
      "category": "relationships",
      "title": "Почему Блэк оставил без последствий поцелуй Лексы и Джейса?",
      "question": "Почему мистер Блэк никак не отреагировал на поцелуй Лексы и Джейса после дня рождения, тем более, что уже был пьян? \n(Тут же ответы на то, как он об этом узнал, от кого, и почему оставил такой инцидент без последствий)",
      "url": "https://t.me/riguva/916",
      "source": 798,
      "sourceQuestionId": "q-798-9-1",
      "publishedAt": "2024-07-15T16:15:01+00:00",
      "answerType": "video",
      "duration": "8:31"
    },
    {
      "id": "q798-020",
      "category": "world",
      "title": "Почему мутанты не почуяли Лексу на парковке торгового центра?",
      "question": "Почему на парковке торгового центра мутанты не почуяли Лексу?",
      "url": "https://t.me/riguva/916",
      "source": 798,
      "sourceQuestionId": "q-798-9-2",
      "publishedAt": "2024-07-15T16:15:01+00:00",
      "answerType": "video",
      "duration": "8:31"
    },
    {
      "id": "q798-021",
      "category": "plot",
      "title": "Почему Райан убил Президента без пыток?",
      "question": "Почему Райан именно так убил Президента? Без пыток и мучений.",
      "url": "https://t.me/riguva/955",
      "source": 798,
      "sourceQuestionId": "q-798-10-1",
      "publishedAt": "2024-08-02T15:59:59+00:00",
      "answerType": "video",
      "duration": "10:24"
    },
    {
      "id": "q798-022",
      "category": "relationships",
      "title": "Когда Блэк понял, что любит Лексу?",
      "question": "В какой момент Блэк понял, что любит Лексу?",
      "url": "https://t.me/riguva/978",
      "source": 798,
      "sourceQuestionId": "q-798-11-1",
      "publishedAt": "2024-08-18T15:16:27+00:00",
      "answerType": "video",
      "duration": "9:32"
    },
    {
      "id": "q798-023",
      "category": "relationships",
      "title": "Когда Джейс понял, что любит Лексу?",
      "question": "В какой момент Джейс понял, что любит Лексу?",
      "url": "https://t.me/riguva/978",
      "source": 798,
      "sourceQuestionId": "q-798-11-2",
      "publishedAt": "2024-08-18T15:16:27+00:00",
      "answerType": "video",
      "duration": "9:32"
    },
    {
      "id": "q798-024",
      "category": "writing",
      "title": "Как Ри относится к фанфикам и историям по мотивам ЧБ?",
      "question": "Как вы относитесь к тому, что люди могут вдохновляться вашей историей и писать аналоги и фанфики?",
      "url": "https://t.me/riguva/987",
      "source": 798,
      "sourceQuestionId": "q-798-12-1",
      "publishedAt": "2024-08-27T17:49:25+00:00",
      "answerType": "video",
      "duration": "11:47"
    },
    {
      "id": "q798-025",
      "category": "relationships",
      "title": "Мог ли Блэк не влюбиться в Лексу?",
      "question": "У Блэка был шанс не влюбиться в Лексу?",
      "url": "https://t.me/riguva/987",
      "source": 798,
      "sourceQuestionId": "q-798-12-2",
      "publishedAt": "2024-08-27T17:49:25+00:00",
      "answerType": "video",
      "duration": "11:47"
    },
    {
      "id": "q798-026",
      "category": "relationships",
      "title": "Чьи чувства сильнее: Лексы или Блэка?",
      "question": "Чьи чувства сильнее, Лексы или Блэка?",
      "url": "https://t.me/riguva/987",
      "source": 798,
      "sourceQuestionId": "q-798-12-3",
      "publishedAt": "2024-08-27T17:49:25+00:00",
      "answerType": "video",
      "duration": "11:47"
    },
    {
      "id": "q798-027",
      "category": "writing",
      "title": "Что вдохновило Ри на «Черный Белый»?",
      "question": "Что меня вдохновило на написание ЧБ?",
      "url": "https://t.me/riguva/987",
      "source": 798,
      "sourceQuestionId": "q-798-12-4",
      "publishedAt": "2024-08-27T17:49:25+00:00",
      "answerType": "video",
      "duration": "11:47"
    },
    {
      "id": "q798-028",
      "category": "characters",
      "title": "Как Реввера пришёл к власти и почему стал жестоким?",
      "question": "Как Реввера пришел к власти? Как он справился с наркозависимостью? Почему он любил насилие? Будь то девушка или арена, откуда это в нем?",
      "url": "https://t.me/riguva/987",
      "source": 798,
      "sourceQuestionId": "q-798-12-5",
      "publishedAt": "2024-08-27T17:49:25+00:00",
      "answerType": "video",
      "duration": "11:47"
    },
    {
      "id": "q798-029",
      "category": "relationships",
      "title": "Почему после свадьбы Блэк сначала прогнал Лексу, а потом не отпустил?",
      "question": "После свадьбы Блэк велел Лексе уйти, но она не ушла. Почему когда потом Лекса спросила, уйти ли ей, он ответил \"нет\"?",
      "url": "https://t.me/riguva/998",
      "source": 798,
      "sourceQuestionId": "q-798-13-1",
      "publishedAt": "2024-08-31T11:19:30+00:00",
      "answerType": "video",
      "duration": "8:34"
    },
    {
      "id": "q798-030",
      "category": "writing",
      "title": "Автор заранее знает ответы на вопросы о мире и героях?",
      "question": "Вы знаете ответы на все вопросы? Вы все это прорабатывали в момент написания книг или приходится додумывать на ходу?",
      "url": "https://t.me/riguva/998",
      "source": 798,
      "sourceQuestionId": "q-798-13-2",
      "publishedAt": "2024-08-31T11:19:30+00:00",
      "answerType": "video",
      "duration": "8:34"
    },
    {
      "id": "q798-031",
      "category": "author",
      "title": "Каких писателей любит Ри?",
      "question": "Кто ваши любимые авторы?",
      "url": "https://t.me/riguva/1011",
      "source": 798,
      "sourceQuestionId": "q-798-14-1",
      "publishedAt": "2024-09-10T16:05:53+00:00",
      "answerType": "video",
      "duration": "8:52"
    },
    {
      "id": "q798-032",
      "category": "relationships",
      "title": "Что Блэк почувствовал, увидев поцелуй Лексы и Брэндана?",
      "question": "Что испытывал Блэк, когда увидел, как Лекса целуется с Брэнданом в Аляске? В моменте и потом.",
      "url": "https://t.me/riguva/1011",
      "source": 798,
      "sourceQuestionId": "q-798-14-2",
      "publishedAt": "2024-09-10T16:05:53+00:00",
      "answerType": "video",
      "duration": "8:52"
    },
    {
      "id": "q798-033",
      "category": "plot",
      "title": "Почему Райан не хотел умереть от старости?",
      "question": "Почему Райан просил уйти из жизни не от старости? Разве он не хотел как можно дольше пробыть с Лексой?",
      "url": "https://t.me/riguva/1011",
      "source": 798,
      "sourceQuestionId": "q-798-14-3",
      "publishedAt": "2024-09-10T16:05:53+00:00",
      "answerType": "video",
      "duration": "8:52"
    },
    {
      "id": "q798-034",
      "category": "relationships",
      "title": "Что Блэк чувствовал, когда Брайан напал на Лексу?",
      "question": "Что Блэк чувствовал, когда Брайан напал на Лексу в ее доме, и что думал о самой Лексе?",
      "url": "https://t.me/riguva/1024",
      "source": 798,
      "sourceQuestionId": "q-798-15-1",
      "publishedAt": "2024-09-15T10:09:32+00:00",
      "answerType": "video",
      "duration": "7:56"
    },
    {
      "id": "q798-035",
      "category": "characters",
      "title": "В какой общине врач издевался над Джеком?",
      "question": "В какой общине над Джеком издевался врач-психопат?",
      "url": "https://t.me/riguva/1024",
      "source": 798,
      "sourceQuestionId": "q-798-15-2",
      "publishedAt": "2024-09-15T10:09:32+00:00",
      "answerType": "video",
      "duration": "7:56"
    },
    {
      "id": "q798-036",
      "category": "plot",
      "title": "Сколько лет было Блэкам во время взрыва?",
      "question": "В каком возрасте взорвали Блэков? Раз он отошёл от дел, значит возраст уже был преклонный? Лет 70?",
      "url": "https://t.me/riguva/1024",
      "source": 798,
      "sourceQuestionId": "q-798-15-3",
      "publishedAt": "2024-09-15T10:09:32+00:00",
      "answerType": "video",
      "duration": "7:56"
    },
    {
      "id": "q798-037",
      "category": "world",
      "title": "Почему жители Нью-Йорка и Гроджа так по-разному одеваются?",
      "question": "Почему именно в Нью-Йорке жители ходят в необычных нарядах: балетных пачках, полуголые, цветные экстравагантные костюмы? Эта мода навеяна Капитолием из\n\"Голодных игр\"? Почему там жители не боятся носить яркую цветную одежду, в то время как в Гродже носят почти однотонную темную?",
      "url": "https://t.me/riguva/1024",
      "source": 798,
      "sourceQuestionId": "q-798-15-4",
      "publishedAt": "2024-09-15T10:09:32+00:00",
      "answerType": "video",
      "duration": "7:56"
    },
    {
      "id": "q798-038",
      "category": "author",
      "title": "Откуда появился псевдоним Гува?",
      "question": "Откуда фамилия Гува?",
      "url": "https://t.me/riguva/1032",
      "source": 798,
      "sourceQuestionId": "q-798-16-1",
      "publishedAt": "2024-09-20T15:27:51+00:00",
      "answerType": "video",
      "duration": "7:03"
    },
    {
      "id": "q798-039",
      "category": "relationships",
      "title": "Почему Райан заставил Лексу раздеться в офисе?",
      "question": "Зачем и почему Райан заставил Лексу раздеться в офисе?",
      "url": "https://t.me/riguva/1032",
      "source": 798,
      "sourceQuestionId": "q-798-16-2",
      "publishedAt": "2024-09-20T15:27:51+00:00",
      "answerType": "video",
      "duration": "7:03"
    },
    {
      "id": "q798-040",
      "category": "relationships",
      "title": "Знали ли Блэк, Пирс и Трой, как Лекса выживала в Глондаре?",
      "question": "Интересовались ли Блэк, Пирс и Трой, как Лекса жила в Глондаре, как пробилась на арену. Чувствовали ли они гордость за то, что имели отношение к ее физической подготовке и следовательно успешному выживанию? Вообще, разговаривали ли они с ней про то, как она жила за пределами Гроджа, пока ее все искали?",
      "url": "https://t.me/riguva/1032",
      "source": 798,
      "sourceQuestionId": "q-798-16-3",
      "publishedAt": "2024-09-20T15:27:51+00:00",
      "answerType": "video",
      "duration": "7:03"
    },
    {
      "id": "q798-041",
      "category": "relationships",
      "title": "Как Блэк отнёсся к тому, что команда Джейса укрывала Лексу?",
      "question": "Узнал ли Блэк о том, что команда Джейса скрывала Лексу в лесном доме? Если узнал, то как? Был ли он благодарен им, что помогли Лексе или наоборот был зол, что приказ проигнорировали?",
      "url": "https://t.me/riguva/1040",
      "source": 798,
      "sourceQuestionId": "q-798-17-1",
      "publishedAt": "2024-09-22T14:28:24+00:00",
      "answerType": "video",
      "duration": "2:50"
    },
    {
      "id": "q798-042",
      "category": "characters",
      "title": "Что Элейн знала о Лексе и смерти Ронни?",
      "question": "Элейн знала, что именно Лекса убила Ронни? И вообще историю Лексы? Почему при встрече ее волновала женитьба, а не смерть сына? Какие были их отношения с Президентом?",
      "url": "https://t.me/riguva/1041",
      "source": 798,
      "sourceQuestionId": "q-798-18-1",
      "publishedAt": "2024-09-22T14:30:26+00:00",
      "answerType": "video",
      "duration": "7:48"
    },
    {
      "id": "q798-043",
      "category": "relationships",
      "title": "Почему Лексу привлекают сложные мужчины, а не Шон?",
      "question": "Почему Лекса выбирает сложных мужчин? Тех, которые ее ранят, которые опасны, недоступны, доставляют проблемы, делают ей больно, качают на эмоциональных качелях? И почему у нее не вызывают ответные чувства такие стабильные парни, как Шон?",
      "url": "https://t.me/riguva/1042",
      "source": 798,
      "sourceQuestionId": "q-798-19-1",
      "publishedAt": "2024-09-22T14:32:11+00:00",
      "answerType": "video",
      "duration": "6:12"
    },
    {
      "id": "q1054-001",
      "category": "world",
      "title": "Почему Ник удивился ананасу, если тоже владеет Гроджтауном?",
      "question": "Когда Лекса привезла ананас, Ник был также удивлен вкусу. Но он ведь тоже владелец Гроджтауна. Почему ему недоступны фрукты и другие блага?",
      "url": "https://t.me/riguva/1053",
      "source": 1054,
      "sourceQuestionId": "q-1054-1-1",
      "publishedAt": "2024-09-28T09:06:09+00:00",
      "answerType": "video",
      "duration": "12:01"
    },
    {
      "id": "q1054-002",
      "category": "writing",
      "title": "Снились ли Ри герои и события ЧБ?",
      "question": "Снились ли вам во время написания или после герои или события? Может какой-то сон помнится?",
      "url": "https://t.me/riguva/1053",
      "source": 1054,
      "sourceQuestionId": "q-1054-1-2",
      "publishedAt": "2024-09-28T09:06:09+00:00",
      "answerType": "video",
      "duration": "12:01"
    },
    {
      "id": "q1054-003",
      "category": "characters",
      "title": "Где и как Джек пересекался с Блэком?",
      "question": "Где и как Джек пересекался с Блэком?",
      "url": "https://t.me/riguva/1053",
      "source": 1054,
      "sourceQuestionId": "q-1054-1-3",
      "publishedAt": "2024-09-28T09:06:09+00:00",
      "answerType": "video",
      "duration": "12:01"
    },
    {
      "id": "q1054-004",
      "category": "author",
      "title": "Как Ри справляется с негативом и хейтерами?",
      "question": "Сталкиваешься ли ты с негативом по поводу писательства? Бывают ли хейтеры? Если да, что помогает не обращать внимание?",
      "url": "https://t.me/riguva/1053",
      "source": 1054,
      "sourceQuestionId": "q-1054-1-4",
      "publishedAt": "2024-09-28T09:06:09+00:00",
      "answerType": "video",
      "duration": "12:01"
    },
    {
      "id": "q1054-005",
      "category": "relationships",
      "title": "Что сделал бы Блэк, сразу узнав от доктора о насилии над Лексой?",
      "question": "Что бы сделал мистер Блэк, если бы сразу узнал от доктора об изнасиловании?",
      "url": "https://t.me/riguva/1065",
      "source": 1054,
      "sourceQuestionId": "q-1054-2-1",
      "publishedAt": "2024-10-02T14:00:53+00:00",
      "answerType": "video",
      "duration": "5:53"
    },
    {
      "id": "q1054-006",
      "category": "books",
      "title": "Согласилась бы Ри на экранизацию в России?",
      "question": "Вы бы согласились на экранизацию в России?",
      "url": "https://t.me/riguva/1065",
      "source": 1054,
      "sourceQuestionId": "q-1054-2-2",
      "publishedAt": "2024-10-02T14:00:53+00:00",
      "answerType": "video",
      "duration": "5:53"
    },
    {
      "id": "q1054-007",
      "category": "writing",
      "title": "Похожа ли Лекса на саму Ри?",
      "question": "Лекса — это я?",
      "url": "https://t.me/riguva/1086",
      "source": 1054,
      "sourceQuestionId": "q-1054-3-1",
      "publishedAt": "2024-10-09T07:26:19+00:00",
      "answerType": "video",
      "duration": "5:37"
    },
    {
      "id": "q1054-008",
      "category": "books",
      "title": "Планировалась ли история по фэнтези-рисункам?",
      "question": "Будет ли история по фэнтези-картинкам?",
      "url": "https://t.me/riguva/1113",
      "source": 1054,
      "sourceQuestionId": "q-1054-4-1",
      "publishedAt": "2024-10-15T12:06:14+00:00",
      "answerType": "video",
      "duration": "12:05"
    },
    {
      "id": "q1054-009",
      "category": "plot",
      "title": "Почему Лексу не выдали Президенту в Глондаре?",
      "question": "Почему Лексу не выдали Президенту, когда она попала в Глондар? Было же ее фото/видео.",
      "url": "https://t.me/riguva/1113",
      "source": 1054,
      "sourceQuestionId": "q-1054-4-2",
      "publishedAt": "2024-10-15T12:06:14+00:00",
      "answerType": "video",
      "duration": "12:05"
    },
    {
      "id": "q1054-010",
      "category": "author",
      "title": "Читал ли мужчина Ри её книги и что о них думает?",
      "question": "Читал ли ваш мужчина ваши книги? Понравилось ли ему? И как бы вы отреагировали, если бы не понравилось?",
      "url": "https://t.me/riguva/1113",
      "source": 1054,
      "sourceQuestionId": "q-1054-4-3",
      "publishedAt": "2024-10-15T12:06:14+00:00",
      "answerType": "video",
      "duration": "12:05"
    },
    {
      "id": "q1054-011",
      "category": "characters",
      "title": "Повлиял ли каннибализм на Ронни?",
      "question": "Повлияло ли на Ронни поедание человечины?",
      "url": "https://t.me/riguva/1149",
      "source": 1054,
      "sourceQuestionId": "q-1054-5-1",
      "publishedAt": "2024-10-22T14:48:46+00:00",
      "answerType": "video",
      "duration": "1:46"
    },
    {
      "id": "q1054-012",
      "category": "characters",
      "title": "Как каннибализм родителей мог повлиять на Лексу и её семью?",
      "question": "Мог ли каннибализм родителей повлиять на Лексу? Как Ройсы сделали вывод, что это их ребенок? Может, они украли ее у кого-то? Почему одного ребенка съели, второго — нет, а третьего пытались украсть, чтобы съесть?",
      "url": "https://t.me/riguva/1181",
      "source": 1054,
      "sourceQuestionId": "q-1054-6-1",
      "publishedAt": "2024-10-30T15:24:54+00:00",
      "answerType": "video",
      "duration": "6:20"
    },
    {
      "id": "q1054-013",
      "category": "relationships",
      "title": "Что Блэк думал о следах на теле Лексы после слов доктора Лораса?",
      "question": "Что Блэк думал насчёт следов на теле Лексы после опровержения его теории доктором Лорасом?",
      "url": "https://t.me/riguva/1181",
      "source": 1054,
      "sourceQuestionId": "q-1054-6-2",
      "publishedAt": "2024-10-30T15:24:54+00:00",
      "answerType": "video",
      "duration": "6:20"
    },
    {
      "id": "q1054-014",
      "category": "world",
      "title": "Почему город разделили на северную и южную части?",
      "question": "Почему город решили разделить на северную и южную части? Почему жители этих частей не могли жить вместе?",
      "url": "https://t.me/riguva/1181",
      "source": 1054,
      "sourceQuestionId": "q-1054-6-3",
      "publishedAt": "2024-10-30T15:24:54+00:00",
      "answerType": "video",
      "duration": "6:20"
    },
    {
      "id": "q1054-015",
      "category": "plot",
      "title": "Оставил бы Блэк Лексу в Глондаре без Пирса и Троя?",
      "question": "Оставил ли Блэк Лексу в Глондаре, если бы не Пирс и Трой?",
      "url": "https://t.me/riguva/1203",
      "source": 1054,
      "sourceQuestionId": "q-1054-7-1",
      "publishedAt": "2024-11-06T14:36:51+00:00",
      "answerType": "video",
      "duration": "2:01"
    },
    {
      "id": "q1054-016",
      "category": "relationships",
      "title": "Кого выбрала бы Лекса, если бы у неё получилось с Джеком?",
      "question": "Если бы у Лексы получилось с Джеком на интимном уровне, кого бы она выбрала?",
      "url": "https://t.me/riguva/1542",
      "source": 1054,
      "sourceQuestionId": "q-1054-8-1",
      "publishedAt": "2025-02-25T16:37:54+00:00",
      "answerType": "video",
      "duration": "11:52"
    },
    {
      "id": "q1054-017",
      "category": "characters",
      "title": "Как Джек жил после последнего укуса и стали ли его глаза чёрными?",
      "question": "Как Джек участвовал в общественной жизни после последнего укуса? Его глаза были черными?",
      "url": "https://t.me/riguva/1542",
      "source": 1054,
      "sourceQuestionId": "q-1054-8-2",
      "publishedAt": "2025-02-25T16:37:54+00:00",
      "answerType": "video",
      "duration": "11:52"
    },
    {
      "id": "q1054-018",
      "category": "characters",
      "title": "Как Элейн сошлась с Президентом и почему так относилась к детям?",
      "question": "Как началась история Элейн с Президентом? Почему такое отношение к детям? Была ли она счастлива, пусть и по-своему? Ее психическое отклонение - это врожденное или приобретенное?",
      "url": "https://t.me/riguva/1542",
      "source": 1054,
      "sourceQuestionId": "q-1054-8-3",
      "publishedAt": "2025-02-25T16:37:54+00:00",
      "answerType": "video",
      "duration": "11:52"
    },
    {
      "id": "q1054-019",
      "category": "characters",
      "title": "Почему Генерал Кронг ненавидел Райана ещё до встречи?",
      "question": "Почему Генерал Кронг так ненавидел Райана еще до встречи с ним? И был готов легко застрелить, когда тот пришел после рехаба?",
      "url": "https://t.me/riguva/1542",
      "source": 1054,
      "sourceQuestionId": "q-1054-8-4",
      "publishedAt": "2025-02-25T16:37:54+00:00",
      "answerType": "video",
      "duration": "11:52"
    },
    {
      "id": "q1054-020",
      "category": "world",
      "title": "Как после апокалипсиса построили стены и приспособились к новой жизни?",
      "question": "Как во время апокалипсиса люди так быстро выстроили стены? Где люди брали материалы? Как люди адаптировались?",
      "url": "https://t.me/riguva/1557",
      "source": 1054,
      "sourceQuestionId": "q-1054-9-1",
      "publishedAt": "2025-02-28T16:11:52+00:00",
      "answerType": "video",
      "duration": "6:14"
    },
    {
      "id": "q1054-021",
      "category": "characters",
      "title": "Как Блэк эмоционально пережил взрыв дома и уцелели ли машины?",
      "question": "Как Блэк пережил взрыв дома в эмоциональном плане? Пережили ли взрыв машины в гараже?",
      "url": "https://t.me/riguva/1557",
      "source": 1054,
      "sourceQuestionId": "q-1054-9-2",
      "publishedAt": "2025-02-28T16:11:52+00:00",
      "answerType": "video",
      "duration": "6:14"
    },
    {
      "id": "q1054-022",
      "category": "characters",
      "title": "Почему Норин так себя вела и ненавидела ли Лексу?",
      "question": "Почему Норин была истеричкой? Она ненавидела Лексу? Или это посттравматический синдром?",
      "url": "https://t.me/riguva/1573",
      "source": 1054,
      "sourceQuestionId": "q-1054-10-1",
      "publishedAt": "2025-03-05T16:15:53+00:00",
      "answerType": "video",
      "duration": "7:04"
    },
    {
      "id": "q1054-023",
      "category": "characters",
      "title": "Что связывало отца Джека и Генерала Кронга?",
      "question": "Как отец Джека был связан с Генералом Кронгом?",
      "url": "https://t.me/riguva/1573",
      "source": 1054,
      "sourceQuestionId": "q-1054-10-2",
      "publishedAt": "2025-03-05T16:15:53+00:00",
      "answerType": "video",
      "duration": "7:04"
    },
    {
      "id": "q1054-024",
      "category": "plot",
      "title": "Почему у Джека именно такой финал?",
      "question": "Почему у Джека был такой финал?",
      "url": "https://t.me/riguva/1573",
      "source": 1054,
      "sourceQuestionId": "q-1054-10-3",
      "publishedAt": "2025-03-05T16:15:53+00:00",
      "answerType": "video",
      "duration": "7:04"
    },
    {
      "id": "q1054-025",
      "category": "writing",
      "title": "Как Ри общается со своими героями?",
      "question": "Как происходит общение с героями? Ты говоришь с ними как с реальными людьми?",
      "url": "https://t.me/riguva/1573",
      "source": 1054,
      "sourceQuestionId": "q-1054-10-4",
      "publishedAt": "2025-03-05T16:15:53+00:00",
      "answerType": "video",
      "duration": "7:04"
    },
    {
      "id": "q1054-026",
      "category": "relationships",
      "title": "Когда Пирс догадался о случившемся с Лексой и с кем поделился?",
      "question": "Когда Пирс догадался о том, что случилось с Лексой, поделился ли он своими догадками с Троем или Райаном? Догадывался ли сам Райан?",
      "url": "https://t.me/riguva/1592",
      "source": 1054,
      "sourceQuestionId": "q-1054-11-1",
      "publishedAt": "2025-03-15T11:35:25+00:00",
      "answerType": "video",
      "duration": "10:04"
    },
    {
      "id": "q1054-027",
      "category": "relationships",
      "title": "Когда Джек понял, что любит Лексу?",
      "question": "Когда Джек понял, что любит Лексу?",
      "url": "https://t.me/riguva/1592",
      "source": 1054,
      "sourceQuestionId": "q-1054-11-2",
      "publishedAt": "2025-03-15T11:35:25+00:00",
      "answerType": "video",
      "duration": "10:04"
    },
    {
      "id": "q1054-028",
      "category": "relationships",
      "title": "О какой «другой причине» спрашивал Райан после истории с Реввера?",
      "question": "Когда Райан узнал, что произошло между Лексой и Реввера, он задал ей вопрос «есть другая причина?» Что он имел в виду? И почему она молчала?",
      "url": "https://t.me/riguva/1592",
      "source": 1054,
      "sourceQuestionId": "q-1054-11-3",
      "publishedAt": "2025-03-15T11:35:25+00:00",
      "answerType": "video",
      "duration": "10:04"
    },
    {
      "id": "q1054-029",
      "category": "world",
      "title": "Почему кровь монстров в ранах не заражает героев?",
      "question": "Почему герои не заражаются вирусом, когда на их раны попадает кровь монстров?",
      "url": "https://t.me/riguva/1592",
      "source": 1054,
      "sourceQuestionId": "q-1054-11-4",
      "publishedAt": "2025-03-15T11:35:25+00:00",
      "answerType": "video",
      "duration": "10:04"
    },
    {
      "id": "q1054-030",
      "category": "world",
      "title": "Почему после Катастрофы человеческая жизнь так мало ценится?",
      "question": "Почему в новом мире после Катастрофы люди так не ценят человеческую жизнь? Например, Джейсу можно убивать всех встречных без разбора?",
      "url": "https://t.me/riguva/1649",
      "source": 1054,
      "sourceQuestionId": "q-1054-12-1",
      "publishedAt": "2025-04-01T12:19:46+00:00",
      "answerType": "video",
      "duration": "17:51"
    },
    {
      "id": "q1054-031",
      "category": "characters",
      "title": "Почему после аварии Блэк больше горевал о машине, чем об охране?",
      "question": "Почему после дтп с мутантами мистер Блэк больше грустил о разбитой тачке, а не о погибшей охране?",
      "url": "https://t.me/riguva/1649",
      "source": 1054,
      "sourceQuestionId": "q-1054-12-2",
      "publishedAt": "2025-04-01T12:19:46+00:00",
      "answerType": "video",
      "duration": "17:51"
    },
    {
      "id": "q1054-032",
      "category": "characters",
      "title": "Какие недостатки Ри дала Лексе и что ей в героине не нравится?",
      "question": "Какие отрицательные черты вы добавили Лексе? И чем лично вам она не нравится как человек?",
      "url": "https://t.me/riguva/1752",
      "source": 1054,
      "sourceQuestionId": "q-1054-13-1",
      "publishedAt": "2025-05-05T16:03:39+00:00",
      "answerType": "video",
      "duration": "5:10"
    }
  ]
};

;
/* author-page-v50.js?v=84 */
/* A separate author document keeps both fictional worlds independent. */
(() => {
 'use strict';
 const tabs=[...document.querySelectorAll('[data-author-chapter]')];
 const panels=[...document.querySelectorAll('[data-author-panel]')];
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let activeChapter=tabs.find(tab=>tab.getAttribute('aria-selected')==='true')?.dataset.authorChapter;
 function turnPage(node,direction=1){
  if(!node||reduced.matches||typeof node.animate!=='function')return;
  node.getAnimations().forEach(animation=>animation.cancel());
  node.animate([
   {opacity:.72,transform:'translateX('+(direction*9)+'px) rotateY('+(direction*-1.2)+'deg)'},
   {opacity:1,transform:'translateX(0) rotateY(0)'}
  ],{duration:300,easing:'cubic-bezier(.2,.65,.3,1)'});
 }
 function selectChapter(id,focus=false,animate=true){
  const chosen=tabs.find(tab=>tab.dataset.authorChapter===id);if(!chosen)return;
  const direction=tabs.indexOf(chosen)>=tabs.findIndex(tab=>tab.dataset.authorChapter===activeChapter)?1:-1;
  const changed=activeChapter!==id;
  tabs.forEach(tab=>{const selected=tab===chosen;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;});
  panels.forEach(panel=>{const selected=panel.dataset.authorPanel===id;panel.hidden=!selected;panel.inert=!selected;panel.setAttribute('aria-hidden',String(!selected));panel.tabIndex=selected?0:-1;});
  const folio=document.getElementById('author-folio-number-v84');
  if(folio)folio.textContent=chosen.dataset.authorFolio;
  if(changed&&animate){turnPage(panels.find(panel=>panel.dataset.authorPanel===id),direction);turnPage(folio,direction);}
  activeChapter=id;
  if(focus)chosen.focus({preventScroll:true});
 }
 if(tabs.length&&panels.length){selectChapter(activeChapter||tabs[0].dataset.authorChapter,false,false);document.body.classList.add('author-tabs-ready-v84');}
 tabs.forEach((tab,index)=>{
  tab.addEventListener('click',()=>selectChapter(tab.dataset.authorChapter));
  tab.addEventListener('keydown',event=>{
   let next=index;
   if(event.key==='ArrowRight')next=(index+1)%tabs.length;
   else if(event.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;
   else if(event.key==='Home')next=0;
   else if(event.key==='End')next=tabs.length-1;
   else return;
   event.preventDefault();selectChapter(tabs[next].dataset.authorChapter,true);
  });
 });
 const data=window.RiQAData,results=document.getElementById('author-question-results'),search=document.getElementById('author-question-search'),stats=document.getElementById('author-question-stats');
 if(!data||!Array.isArray(data.questions)||!Array.isArray(data.categories)||!results||!search||!stats)return;
 const permitted=['writing','books','author'];
 // Character deaths and their discussion remain in the BW archive.
 const plotOnly=new Set(['q201-021','q798-007','q798-017']);
 const questions=data.questions.filter(q=>permitted.includes(q.category)&&!plotOnly.has(q.id));
 const categories=permitted.map(id=>data.categories.find(c=>c.id===id)).filter(Boolean);
 const safe=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const normalize=value=>String(value??'').toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ').trim();
 const plural=n=>{const last=n%10,tens=n%100;return tens>10&&tens<20?'вопросов':last===1?'вопрос':last>=2&&last<=4?'вопроса':'вопросов';};
 function links(q){
  const all=Array.isArray(q.links)&&q.links.length?q.links:[{url:q.url}];
  return all.map((item,index)=>{
   const value=typeof item==='string'?item:item.url||item.href;let url;
   try{url=new URL(value);if(url.protocol!=='https:'||url.hostname!=='t.me')return '';}catch{return '';}
   const label='Видео ответ в ТГ'+(all.length>1?' '+(index+1):'');
   return '<a class="author-video-link" href="'+safe(url.href)+'" target="_blank" rel="noopener noreferrer" aria-label="'+safe(label+': '+q.title)+'">'+safe(label)+' <span aria-hidden="true">↗</span></a>';
  }).join('');
 }
 function render(){
  const query=normalize(search.value),terms=query.split(' ').filter(Boolean);
  const selected=questions.filter(q=>terms.every(term=>normalize(q.title+' '+(q.question||'')).includes(term)));
  stats.textContent=selected.length+' '+plural(selected.length);
  const groups=categories.map(category=>({category,items:selected.filter(q=>q.category===category.id)})).filter(group=>group.items.length);
  results.innerHTML=groups.length?groups.map(({category,items})=>'<details class="author-question-topic"'+(query?' open':'')+'><summary><h3>'+safe(category.label)+'</h3><small>'+items.length+'</small><span class="author-question-symbol" aria-hidden="true">+</span></summary><ol class="author-question-list">'+items.map((q,index)=>'<li class="author-question"><span class="author-question-number" aria-hidden="true">'+String(index+1).padStart(2,'0')+'</span><h4>'+safe(q.title)+'</h4>'+links(q)+'</li>').join('')+'</ol></details>').join(''):'<div class="author-question-empty"><p>Ничего не найдено.</p><button type="button" data-author-reset>Сбросить поиск</button></div>';
 }
 search.addEventListener('input',render);
 results.addEventListener('click',event=>{if(event.target.closest('[data-author-reset]')){search.value='';render();search.focus();}});
 render();
})();

;
/* legal-v18.js?v=82 */
/* Draft document screens. No acceptance, data collection or legal terms are implied. */
(() => {
  'use strict';
  const dialog=document.getElementById('legal-dialog');
  const title=document.getElementById('legal-dialog-title');
  const copy=document.getElementById('legal-document-copy');
  if(!dialog||!title||!copy)return;
  let opener=null;
  const documents={
    offer:{title:'Публичная оферта',text:'Здесь будут условия покупки бумажных книг и мерча: оформление заказа, оплата, доставка и возврат.'},
    privacy:{title:'Политика обработки персональных данных',text:'Здесь будет описано, какие данные нужны для заказов и обращений, как они используются, хранятся и защищаются, а также как связаться с оператором данных.'},
    consent:{title:'Согласие на обработку персональных данных',text:'Здесь появится отдельный текст согласия для будущих форм заказа и обратной связи с указанием оператора, целей и состава обрабатываемых данных.'},
    cookies:{title:'Cookie и локальное хранилище',text:'Здесь будет описано использование cookie и локального хранилища сайта. Сейчас корзина, настройка движения и выбранный мир сохраняются в браузере. Система аналитики не подключена.'},
    delivery:{title:'Доставка и возврат',text:'Здесь будут указаны способы доставки, сроки, стоимость и порядок возврата бумажных книг и мерча.'},
    seller:{title:'Реквизиты продавца',text:'Здесь появятся наименование продавца, ИНН/ОГРН, адрес и контакты для обращений.'}
  };
  document.addEventListener('click',event=>{
    const control=event.target.closest('[data-legal-open]');
    const entry=control&&documents[control.dataset.legalOpen];
    if(!entry)return;
    event.preventDefault();
    dialog.dataset.document=control.dataset.legalOpen;
    title.textContent=entry.title;
    copy.textContent=entry.text;
    opener=control;
    if(typeof window.showDialog==='function')window.showDialog(dialog);
    else dialog.showModal();
  });
  if(document.body.classList.contains('author-document')){
    dialog.addEventListener('click',event=>{
      if(event.target.closest('[data-close]')){dialog.close();return;}
      if(event.target===dialog){
        const rect=dialog.getBoundingClientRect();
        if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();
      }
    });
    dialog.addEventListener('close',()=>opener?.focus({preventScroll:true}));
  }
})();

;
/* typography-wrap-v115.js?v=115 */
/* Russian short-word binding. Keep the author's words and inline markup intact. */
(() => {
  'use strict';
  const forward = new Set(('а в во и к ко о об обо с со у без для до за из изо из-за из-под на над не ни но от ото по под при про или что как ибо чтобы я').split(' '));
  const backward = new Set(['бы', 'б', 'же', 'ж', 'ли', 'ль']);
  const word = /[A-Za-zА-Яа-яЁё0-9]+(?:[-’'][A-Za-zА-Яа-яЁё0-9]+)*/gu;
  const space = /^[\t\n\r \u00a0]+$/u;
  // Opening quotes may sit between a preposition and its noun. Punctuation at
  // the end of a phrase is always a boundary, including the font's inline spans.
  const forwardGap = /^[\t\n\r \u00a0]+[«„“"(]*$/u;
  function gaps(text) {
    const tokens = [...text.matchAll(word)];
    const edits = [];
    for (let i = 0; i < tokens.length - 1; i++) {
      const left = tokens[i], right = tokens[i + 1];
      const start = left.index + left[0].length;
      const gap = text.slice(start, right.index);
      if ((forward.has(left[0].toLowerCase()) && forwardGap.test(gap)) ||
          (backward.has(right[0].toLowerCase()) && space.test(gap))) {
        const whitespace = /^[\t\n\r \u00a0]+/u.exec(gap)[0];
        if (whitespace !== '\u00a0') edits.push({start, end: start + whitespace.length});
      }
    }
    return edits;
  }
  function bindText(text) {
    const edits = gaps(text);
    for (let i = edits.length - 1; i >= 0; i--) {
      const {start, end} = edits[i];
      text = text.slice(0, start) + '\u00a0' + text.slice(end);
    }
    return text;
  }
  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined') module.exports = {bindText};
    return;
  }
  const skip = 'script,style,textarea,input,select,code,pre,svg,canvas,math,[contenteditable]:not([contenteditable="false"]),[data-ri-no-typography]';
  const blocks = new Set('ADDRESS ARTICLE ASIDE BLOCKQUOTE DD DETAILS DIALOG DIV DL DT FIELDSET FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P SECTION TABLE TBODY TD TH THEAD TR UL'.split(' '));
  const prose = 'p,li,dd,dt,figcaption,blockquote';
  function isBoundary(el) {
    return blocks.has(el.tagName) || el.tagName === 'BUTTON' ||
      el.tagName === 'SUMMARY' || (el.tagName === 'A' && !el.closest(prose));
  }
  function repairRun(nodes) {
    if (!nodes.length) return;
    let text = '';
    const offsets = nodes.map(node => {
      const start = text.length;
      text += node.data;
      return {node, start, end: text.length};
    });
    const edits = gaps(text);
    for (let i = edits.length - 1; i >= 0; i--) {
      const edit = edits[i];
      // Edit the existing text nodes. Never flatten links, emphasis or glyph
      // fallback spans, and never rewrite an attribute or a form value.
      for (const item of offsets) {
        if (item.end <= edit.start || item.start >= edit.end) continue;
        const from = Math.max(edit.start, item.start) - item.start;
        const to = Math.min(edit.end, item.end) - item.start;
        const replacement = item.start <= edit.start ? '\u00a0' : '';
        item.node.replaceData(from, to - from, replacement);
      }
    }
  }
  function refresh(root = document.body) {
    if (!root || (root.nodeType === 1 && root.closest(skip))) return;
    let run = [];
    const flush = () => {repairRun(run); run = [];};
    function visit(node) {
      if (node.nodeType === 3) {run.push(node); return;}
      if (node.nodeType !== 1) return;
      if (node.matches(skip) || node.tagName === 'BR' || node.tagName === 'WBR') {flush(); return;}
      const boundary = isBoundary(node);
      if (boundary) flush();
      for (const child of node.childNodes) visit(child);
      if (boundary) flush();
    }
    visit(root); flush();
  }
  const pending = new Set();
  let scheduled = false;
  const observer = new MutationObserver(records => {
    for (const record of records) {
      let el = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (!el || el.closest(skip)) continue;
      while (el.parentElement && !isBoundary(el)) el = el.parentElement;
      pending.add(el);
    }
    if (scheduled || !pending.size) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      const roots = [...pending]; pending.clear();
      for (const root of roots) if (root.isConnected && !roots.some(other => other !== root && other.contains(root))) refresh(root);
    });
  });
  window.RiTypography = Object.freeze({refresh, bindText});
  refresh();
  observer.observe(document.body, {subtree: true, childList: true, characterData: true});
})();
