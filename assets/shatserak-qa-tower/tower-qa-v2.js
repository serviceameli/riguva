(() => {
  'use strict';

  const root = document.querySelector('#questions.tower-qa');
  const section = root?.querySelector('#pouch');
  if (!section || root.dataset.towerQaInitialized) return;

  const shatserakQuestions = [
    {"text": "Почему у первой книги название «Шата», а у второй «Шерка»?", "url": "https://t.me/riguva/4749", "topic": "О книгах"},
    {"text": "Продумала ли Ри все сюжетные линии героев?", "url": "https://t.me/riguva/4775", "topic": "О книгах"},
    {"text": "Кнарки получают души детей Бадзун-Гра или остаются теми же людьми без эмоций?", "url": "https://t.me/riguva/4749", "topic": "Кнарки и магия"},
    {"text": "Почему тени Митры не могли катать кнарков бесконечно, а ведьма читала заклятие на переломы вместо возвращения души?", "url": "https://t.me/riguva/4749", "topic": "Кнарки и магия"},
    {"text": "Создала ли Митра Бадзун-Гра?", "url": "https://t.me/riguva/4750", "topic": "Кнарки и магия"},
    {"text": "Почему драгоценные камни усиливают Бадзун-Гра и как он об этом узнал?", "url": "https://t.me/riguva/4750", "topic": "Кнарки и магия"},
    {"text": "Что будет с Бадзун-Гра, если столкнуть его с драгоценной дороги?", "url": "https://t.me/riguva/4750", "topic": "Кнарки и магия"},
    {"text": "Как долго кнарки могут обходиться без еды, воды и сна?", "url": "https://t.me/riguva/4775", "topic": "Кнарки и магия"},
    {"text": "Есть ли среди кнарков женщины помимо Шаты? Образуют ли кнарки пары и могут ли иметь детей?", "url": "https://t.me/riguva/4775", "topic": "Кнарки и магия"},
    {"text": "Может ли мозг кнарка восстановиться после извлечения? Сказывается ли его повреждение на интеллекте?", "url": "https://t.me/riguva/4775", "topic": "Кнарки и магия"},
    {"text": "Все ли кнарки теряют память при обращении? Почему Митра всё забыла, а другие нет? Откуда Шатронд знал, что был Корилом?", "url": "https://t.me/riguva/4775", "topic": "Кнарки и магия"},
    {"text": "Почему смертные перестали бояться кнарков, хотя в «Шате» при их виде трепетали?", "url": "https://t.me/riguva/4760", "topic": "Кнарки и магия"},
    {"text": "Была ли мать Митры и Алики ведьмой?", "url": "https://t.me/riguva/4749", "topic": "Герои и сюжет"},
    {"text": "Сцена, где Корил прогнал пуму, намекала на то, что он станет кнарком?", "url": "https://t.me/riguva/4750", "topic": "Герои и сюжет"},
    {"text": "Сны Митры были воспоминаниями или ещё повлияют на события?", "url": "https://t.me/riguva/4750", "topic": "Герои и сюжет"},
    {"text": "Почему Митра послушно отвечала Бадзун-Гра в пещере? Она его боялась?", "url": "https://t.me/riguva/4750", "topic": "Герои и сюжет"},
    {"text": "Что Руру хотел рассказать Митре при их второй встрече перед смертью?", "url": "https://t.me/riguva/4750", "topic": "Герои и сюжет"},
    {"text": "Как в финале кнарки отыскали красный замок, скрытый волшебной вуалью?", "url": "https://t.me/riguva/4775", "topic": "Герои и сюжет"},
    {"text": "Был ли кнарком брат хозяина в «Шате»? При его приезде из замка старались всех отослать.", "url": "https://t.me/riguva/4775", "topic": "Герои и сюжет"},
    {"text": "Почему Митра с её слухом не могла подслушать разговор за закрытой дверью?", "url": "https://t.me/riguva/4760", "topic": "Герои и сюжет"},
    {"text": "Есть ли у Карро душа, как у Митры?", "url": "https://t.me/riguva/4760", "topic": "Герои и сюжет"},
    {"text": "Почему Кейра не стала королевой Баата?", "url": "https://t.me/riguva/4760", "topic": "Герои и сюжет"},
  ];

  const stage = section.querySelector('.pouch-stage');
  const plate = section.querySelector('.pouch-plate');
  const roll = section.querySelector('.pouch-roll');
  const question = section.querySelector('#pouch-question');
  const post = section.querySelector('.pouch-post');
  const tap = section.querySelector('.pouch-tap');
  const status = section.querySelector('.pouch-status');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const narrowScreen = matchMedia('(max-width: 780px)');
  if (!stage || !plate || !roll || !question || !post || !tap) return;
  root.dataset.towerQaInitialized = 'true';

  const motionDisabled = () => reducedMotion.matches || document.body.classList.contains('still');

  function markArtReady() {
    root.classList.add('tower-art-ready');
    tap.removeAttribute('aria-disabled');
  }

  if (plate.complete && plate.naturalWidth) {
    markArtReady();
  } else {
    tap.setAttribute('aria-disabled', 'true');
    plate.addEventListener('load', markArtReady, { once: true });
  }

  const questionsInPouch = [];
  let lastQuestion;
  let animationTimer;

  function drawQuestion() {
    if (questionsInPouch.length === 0) {
      questionsInPouch.push(...shatserakQuestions);
      const lastPosition = questionsInPouch.length - 1;
      for (let position = lastPosition; position > 0; position--) {
        const randomPosition = Math.floor(Math.random() * (position + 1));
        [questionsInPouch[position], questionsInPouch[randomPosition]] = [questionsInPouch[randomPosition], questionsInPouch[position]];
      }
      if (lastPosition > 0 && questionsInPouch[lastPosition] === lastQuestion) {
        const swapPosition = Math.floor(Math.random() * lastPosition);
        [questionsInPouch[lastPosition], questionsInPouch[swapPosition]] = [questionsInPouch[swapPosition], questionsInPouch[lastPosition]];
      }
    }
    lastQuestion = questionsInPouch.pop();
    return lastQuestion;
  }

  function keepQuestionInView() {
    if (stage.dataset.phase !== 'open' || document.activeElement !== tap) return;
    const needed = post.getBoundingClientRect().bottom - (window.innerHeight - 12);
    const roomAboveTap = tap.getBoundingClientRect().top - 12;
    const distance = Math.min(needed, roomAboveTap);
    if (distance > 0) window.scrollBy({ top: distance, behavior: motionDisabled() ? 'instant' : 'smooth' });
  }

  function revealNote() {
    if (stage.dataset.phase !== 'drawing') return;
    clearTimeout(animationTimer);
    stage.dataset.phase = 'open';
    question.removeAttribute('aria-hidden');
    post.hidden = false;
    tap.removeAttribute('aria-disabled');
    tap.setAttribute('aria-expanded', 'true');
    if (status) status.textContent = question.textContent;
    if (narrowScreen.matches) requestAnimationFrame(keepQuestionInView);
  }

  function playNote(entry) {
    clearTimeout(animationTimer);
    stage.dataset.phase = 'rest';
    question.setAttribute('aria-hidden', 'true');
    post.hidden = true;
    if (status) status.textContent = '';

    question.textContent = entry.text;
    post.href = entry.url;
    section.toggleAttribute('data-long-question', entry.text.length > 65);

    tap.setAttribute('aria-disabled', 'true');
    tap.setAttribute('aria-expanded', 'false');
    void roll.offsetWidth;
    stage.dataset.phase = 'drawing';
    if (motionDisabled()) revealNote();
    else animationTimer = setTimeout(revealNote, 2200);
  }

  tap.addEventListener('click', () => {
    if (root.hidden || tap.getAttribute('aria-disabled') === 'true') return;
    tap.focus({ preventScroll: true });
    playNote(drawQuestion());
  });
  roll.addEventListener('animationend', event => {
    if (event.target === roll && event.animationName === 'tower-qa-draw-roll') revealNote();
  });
  function finishIfMotionDisabled() {
    if (motionDisabled()) revealNote();
  }
  reducedMotion.addEventListener('change', finishIfMotionDisabled);
  window.addEventListener('ri:effects', finishIfMotionDisabled);

  const archive = root.querySelector('.question-archive');
  if (!archive) return;
  const list = archive.querySelector('.archive-list');
  const query = archive.querySelector('#archive-query');
  const message = archive.querySelector('.archive-message');
  const total = archive.querySelector('.question-count');
  const questionWord = new Intl.PluralRules('ru').select(shatserakQuestions.length);
  const unit = {one:'вопрос', few:'вопроса', many:'вопросов'}[questionWord] || 'вопросов';
  const groups = new Map();
  const accordionName = 'pouch-archive-topics';
  const normalize = value => value.toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/[«»„“”"']/g, '');
  let searching = false;
  let openTopicBeforeSearch = null;

  shatserakQuestions.forEach(entry => {
    let group = groups.get(entry.topic);
    if (!group) {
      const area = document.createElement('details');
      area.className = 'archive-topic';
      area.setAttribute('name', accordionName);
      area.open = groups.size === 0;
      const summary = document.createElement('summary');
      const title = document.createElement('span');
      title.className = 'archive-topic-title';
      title.textContent = entry.topic;
      const count = document.createElement('span');
      count.className = 'archive-topic-count';
      const questions = document.createElement('ul');
      summary.append(title, count);
      area.append(summary, questions);
      list.append(area);
      group = { area, count, questions, rows: [] };
      groups.set(entry.topic, group);
    }
    const row = document.createElement('li');
    const text = document.createElement('p');
    text.className = 'archive-question-text';
    text.textContent = entry.text;
    const answer = document.createElement('a');
    answer.className = 'archive-answer';
    answer.href = entry.url;
    answer.target = '_blank';
    answer.rel = 'noopener noreferrer';
    answer.setAttribute('aria-label', `Ответ в Telegram. ${entry.text}`);
    const arrow = document.createElement('span');
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '↗';
    answer.append('Ответ в Telegram ', arrow);
    row.append(text, answer);
    group.questions.append(row);
    group.rows.push({ row, text: normalize(`${entry.text} ${entry.topic}`) });
  });

  function updateArchive() {
    const terms = normalize(query.value).trim().split(/\s+/).filter(Boolean);
    const hasSearch = terms.length > 0;
    if (hasSearch && !searching) {
      openTopicBeforeSearch = [...groups.values()].find(({ area }) => area.open)?.area ?? null;
      // A search may open multiple topics at once.
      for (const { area } of groups.values()) area.removeAttribute('name');
    }

    let matches = 0;
    for (const { area, count, rows } of groups.values()) {
      let topicMatches = 0;
      for (const { row, text } of rows) {
        row.hidden = !terms.every(term => text.includes(term));
        if (!row.hidden) topicMatches++;
      }
      count.textContent = String(topicMatches);
      area.hidden = topicMatches === 0;
      if (hasSearch) area.open = topicMatches > 0;
      else if (searching) {
        area.open = area === openTopicBeforeSearch;
        area.setAttribute('name', accordionName);
      }
      matches += topicMatches;
    }
    // The Tilda wrapper also sets this count as the input event bubbles.
    if (total) requestAnimationFrame(() => {
      total.textContent = (hasSearch ? matches + ' из ' : '') +
        shatserakQuestions.length + (hasSearch ? '' : ' ' + unit);
    });
    searching = hasSearch;
    message.hidden = matches > 0;
  }

  message.textContent = 'Ничего не найдено.';
  query.addEventListener('input', updateArchive);
  updateArchive();
})();
