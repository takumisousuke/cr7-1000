'use strict';

const TEAM_ZH = {
  'Sporting CP': '葡萄牙体育',
  'Manchester United': '曼联',
  'Real Madrid': '皇家马德里',
  'Juventus': '尤文图斯',
  'Al-Nassr': '利雅得胜利',
  'Portugal': '葡萄牙'
};
const PAGE_SIZE = 60;

function stageOf(goal) {
  if (goal.team === 'Manchester United') {
    return goal.date < '2009-07-01' ? '曼联一期' : '曼联二期';
  }
  return TEAM_ZH[goal.team] || goal.team;
}
const STAGES = ['葡萄牙体育', '曼联一期', '皇家马德里', '尤文图斯', '曼联二期', '利雅得胜利', '葡萄牙'];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

let DATA = null;
let filtered = [];
let shown = 0;
let trophyIndex = 0;

async function init() {
  try {
    const res = await fetch('data.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    DATA = await res.json();
  } catch (err) {
    $('heroMeta').textContent = '数据加载失败，请刷新重试。';
    return;
  }
  renderHero();
  renderStats();
  buildFilters();
  applyFilters();
  renderFixtures();
  renderTrophies();
  bindModal();
  const d = new Date(DATA.updatedAt);
  $('updatedAt').textContent = isNaN(d) ? DATA.updatedAt
    : d.toLocaleString('zh-CN', { timeZone: 'Asia/Kuala_Lumpur', hour12: false }) + '（吉隆坡时间）';
}

function renderHero() {
  const total = DATA.goals.length;
  const remaining = Math.max(0, 1000 - total);
  $('heroTotal').textContent = total;
  $('heroRemaining').textContent = remaining;
  $('progressFill').style.width = Math.min(100, total / 10) + '%';
  $('progressBar').setAttribute('aria-valuenow', total);
  const slots = $('slots');
  slots.innerHTML = '';
  if (remaining === 0) {
    slots.innerHTML = '<span class="slot next">1000 · 已达成</span>';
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
    $('heroMeta').textContent =
      '最新一球：第 ' + last.no + ' 球 · ' + last.date + ' · ' +
      (TEAM_ZH[last.team] || last.team) + ' 对 ' + last.opponent + '（' + last.competition + '）';
  }
}

const STAGE_CARDS = [
  { stage: '葡萄牙体育', en: 'Sporting CP · 2002–2003', img: 'assets/stage-sporting.jpg', alt: '葡萄牙体育博物馆展出的 C 罗 28 号球衣' },
  { stage: '曼联一期', en: 'Manchester United · 2003–2009', img: 'assets/stage-manutd1.jpg', alt: 'C 罗曼联一期比赛照片' },
  { stage: '皇家马德里', en: 'Real Madrid · 2009–2018', img: 'assets/stage-realmadrid.jpg', alt: 'C 罗皇家马德里时期照片' },
  { stage: '尤文图斯', en: 'Juventus · 2018–2021', img: 'assets/stage-juventus.jpg', alt: 'C 罗尤文图斯时期照片' },
  { stage: '曼联二期', en: 'Manchester United · 2021–2022', img: 'assets/stage-manutd2.jpg', alt: 'C 罗回归曼联后比赛照片' },
  { stage: '利雅得胜利', en: 'Al-Nassr · 2023–', img: 'assets/stage-alnassr.jpg', alt: 'C 罗利雅得胜利比赛照片' },
  { stage: '葡萄牙', en: 'Portugal · 2003–', img: 'assets/stage-portugal.jpg', alt: 'C 罗葡萄牙国家队照片（2016 欧洲杯）' }
];

function renderStats() {
  const counts = {};
  for (const g of DATA.goals) {
    const s = stageOf(g);
    counts[s] = (counts[s] || 0) + 1;
  }
  const max = Math.max(...Object.values(counts), 1);
  $('statsGrid').innerHTML = STAGE_CARDS.filter((c) => counts[c.stage]).map((c) =>
    '<div class="stat-card">' +
    '<img class="stat-photo" src="' + c.img + '" alt="' + esc(c.alt) + '" loading="lazy" decoding="async">' +
    '<div class="stat-body"><div class="num">' + counts[c.stage] + '</div>' +
    '<div class="team">' + esc(c.stage) + '</div>' +
    '<div class="team-en">' + esc(c.en) + '</div>' +
    '<div class="bar"><i style="width:' + Math.round(counts[c.stage] / max * 100) + '%"></i></div></div></div>'
  ).join('');
}

function fillSelect(id, values, allLabel) {
  const sel = $(id);
  sel.innerHTML = '<option value="">' + esc(allLabel) + '</option>' +
    values.map((v) => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join('');
}

function buildFilters() {
  fillSelect('filterStage', STAGES, '全部阶段');
  const comps = [...new Set(DATA.goals.map((g) => g.competition))].sort();
  fillSelect('filterComp', comps, '全部赛事');
  const years = [...new Set(DATA.goals.map((g) => g.date.slice(0, 4)))].sort().reverse();
  fillSelect('filterYear', years, '全部年份');
  for (const id of ['filterStage', 'filterComp', 'filterYear', 'filterSort']) {
    $(id).addEventListener('change', applyFilters);
  }
  $('filterSearch').addEventListener('input', applyFilters);
  $('moreBtn').addEventListener('click', () => renderGoals(false));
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
      const hay = (g.opponent + ' ' + g.no + ' ' + g.team + ' ' + g.competition).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  if ($('filterSort').value === 'desc') filtered = filtered.slice().reverse();
  $('resultCount').textContent = '共 ' + filtered.length + ' 球';
  shown = 0;
  $('goalList').innerHTML = '';
  renderGoals(true);
}

function renderGoals(reset) {
  const list = $('goalList');
  if (filtered.length === 0) {
    list.innerHTML = '<p class="empty">没有符合条件的进球。</p>';
    $('moreBtn').hidden = true;
    return;
  }
  const next = filtered.slice(shown, shown + PAGE_SIZE);
  const html = next.map((g) =>
    '<article class="goal' + (g.isFinal ? ' final' : '') + '">' +
      '<div class="no">' + g.no + '</div>' +
      '<div><div class="main-line">' + esc(TEAM_ZH[g.team] || g.team) + ' 对 ' + esc(g.opponent) +
        (g.isFinal ? '<span class="badge">决赛进球</span>' : '') + '</div>' +
      '<div class="sub-line">' + esc(g.date) + ' · ' + esc(g.competition) + ' · ' + esc(g.venue) + '</div></div>' +
      '<div class="score"><div>' + esc(g.score) + '</div>' +
      '<div class="result">全场 ' + esc(g.result) + '</div></div>' +
    '</article>'
  ).join('');
  if (reset) list.innerHTML = html; else list.insertAdjacentHTML('beforeend', html);
  shown += next.length;
  const btn = $('moreBtn');
  btn.hidden = shown >= filtered.length;
  btn.textContent = '显示更多（已显示 ' + shown + ' / ' + filtered.length + '）';
}

function renderFixtures() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const upcoming = (DATA.fixtures || []).filter((f) => new Date(f.date + 'T00:00:00') >= today);
  $('fixtureList').innerHTML = upcoming.length
    ? upcoming.map((f) =>
        '<div class="fixture"><span class="when">' + esc(f.date) + '</span>' +
        '<span class="what">利雅得胜利 对 ' + esc(f.opponent) + '</span>' +
        '<span class="where">' + esc(f.competition) + ' · ' + esc(f.venue) + '</span></div>'
      ).join('')
    : '<p class="empty">暂无已公布的接下来的比赛，数据更新后会自动出现。</p>';
}

function renderTrophies() {
  const trophies = DATA.trophies || [];
  $('trophyTotal').textContent = trophies.length;
  const groups = [];
  for (const t of trophies) {
    let g = groups.find((x) => x.team === t.team);
    if (!g) { g = { team: t.team, teamZh: t.teamZh, items: [] }; groups.push(g); }
    g.items.push(t);
  }
  $('trophyGroups').innerHTML = groups.map((g) =>
    '<div class="trophy-group"><h3>' + esc(g.teamZh) +
    '<span>' + esc(g.team) + ' · ' + g.items.length + ' 座</span></h3>' +
    '<div class="trophy-grid">' + g.items.map((t) =>
      '<button type="button" class="trophy" data-no="' + t.no + '">' +
      '<svg class="icon"><use href="#icon-trophy"/></svg>' +
      '<div class="t-name">' + esc(t.competitionZh) + '</div>' +
      '<div class="t-year">' + esc(t.season) + '</div>' +
      (t.injuryAbsence ? '<div class="t-note">因伤未出场 · 媒体口径</div>' : '') +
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
  const t = trophies[trophyIndex];
  $('modalKicker').textContent = '第 ' + t.no + ' 座 · ' + t.teamZh;
  $('modalTitle').textContent = t.competitionZh;
  const rows = [
    ['赛事', t.competition],
    ['赛季', t.season],
    ['球队', t.teamZh + '（' + t.team + '）']
  ];
  if (t.finalOpponent) rows.push(['决赛对手', t.finalOpponent]);
  if (t.finalScore) rows.push(['决赛比分', t.finalScore]);
  $('modalDetails').innerHTML = rows.map((r) =>
    '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>').join('');
  $('modalNote').textContent = t.note || '';
  $('modalPos').textContent = (trophyIndex + 1) + ' / ' + trophies.length;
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
    if (e.key === 'Escape') $('trophyModal').hidden = true;
    if (e.key === 'ArrowLeft') openTrophy(trophyIndex - 1);
    if (e.key === 'ArrowRight') openTrophy(trophyIndex + 1);
  });
}

document.addEventListener('DOMContentLoaded', init);
