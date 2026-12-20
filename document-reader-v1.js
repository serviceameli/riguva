// Read the current standard Tilda text blocks when a visitor opens the dialog.
// No third-party markup, forms, trackers or scripts are copied into the page.
const pages = {
  offer: ['/offer'], privacy: ['/privacy'], consent: ['/consent'],
  cookies: ['/privacy'], delivery: ['/offer','/return']
};
const labels = {
  '/offer':'Публичная оферта', '/privacy':'Политика обработки данных',
  '/return':'Возврат и обмен', '/consent':'Согласие на обработку данных'
};
const heading = /^(?:\d+\.\s+|Реквизиты продавца|Контактные данные оператора)/i;
const origin = location.hostname === 'serviceameli.github.io' ? 'https://riguva.ru' : location.origin;

function lines(markup,path) {
  const template = document.createElement('template');
  template.innerHTML = markup;
  const values = [];
  const rows = template.content.querySelectorAll('#allrecords .t-rec:not(.t-rec_hidden) :is(.t-text,.t-title,.t-heading,.t-descr)');
  for (const row of rows) {
    if (row.parentElement.closest('.t-text,.t-title,.t-heading,.t-descr')) continue;
    row.querySelectorAll('script,style,iframe,object,noscript,template').forEach(n => n.remove());
    row.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
    row.querySelectorAll('p,div,li,h1,h2,h3,h4,blockquote').forEach(n => {
      n.before('\n'); n.after('\n');
    });
    for (const line of row.textContent.split(/\r?\n/)) {
      // Public seller contacts only. Preserve the customer's delivery fields.
      let text = line.replace(/\s+/g,' ').trim();
      if (/^(?:Тел\.|Телефон)\s*:\s*(?:\+7|8)[\d ()-]{10,20}\.?$/i.test(text)) continue;
      if (/^1\.1\.\s*Продавец\s*:/i.test(text)) {
        text = text.replace(/,\s*тел(?:\.|ефон)\s*:\s*(?:\+7|8)[\d ()-]{10,20}\.?$/i,'.');
      }
      // Keep the refund instructions consistent with the published contact section.
      if (path === '/return' && /^5\.1\.\s+Для оформления возврата/i.test(text)) {
        text = text.replace(/(на email\s+)[\w.+-]+@mail\.ru\b/i,'$1info@riguva.ru');
      }
      if (text) values.push(text);
    }
  }
  if (!values.length) throw new Error('Нет текста документа');
  return values;
}

async function read(path,signal) {
  const response = await fetch(origin + path,{signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
  if (!response.ok || new URL(response.url).pathname.replace(/\/$/,'') !== path) throw new Error('Страница недоступна');
  return lines(await response.text(),path);
}

function section(rows,pattern) {
  const start = rows.findIndex(row => heading.test(row) && pattern.test(row));
  if (start < 0) return null;
  const result = [rows[start]];
  for (const row of rows.slice(start+1)) {
    if (heading.test(row)) break;
    result.push(row);
  }
  return result.length > 1 ? result : null;
}

function link(href,text) {
  const a = document.createElement('a');
  a.href = href; a.textContent = text;
  if (href.startsWith('https:') || href.startsWith('http:')) {
    a.target='_blank'; a.rel='noopener';
  }
  return a;
}

function paragraph(value) {
  const p = document.createElement(heading.test(value) ? 'h3' : 'p');
  const refs = /https:\/\/t\.me\/riguva\?direct\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:https?:\/\/)?riguva\.ru(?:\/(?:privacy|offer|return|consent))?|Политик(?:ой|е) обработки персональных данных|публичной оферт(?:ы|е)|«Возврат»/gi;
  let offset = 0;
  for (const m of value.matchAll(refs)) {
    const text=m[0];
    const direct = text === 'https://t.me/riguva?direct';
    const href=direct ? text : text.includes('@') ? 'mailto:'+text :
      /riguva\.ru/i.test(text) ? 'https://'+text.replace(/^https?:\/\//i,'') :
      origin+(/^политик/i.test(text) ? '/privacy' : /^публичн/i.test(text) ? '/offer' : '/return');
    p.append(value.slice(offset,m.index),link(href,direct ? 'Написать в Telegram' : text)); offset=m.index+text.length;
  }
  p.append(value.slice(offset));
  return p;
}

function documentBody(key,path,rows) {
  const area = document.createElement('section');
  if (rows) {
    let title=rows[0];
    let contents = rows.slice(1);
    const excerpt = key==='cookies' ? section(rows,/cookie|куки/i) :
      key==='delivery' && path==='/offer' ? section(rows,/доставк/i) : null;
    if (excerpt) {
      title=excerpt[0]; contents=excerpt.slice(1);
    } else if (heading.test(title) || title.length>155 || /^\d+[.]\d/.test(title)) {
      title=labels[path]; contents=rows;
    }
    if (key==='delivery' || key==='cookies') {
      const sub = document.createElement('h3');
      sub.textContent=title; area.append(sub);
    } else {
      const head=document.getElementById('legal-dialog-title');
      head.textContent=title===title.toUpperCase() ? title[0]+title.slice(1).toLowerCase() : title;
    }
    for (const line of contents) area.append(paragraph(line));
  } else {
    area.append(paragraph('Не удалось загрузить текст. Откройте документ по ссылке ниже.'));
  }
  const full=link(origin+path,'Открыть на сайте · '+labels[path]);
  full.className='ri-full-document'; area.append(full);
  return area;
}

export async function render(container,key) {
  const modal=container.closest('dialog');
  if (!modal?.open || !pages[key] || !container.isConnected) return;
  const abort=new AbortController();
  const stop=()=>abort.abort();
  modal.addEventListener('close',stop,{once:true});
  const timer=setTimeout(stop,9000);
  try {
    const blocks=await Promise.all(pages[key].map(async path=>{
      try {return await read(path,abort.signal)} catch {return null}
    }));
    if (!modal.open || !container.isConnected || modal.dataset.document!==key) return;
    container.replaceChildren(...blocks.map((rows,index)=>documentBody(key,pages[key][index],rows)));
    modal.scrollTop=0;
  } finally {
    clearTimeout(timer);
    modal.removeEventListener('close',stop);
  }
}
