'use strict';

const PAGE_SIZE = 60;
const LANG_KEY = 'cr7-lang';
const STAGE_IDS = ['sporting', 'manutd1', 'realmadrid', 'juventus', 'manutd2', 'alnassr', 'portugal'];
const TEAM_STAGE = {
  'Sporting CP': 'sporting',
  'Real Madrid': 'realmadrid',
  'Juventus': 'juventus',
  'Al-Nassr': 'alnassr',
  'Portugal': 'portugal'
};
const STAGE_CARDS = [
  { id: 'sporting', en: 'Sporting CP · 2002–2003', img: 'assets/stage-sporting.jpg' },
  { id: 'manutd1', en: 'Manchester United · 2003–2009', img: 'assets/stage-manutd1.jpg' },
  { id: 'realmadrid', en: 'Real Madrid · 2009–2018', img: 'assets/stage-realmadrid.jpg' },
  { id: 'juventus', en: 'Juventus · 2018–2021', img: 'assets/stage-juventus.jpg' },
  { id: 'manutd2', en: 'Manchester United · 2021–2022', img: 'assets/stage-manutd2.jpg' },
  { id: 'alnassr', en: 'Al-Nassr · 2023–', img: 'assets/stage-alnassr.jpg' },
  { id: 'portugal', en: 'Portugal · 2003–', img: 'assets/stage-portugal.jpg' }
];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

let DATA = null;
let filtered = [];
let shown = 0;
let trophyIndex = 0;
let lang = 'zh-Hans';

/* ---------- i18n helpers ---------- */
function langMeta(code) {
  return window.I18N.LANGS.find((l) => l.code === code) || window.I18N.LANGS[0];
}
function pick(table, key) {
  const row = table && table[key];
  if (!row) return null;
  return row[lang] || row['zh-Hans'] || null;
}
function t(key, vars) {
  let s = (window.I18N.UI[lang] && window.I18N.UI[lang][key]) ||
          window.I18N.UI['zh-Hans'][key] || key;
  if (vars) {
    for (const k of Object.keys(vars)) s = s.split('{' + k + '}').join(String(vars[k]));
  }
  return s;
}
function teamName(team) { return pick(window.I18N.TEAMS, team) || team; }
function stageName(id) { return pick(window.I18N.STAGES, id) || id; }
function fmtDate(iso) {
  const d = new Date(iso + 'T12:00:00Z');
  if (isNaN(d)) return iso;
  return new Intl.DateTimeFormat(langMeta(lang).locale,
    { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(d);
}
function scoreText(s) {
  if (!s) return '';
  let out = String(s);
  const terms = window.I18N.SCORE_TERMS;
  for (const zh of Object.keys(terms).sort((a, b) => b.length - a.length)) {
    out = out.split(zh).join(pick(terms, zh) || zh);
  }
  return out.replace(/（/g, ' (').replace(/）/g, ')').replace(/[，、]/g, ', ');
}
function detectLang() {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved && window.I18N.LANGS.some((l) => l.code === saved)) return saved;
  } catch (e) { /* localStorage 不可用时走浏览器语言 */ }
  const nav = (navigator.language || '').toLowerCase();
  if (/^zh-(tw|hk|mo|hant)/.test(nav)) return 'zh-Hant';
  if (nav.startsWith('zh')) return 'zh-Hans';
  for (const code of ['ar', 'es', 'pt', 'it', 'ja', 'en']) {
    if (nav.startsWith(code)) return code;
  }
  return 'zh-Hans';
}

function stageOf(goal) {
  if (goal.team === 'Manchester United') {
    return goal.date < '2009-07-01' ? 'manutd1' : 'manutd2';
  }
  return TEAM_STAGE[goal.team] || goal.team;
}

/* ---------- language application ---------- */
function applyStaticText() {
  document.documentElement.lang = lang;
  document.documentElement.dir = langMeta(lang).dir;
  document.title = t('metaTitle');
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute('content', t('metaDesc'));
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.getAttribute('data-i18n'));
  });
  $('progressBar').setAttribute('aria-label', t('progressLabel'));
  $('slots').setAttribute('aria-label', t('slotsLabel'));
  $('filterSearch').setAttribute('placeholder', t('searchPh'));
  $('modalClose').setAttribute('aria-label', t('close'));
  $('langSelect').setAttribute('aria-label', t('langLabel'));
  const sort = $('filterSort');
  sort.options[0].textContent = t('sortDesc');
  sort.options[1].textContent = t('sortAsc');
}

function setLang(code, save) {
  lang = window.I18N.LANGS.some((l) => l.code === code) ? code : 'zh-Hans';
  if (save) {
    try { localStorage.setItem(LANG_KEY, lang); } catch (e) { /* 忽略 */ }
  }
  $('langSelect').value = lang;
  applyStaticText();
  if (DATA) {
    renderHero();
    renderStats();
    buildFilters(true);
    applyFilters();
    renderFixtures();
    renderTrophies();
    renderUpdatedAt();
    if (!$('trophyModal').hidden) openTrophy(trophyIndex);
  } else {
    $('heroMeta').textContent = t('loading');
  }
}

function buildLangSelect() {
  const sel = $('langSelect');
  sel.innerHTML = window.I18N.LANGS.map((l) =>
    '<option value="' + l.code + '">' + esc(l.name) + '</option>').join('');
  sel.addEventListener('change', () => setLang(sel.value, true));
}

/* ---------- data + rendering ---------- */
async function init() {
  buildLangSelect();
  setLang(detectLang(), false);
  try {
    const res = await fetch('data.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    DATA = await res.json();
  } catch (err) {
    $('heroMeta').textContent = t('loadFail');
    return;
  }
  bindControls();
  setLang(lang, false);
}

function renderUpdatedAt() {
  const d = new Date(DATA.updatedAt);
  const when = isNaN(d) ? DATA.updatedAt
    : new Intl.DateTimeFormat(langMeta(lang).locale, {
        year: 'numeric', month: 'short', day: 'numeric',
        hour: '2-digit', minute: '2-digit', hour12: false,
        timeZone: 'Asia/Kuala_Lumpur'
      }).format(d);
  $('footerUpdated').textContent = t('footerUpdated', { date: when });
}

function renderHero() {
  const total = DATA.goals.length;
  const remaining = Math.max(0, 1000 - total);
  $('heroTotal').textContent = total;
  $('heroSub').innerHTML = remaining === 0
    ? esc(t('heroDone'))
    : t('heroSub', { n: remaining });
  $('progressFill').style.width = Math.min(100, total / 10) + '%';
  $('progressBar').setAttribute('aria-valuenow', total);
  const slots = $('slots');
  slots.innerHTML = '';
  if (remaining === 0) {
    slots.innerHTML = '<span class="slot next" dir="ltr">1000 ✓</span>';
  } else {
    const count = Math.min(remaining, 20);
    for (let i = 1; i <= count; i++) {
      const el = document.createElement('span');
      el.className = 'slot' + (i === 1 ? ' next' : '');
      el.textContent = total + i;
      slots.appendChild(el);
    }
    if (remaining > count) {
      const el = document.createElement('span');
      el.className = 'slot';
      el.textContent = '… 1000';
      slots.appendChild(el);
    }
  }
  const last = DATA.goals[DATA.goals.length - 1];
  if (last) {
    $('heroMeta').textContent = t('latestGoal', {
      no: last.no, date: fmtDate(last.date), team: teamName(last.team),
      opponent: last.opponent, comp: last.competition
    });
  }
}

function renderStats() {
  const counts = {};
  for (const g of DATA.goals) {
    const s = stageOf(g);
    counts[s] = (counts[s] || 0) + 1;
  }
  const max = Math.max(...Object.values(counts), 1);
  $('statsGrid').innerHTML = STAGE_CARDS.filter((c) => counts[c.id]).map((c) =>
    '<div class="stat-card">' +
    '<img class="stat-photo" src="' + c.img + '" alt="' +
      esc(pick(window.I18N.ALTS, c.id) || '') + '" loading="lazy" decoding="async">' +
    '<div class="stat-body"><div class="num">' + counts[c.id] + '</div>' +
    '<div class="team">' + esc(stageName(c.id)) + '</div>' +
    '<div class="team-en" dir="ltr">' + esc(c.en) + '</div>' +
    '<div class="bar"><i style="width:' + Math.round(counts[c.id] / max * 100) + '%"></i></div></div></div>'
  ).join('');
}

function fillSelect(id, options, allLabel) {
  const sel = $(id);
  const prev = sel.value;
  sel.innerHTML = '<option value="">' + esc(allLabel) + '</option>' +
    options.map((o) => '<option value="' + esc(o.value) + '">' + esc(o.label) + '</option>').join('');
  sel.value = prev;
}

function buildFilters(keepValues) {
  fillSelect('filterStage',
    STAGE_IDS.map((id) => ({ value: id, label: stageName(id) })), t('allStages'));
  const comps = [...new Set(DATA.goals.map((g) => g.competition))].sort();
  fillSelect('filterComp',
    comps.map((c) => ({ value: c, label: c })), t('allComps'));
  const years = [...new Set(DATA.goals.map((g) => g.date.slice(0, 4)))].sort().reverse();
  fillSelect('filterYear',
    years.map((y) => ({ value: y, label: y })), t('allYears'));
}

function bindControls() {
  for (const id of ['filterStage', 'filterComp', 'filterYear', 'filterSort']) {
    $(id).addEventListener('change', applyFilters);
  }
  $('filterSearch').addEventListener('input', applyFilters);
  $('moreBtn').addEventListener('click', () => renderGoals(false));
  bindModal();
}

function applyFilters() {
  const stage = $('filterStage').value;
  const comp = $('filterComp').value;
  const year = $('filterYear').value;
  const q = $('filterSearch').value.trim().toLowerCase();
  filtered = DATA.goals.filter((g) => {
    if (stage && stageOf(g) !== stage) return false;
    if (comp && g.competition !== comp) return false;
    if (year && !g.date.startsWith(year)) return false;
    if (q) {
      const hay = (g.opponent + ' ' + g.no + ' ' + g.team + ' ' + g.competition +
        ' ' + teamName(g.team) + ' ' + stageName(stageOf(g))).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  if ($('filterSort').value === 'desc') filtered = filtered.slice().reverse();
  $('resultCount').textContent = t('resultCount', { n: filtered.length });
  shown = 0;
  $('goalList').innerHTML = '';
  renderGoals(true);
}

function renderGoals(reset) {
  const list = $('goalList');
  if (filtered.length === 0) {
    list.innerHTML = '<p class="empty">' + esc(t('noGoals')) + '</p>';
    $('moreBtn').hidden = true;
    return;
  }
  const next = filtered.slice(shown, shown + PAGE_SIZE);
  const html = next.map((g) =>
    '<article class="goal' + (g.isFinal ? ' final' : '') + '">' +
      '<div class="no">' + g.no + '</div>' +
      '<div><div class="main-line">' + esc(teamName(g.team)) + ' ' + esc(t('vs')) +
        ' <bdi>' + esc(g.opponent) + '</bdi>' +
        (g.isFinal ? '<span class="badge">' + esc(t('finalGoal')) + '</span>' : '') + '</div>' +
      '<div class="sub-line">' + esc(fmtDate(g.date)) + ' · <bdi>' + esc(g.competition) +
        '</bdi> · <bdi>' + esc(g.venue) + '</bdi></div></div>' +
      '<div class="score"><div dir="ltr">' + esc(g.score) + '</div>' +
      '<div class="result">' + esc(t('fullTime', { s: '' })).trim() +
        ' <span dir="ltr">' + esc(g.result) + '</span></div></div>' +
    '</article>'
  ).join('');
  if (reset) list.innerHTML = html; else list.insertAdjacentHTML('beforeend', html);
  shown += next.length;
  const btn = $('moreBtn');
  btn.hidden = shown >= filtered.length;
  btn.textContent = t('showMore', { x: shown, y: filtered.length });
}

function renderFixtures() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const upcoming = (DATA.fixtures || []).filter((f) => new Date(f.date + 'T00:00:00') >= today);
  $('fixtureList').innerHTML = upcoming.length
    ? upcoming.map((f) => {
        const opp = pick(window.I18N.FIXTURE_OPPONENTS, f.opponent) || f.opponent;
        const comp = pick(window.I18N.FIXTURE_COMPS, f.competition) || f.competition;
        const venue = f.venue === '主场' ? t('home')
          : f.venue === '客场' ? t('away') : f.venue;
        return '<div class="fixture"><span class="when">' + esc(fmtDate(f.date)) + '</span>' +
          '<span class="what">' + esc(teamName('Al-Nassr')) + ' ' + esc(t('vs')) +
          ' <bdi>' + esc(opp) + '</bdi></span>' +
          '<span class="where">' + esc(comp) + ' · ' + esc(venue) + '</span></div>';
      }).join('')
    : '<p class="empty">' + esc(t('noFixtures')) + '</p>';
}

function trophyCompName(tr) {
  return pick(window.I18N.TROPHY_COMPS, tr.competition) || tr.competitionZh || tr.competition;
}

function renderTrophies() {
  const trophies = DATA.trophies || [];
  $('trophiesTitle').textContent = t('trophiesTitle', { n: trophies.length });
  const groups = [];
  for (const tr of trophies) {
    let g = groups.find((x) => x.team === tr.team);
    if (!g) { g = { team: tr.team, items: [] }; groups.push(g); }
    g.items.push(tr);
  }
  $('trophyGroups').innerHTML = groups.map((g) =>
    '<div class="trophy-group"><h3>' + esc(teamName(g.team)) +
    '<span><bdi dir="ltr">' + esc(g.team) + '</bdi> · ' +
    esc(t('trophyCount', { n: g.items.length })) + '</span></h3>' +
    '<div class="trophy-grid">' + g.items.map((tr) =>
      '<button type="button" class="trophy" data-no="' + tr.no + '">' +
      '<svg class="icon"><use href="#icon-trophy"/></svg>' +
      '<div class="t-name">' + esc(trophyCompName(tr)) + '</div>' +
      '<div class="t-year" dir="ltr">' + esc(tr.season) + '</div>' +
      (tr.injuryAbsence ? '<div class="t-note">' + esc(t('injuryNote')) + '</div>' : '') +
      '</button>'
    ).join('') + '</div></div>'
  ).join('');
  document.querySelectorAll('.trophy').forEach((el) => {
    el.addEventListener('click', () => openTrophy(Number(el.dataset.no) - 1));
  });
}

function openTrophy(index) {
  const trophies = DATA.trophies || [];
  if (!trophies.length) return;
  trophyIndex = (index + trophies.length) % trophies.length;
  const tr = trophies[trophyIndex];
  $('modalKicker').textContent = t('modalKicker', { n: tr.no, team: teamName(tr.team) });
  $('modalTitle').textContent = trophyCompName(tr);
  const rows = [
    [t('mComp'), trophyCompName(tr) + ' (' + tr.competition + ')', false],
    [t('mSeason'), tr.season, true],
    [t('mTeam'), teamName(tr.team) + ' (' + tr.team + ')', false]
  ];
  if (tr.finalOpponent) rows.push([t('mFinalOpponent'), tr.finalOpponent, false]);
  if (tr.finalScore) rows.push([t('mFinalScore'), scoreText(tr.finalScore), false]);
  $('modalDetails').innerHTML = rows.map((r) =>
    '<dt>' + esc(r[0]) + '</dt><dd' + (r[2] ? ' dir="ltr"' : '') + '><bdi>' +
    esc(r[1]) + '</bdi></dd>').join('');
  const noteRow = tr.note ? window.I18N.NOTES[tr.note] : null;
  $('modalNote').textContent = !tr.note ? ''
    : (noteRow && (noteRow[lang] || (lang === 'zh-Hans' ? tr.note : noteRow['zh-Hant']))) || tr.note;
  $('modalPos').textContent = (trophyIndex + 1) + ' / ' + trophies.length;
  $('modalPrevLabel').textContent = t('prev');
  $('modalNextLabel').textContent = t('next');
  $('trophyModal').hidden = false;
}

function bindModal() {
  $('modalClose').addEventListener('click', () => { $('trophyModal').hidden = true; });
  $('trophyModal').addEventListener('click', (e) => {
    if (e.target === $('trophyModal')) $('trophyModal').hidden = true;
  });
  $('modalPrev').addEventListener('click', () => openTrophy(trophyIndex - 1));
  $('modalNext').addEventListener('click', () => openTrophy(trophyIndex + 1));
  document.addEventListener('keydown', (e) => {
    if ($('trophyModal').hidden) return;
    const rtl = langMeta(lang).dir === 'rtl';
    if (e.key === 'Escape') $('trophyModal').hidden = true;
    if (e.key === 'ArrowLeft') openTrophy(trophyIndex + (rtl ? 1 : -1));
    if (e.key === 'ArrowRight') openTrophy(trophyIndex + (rtl ? -1 : 1));
  });
}

document.addEventListener('DOMContentLoaded', init);
