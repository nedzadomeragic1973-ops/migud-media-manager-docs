/* Local search, responsive navigation and current chapter for the static guide. */
(function () {
  'use strict';

  const header = document.querySelector('.site-header');
  const navigation = document.getElementById('toc');
  const toggle = document.querySelector('.nav-toggle');
  const toc = document.querySelector('.toc');
  const links = Array.from(toc.querySelectorAll('a[href^="#"]'));
  const chapters = links.map(link => ({
    link,
    section: document.getElementById(link.hash.slice(1))
  })).filter(item => item.section);
  const desktop = window.matchMedia('(min-width: 1024px)');
  const searchForm = document.querySelector('.doc-search');
  const searchInput = document.getElementById('doc-search');
  const searchResults = document.getElementById('search-results');
  const searchStatus = document.getElementById('search-status');
  const searchAnnouncement = document.getElementById('search-announcement');
  const resultList = document.querySelector('.search-results__list');

  function setOpen(open, returnFocus = false) {
    navigation.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (!open && returnFocus) {
      toggle.focus();
    }
  }

  header.classList.add('is-enhanced');
  toggle.hidden = false;
  searchForm.hidden = false;
  toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
  desktop.addEventListener('change', () => setOpen(false));

  function focusDestination(target) {
    const heading = target.matches('section') ? target.querySelector('h2') : target;
    if (heading) {
      if (!heading.hasAttribute('tabindex')) {
        heading.setAttribute('tabindex', '-1');
      }
      heading.focus({preventScroll: true});
    }
  }

  navigation.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (!link || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
      return;
    }
    const target = document.getElementById(link.hash.slice(1));
    if (!target) {
      return;
    }
    if (!desktop.matches) {
      setOpen(false);
    }
    window.requestAnimationFrame(() => {
      focusDestination(target);
      target.scrollIntoView({block: 'start'});
      updateCurrentChapter();
    });
  });

  header.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !desktop.matches && toggle.getAttribute('aria-expanded') === 'true') {
      event.preventDefault();
      setOpen(false, true);
    }
  });

  let scrollPending = false;
  function updateCurrentChapter() {
    scrollPending = false;
    const offset = desktop.matches ? 60 : header.getBoundingClientRect().height + 40;
    let current = chapters[0];
    for (const chapter of chapters) {
      if (chapter.section.getBoundingClientRect().top > offset) {
        break;
      }
      current = chapter;
    }
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
      current = chapters[chapters.length - 1];
    }
    for (const chapter of chapters) {
      if (chapter === current) {
        chapter.link.setAttribute('aria-current', 'location');
      } else {
        chapter.link.removeAttribute('aria-current');
      }
    }
  }

  function queueChapterUpdate() {
    if (!scrollPending) {
      scrollPending = true;
      window.requestAnimationFrame(updateCurrentChapter);
    }
  }
  window.addEventListener('scroll', queueChapterUpdate, {passive: true});
  window.addEventListener('resize', queueChapterUpdate);
  window.addEventListener('hashchange', queueChapterUpdate);
  window.addEventListener('load', queueChapterUpdate);
  updateCurrentChapter();

  function normalize(value) {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function plainText(node) {
    if (node.matches('figure')) {
      return (node.querySelector('figcaption') || node).textContent.trim();
    }
    return (node.innerText || node.textContent).replace(/\s+/g, ' ').trim();
  }

  // One index entry per chapter and for each of its subsections. No stored search data or requests.
  const index = chapters.map(({section}) => {
    const chapterTitle = section.querySelector('h2').textContent.trim();
    let part = {id: section.id, title: chapterTitle, paragraphs: []};
    const parts = [part];
    for (const child of section.children) {
      if (child.matches('h2')) {
        continue;
      }
      if (child.matches('h3[id]')) {
        part = {id: child.id, title: child.textContent.trim(), paragraphs: []};
        parts.push(part);
      } else {
        part.paragraphs.push(plainText(child));
      }
    }
    for (const entry of parts) {
      entry.heading = normalize(entry.title);
      entry.body = normalize(entry.paragraphs.join(' '));
    }
    return {id: section.id, title: chapterTitle, heading: normalize(chapterTitle), parts,
      body: parts.map(entry => entry.heading + ' ' + entry.body).join(' ')};
  });

  function matchScore(heading, body, terms) {
    if (!terms.every(term => heading.includes(term) || body.includes(term))) {
      return -1;
    }
    return terms.reduce((score, term) => score + (heading.includes(term) ? 5 : 1), 0);
  }

  function excerpt(paragraphs, terms) {
    const paragraph = paragraphs.find(text => terms.some(term => normalize(text).includes(term))) || paragraphs[0] || '';
    const normalized = normalize(paragraph);
    const first = Math.min(...terms.map(term => normalized.indexOf(term)).filter(position => position >= 0));
    let start = 0;
    if (Number.isFinite(first) && first > 75) {
      const boundary = paragraph.lastIndexOf(' ', first - 40);
      start = boundary > 0 ? boundary + 1 : first - 40;
    }
    const text = paragraph.slice(start, start + 140);
    const end = start + text.length < paragraph.length ? text.lastIndexOf(' ') : -1;
    return (start ? '…' : '') + (end > 70 ? text.slice(0, end) + '…' : text + (start + text.length < paragraph.length ? '…' : ''));
  }

  function renderSearch() {
    const query = normalize(searchInput.value);
    const terms = query ? query.split(' ').filter(Boolean) : [];
    resultList.replaceChildren();
    searchResults.hidden = terms.length === 0;
    toc.hidden = terms.length !== 0;
    if (!terms.length) {
      searchStatus.textContent = '';
      searchAnnouncement.textContent = '';
      return;
    }

    const matches = [];
    for (const chapter of index) {
      const chapterScore = matchScore(chapter.heading, chapter.body, terms);
      if (chapterScore < 0) {
        continue;
      }
      let best = chapter.parts[0];
      let bestScore = -1;
      for (const part of chapter.parts) {
        const score = matchScore(part.heading, part.body, terms);
        if (score > bestScore) {
          best = part;
          bestScore = score;
        }
      }
      matches.push({chapter, part: best, score: Math.max(chapterScore, bestScore)});
    }
    matches.sort((a, b) => b.score - a.score);
    searchStatus.textContent = matches.length === 1 ? '1 matching chapter' : matches.length ? `${matches.length} matching chapters` : 'No matches. Try another search term.';
    searchAnnouncement.textContent = searchStatus.textContent;
    for (const {chapter, part} of matches) {
      const item = document.createElement('li');
      const link = document.createElement('a');
      const title = document.createElement('span');
      link.href = '#' + part.id;
      title.className = 'search-results__title';
      title.textContent = part.title;
      link.append(title);
      if (part.id !== chapter.id) {
        const parent = document.createElement('span');
        parent.className = 'search-results__chapter';
        parent.textContent = chapter.title;
        link.append(parent);
      }
      const summary = document.createElement('span');
      summary.className = 'search-results__excerpt';
      summary.textContent = excerpt(part.paragraphs, terms);
      if (summary.textContent) {
        link.append(summary);
      }
      item.append(link);
      resultList.append(item);
    }
  }

  searchInput.addEventListener('input', renderSearch);
  searchInput.addEventListener('search', renderSearch);
  searchInput.addEventListener('keydown', event => {
    if (event.key === 'Escape' && searchInput.value) {
      event.preventDefault();
      event.stopPropagation();
      searchInput.value = '';
      renderSearch();
    }
    if (event.key === 'ArrowDown' && resultList.firstElementChild) {
      event.preventDefault();
      resultList.querySelector('a').focus();
    }
  });
  searchForm.addEventListener('submit', event => {
    event.preventDefault();
    const first = resultList.querySelector('a');
    if (first) {
      first.click();
    }
  });
})();
