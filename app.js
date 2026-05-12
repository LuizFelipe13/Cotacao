/* ==========================================================
   CambioLive — Real-Time Currency Exchange App
========================================================== */

const CURRENCIES = [
  { code: 'USD', name: 'Dólar Americano',  flag: '🇺🇸', symbol: '$',   color: '#4f8ef7' },
  { code: 'BRL', name: 'Real Brasileiro',  flag: '🇧🇷', symbol: 'R$',  color: '#22c55e' },
  { code: 'EUR', name: 'Euro',             flag: '🇪🇺', symbol: '€',   color: '#a855f7' },
  { code: 'CHF', name: 'Franco Suíço',     flag: '🇨🇭', symbol: 'Fr',  color: '#ef4444' },
  { code: 'CLP', name: 'Peso Chileno',     flag: '🇨🇱', symbol: '$',   color: '#f97316' },
  { code: 'ARS', name: 'Peso Argentino',   flag: '🇦🇷', symbol: '$',   color: '#74acdf' },
  { code: 'DOP', name: 'Peso Dominicano',  flag: '🇩🇴', symbol: 'RD$', color: '#22d3ee' },
];

const API_BASE        = 'https://open.er-api.com/v6/latest/';
const REFRESH_SEC     = 60;
const STORAGE_PREV    = 'cambiolive_prev_rates';
const STORAGE_THEME   = 'cambiolive_theme';
const STORAGE_BASE    = 'cambiolive_base';
const STORAGE_FROM    = 'cambiolive_from';
const STORAGE_TO      = 'cambiolive_to';

/* ---------- App State ---------- */
const state = {
  rates:         null,
  baseCurrency:  localStorage.getItem(STORAGE_BASE)  || 'USD',
  prevRates:     JSON.parse(localStorage.getItem(STORAGE_PREV) || 'null'),
  chart:         null,
  chartLogScale: false,
  countdown:     REFRESH_SEC,
  timer:         null,
  loading:       false,
};

/* ---------- DOM Refs ---------- */
const $ = id => document.getElementById(id);

const el = {
  countdown:    $('countdown'),
  themeToggle:  $('themeToggle'),
  baseTabs:     $('baseTabs'),
  ratesGrid:    $('ratesGrid'),
  lastUpdated:  $('lastUpdated'),
  refreshBtn:   $('refreshBtn'),
  amountInput:  $('amountInput'),
  fromCurrency: $('fromCurrency'),
  toCurrency:   $('toCurrency'),
  swapBtn:      $('swapBtn'),
  resultMain:   $('resultMain'),
  resultRate:   $('resultRate'),
  resultInverse:$('resultInverse'),
  chartSubtitle:$('chartSubtitle'),
  scaleLinear:  $('scaleLinear'),
  scaleLog:     $('scaleLog'),
};

/* ==========================================================
   Theme
========================================================== */
function initTheme() {
  const saved = localStorage.getItem(STORAGE_THEME) || 'dark';
  applyTheme(saved);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  el.themeToggle.querySelector('.theme-icon').textContent = theme === 'dark' ? '🌙' : '☀️';
  localStorage.setItem(STORAGE_THEME, theme);
  if (state.chart) updateChartTheme();
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme');
  applyTheme(cur === 'dark' ? 'light' : 'dark');
}

function isDark() {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

/* ==========================================================
   Number Formatting
========================================================== */
function fmtRate(n) {
  if (!isFinite(n) || n === 0) return '0';
  if (n >= 10000) return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 1000)  return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 100)   return n.toFixed(2);
  if (n >= 10)    return n.toFixed(3);
  if (n >= 1)     return n.toFixed(4);
  return n.toFixed(6);
}

function fmtResult(n) {
  if (!isFinite(n) || n === 0) return '0,00';
  const abs = Math.abs(n);
  const opts = abs >= 1000
    ? { minimumFractionDigits: 2, maximumFractionDigits: 2 }
    : abs >= 1
      ? { minimumFractionDigits: 2, maximumFractionDigits: 4 }
      : { minimumFractionDigits: 2, maximumFractionDigits: 6 };
  return n.toLocaleString('pt-BR', opts);
}

/* ==========================================================
   API
========================================================== */
async function fetchRates(base) {
  const res = await fetch(`${API_BASE}${base}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (data.result !== 'success') throw new Error('API error');
  return data;
}

/* ==========================================================
   Base Currency Tabs
========================================================== */
function renderBaseTabs() {
  el.baseTabs.innerHTML = '';
  CURRENCIES.forEach(c => {
    const btn = document.createElement('button');
    btn.className = 'base-tab' + (c.code === state.baseCurrency ? ' active' : '');
    btn.innerHTML = `<span class="tab-flag">${c.flag}</span>${c.code}`;
    btn.addEventListener('click', () => {
      if (c.code === state.baseCurrency) return;
      state.prevRates    = null;
      state.baseCurrency = c.code;
      localStorage.setItem(STORAGE_BASE, c.code);
      renderBaseTabs();
      loadRates();
    });
    el.baseTabs.appendChild(btn);
  });
}

/* ==========================================================
   Rate Cards
========================================================== */
function calcTrend(code, current) {
  if (!state.prevRates || !state.prevRates[code]) return { dir: 'neutral', pct: 0 };
  const prev = state.prevRates[code];
  const pct  = ((current - prev) / prev) * 100;
  if (Math.abs(pct) < 0.001) return { dir: 'neutral', pct: 0 };
  return { dir: pct > 0 ? 'up' : 'down', pct: Math.abs(pct) };
}

function trendHTML(trend) {
  if (trend.dir === 'up')   return `<span class="trend-badge up">▲ ${trend.pct.toFixed(2)}%</span>`;
  if (trend.dir === 'down') return `<span class="trend-badge down">▼ ${trend.pct.toFixed(2)}%</span>`;
  return `<span class="trend-badge neutral">— estável</span>`;
}

function renderRateCards(rates) {
  const others = CURRENCIES.filter(c => c.code !== state.baseCurrency);
  const base   = CURRENCIES.find(c => c.code === state.baseCurrency);
  const values = others.map(c => rates[c.code] || 0);
  const maxVal = Math.max(...values);

  el.ratesGrid.innerHTML = '';

  others.forEach((c, i) => {
    const rate = rates[c.code];
    if (!rate) return;

    const trend    = calcTrend(c.code, rate);
    const barWidth = maxVal > 0 ? Math.min((rate / maxVal) * 100, 100) : 0;

    const card = document.createElement('div');
    card.className = 'rate-card';
    card.style.cssText = `--card-color: ${c.color}; animation-delay: ${i * 0.05}s`;
    card.innerHTML = `
      <div class="rate-card-top-bar"></div>
      <div class="rate-card-header">
        <div class="currency-info">
          <span class="currency-flag">${c.flag}</span>
          <div class="currency-details">
            <span class="currency-code">${c.code}</span>
            <span class="currency-name">${c.name}</span>
          </div>
        </div>
        ${trendHTML(trend)}
      </div>
      <div class="rate-value">
        <div class="rate-number-row">
          <span class="rate-symbol">${c.symbol}</span>
          <span class="rate-number" id="rnum-${c.code}">${fmtRate(rate)}</span>
        </div>
        <div class="rate-label">1 ${base.code} = ${c.symbol} ${fmtRate(rate)}</div>
      </div>
      <div class="rate-bar">
        <div class="rate-bar-fill" style="width:${barWidth}%; background: linear-gradient(90deg, ${c.color}, ${c.color}99)"></div>
      </div>
    `;

    /* click to pre-fill converter */
    card.addEventListener('click', () => {
      el.fromCurrency.value = state.baseCurrency;
      el.toCurrency.value   = c.code;
      updateConverter();
    });
    card.style.cursor = 'pointer';

    el.ratesGrid.appendChild(card);
  });
}

function showLoading() {
  el.ratesGrid.innerHTML = `
    <div class="loading-state">
      <div class="spinner"></div>
      <p>Carregando cotações…</p>
    </div>`;
}

function showError() {
  el.ratesGrid.innerHTML = `
    <div class="error-state">
      <span class="error-icon">⚠️</span>
      <p>Não foi possível carregar as cotações.<br>Verifique sua conexão e tente novamente.</p>
      <button class="retry-btn" onclick="loadRates()">Tentar novamente</button>
    </div>`;
}

/* ==========================================================
   Converter
========================================================== */
function populateSelects() {
  const savedFrom = localStorage.getItem(STORAGE_FROM) || 'USD';
  const savedTo   = localStorage.getItem(STORAGE_TO)   || 'BRL';

  [el.fromCurrency, el.toCurrency].forEach((sel, idx) => {
    sel.innerHTML = '';
    CURRENCIES.forEach(c => {
      const opt = document.createElement('option');
      opt.value       = c.code;
      opt.textContent = `${c.flag}  ${c.code} — ${c.name}`;
      sel.appendChild(opt);
    });
    sel.value = idx === 0 ? savedFrom : savedTo;
  });
}

function updateConverter() {
  if (!state.rates) return;

  const amount = parseFloat(el.amountInput.value) || 0;
  const from   = el.fromCurrency.value;
  const to     = el.toCurrency.value;

  localStorage.setItem(STORAGE_FROM, from);
  localStorage.setItem(STORAGE_TO,   to);

  /* rates[X] = how many X per 1 baseCurrency */
  const fromRate = from === state.baseCurrency ? 1 : (state.rates[from] || 1);
  const toRate   = to   === state.baseCurrency ? 1 : (state.rates[to]   || 1);

  /* amount_from → base → to */
  const converted = amount * (toRate / fromRate);
  const unitRate  = toRate / fromRate;

  const toCurr   = CURRENCIES.find(c => c.code === to);
  const fromCurr = CURRENCIES.find(c => c.code === from);

  el.resultMain.textContent    = `${toCurr?.symbol || ''} ${fmtResult(converted)}`;
  el.resultRate.textContent    = `1 ${from} = ${toCurr?.symbol || ''} ${fmtRate(unitRate)}`;
  el.resultInverse.textContent = `1 ${to} = ${fromCurr?.symbol || ''} ${fmtRate(1 / unitRate)}`;
}

function swapCurrencies() {
  const from = el.fromCurrency.value;
  const to   = el.toCurrency.value;
  el.fromCurrency.value = to;
  el.toCurrency.value   = from;
  updateConverter();
}

/* ==========================================================
   Chart
========================================================== */
function chartColors() {
  return {
    gridColor:   isDark() ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)',
    tickColor:   isDark() ? '#8892a4' : '#64748b',
    tooltipBg:   isDark() ? '#111827' : '#ffffff',
    tooltipText: isDark() ? '#e8edf8' : '#0f172a',
    tooltipSub:  isDark() ? '#8892a4' : '#64748b',
    tooltipBdr:  isDark() ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
  };
}

function buildChartData() {
  const others = CURRENCIES.filter(c => c.code !== state.baseCurrency);
  return {
    labels:  others.map(c => c.code),
    colors:  others.map(c => c.color),
    flags:   others.map(c => c.flag),
    values:  others.map(c => (state.rates ? state.rates[c.code] || 0 : 0)),
    symbols: others.map(c => c.symbol),
  };
}

function initChart() {
  const ctx    = $('ratesChart').getContext('2d');
  const data   = buildChartData();
  const cols   = chartColors();
  const base   = CURRENCIES.find(c => c.code === state.baseCurrency);

  state.chart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: data.labels,
      datasets: [{
        label: `Valor para 1 ${state.baseCurrency}`,
        data: data.values,
        backgroundColor: data.colors.map(c => c + 'aa'),
        borderColor:     data.colors,
        borderWidth: 2,
        borderRadius: 10,
        borderSkipped: false,
        hoverBackgroundColor: data.colors.map(c => c + 'dd'),
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: ctx => `${data.flags[ctx[0].dataIndex]}  ${ctx[0].label}`,
            label: ctx => {
              const sym = data.symbols[ctx.dataIndex];
              return ` ${sym} ${fmtRate(ctx.raw)}  ← 1 ${base?.code}`;
            },
          },
          backgroundColor: cols.tooltipBg,
          titleColor:      cols.tooltipText,
          bodyColor:       cols.tooltipSub,
          borderColor:     cols.tooltipBdr,
          borderWidth: 1,
          padding: 14,
          cornerRadius: 10,
          titleFont: { family: 'Inter', weight: '700', size: 14 },
          bodyFont:  { family: 'Inter', size: 13 },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { color: cols.tickColor, font: { family: 'Inter', weight: '600', size: 12 } },
          border: { display: false },
        },
        y: {
          type: state.chartLogScale ? 'logarithmic' : 'linear',
          grid: { color: cols.gridColor },
          ticks: { color: cols.tickColor, font: { family: 'Inter', size: 11 } },
          border: { display: false },
        },
      },
      animation: { duration: 700, easing: 'easeInOutQuart' },
    },
  });
}

function updateChartData() {
  if (!state.chart) return;
  const data = buildChartData();
  const base = CURRENCIES.find(c => c.code === state.baseCurrency);

  state.chart.data.labels                              = data.labels;
  state.chart.data.datasets[0].data                   = data.values;
  state.chart.data.datasets[0].backgroundColor        = data.colors.map(c => c + 'aa');
  state.chart.data.datasets[0].borderColor             = data.colors;
  state.chart.data.datasets[0].hoverBackgroundColor    = data.colors.map(c => c + 'dd');
  state.chart.data.datasets[0].label                  = `Valor para 1 ${state.baseCurrency}`;

  /* Update tooltip callback so it references fresh data */
  state.chart.options.plugins.tooltip.callbacks.title = ctx => `${data.flags[ctx[0].dataIndex]}  ${ctx[0].label}`;
  state.chart.options.plugins.tooltip.callbacks.label = ctx => {
    const sym = data.symbols[ctx.dataIndex];
    return ` ${sym} ${fmtRate(ctx.raw)}  ← 1 ${base?.code}`;
  };

  state.chart.options.scales.y.type = state.chartLogScale ? 'logarithmic' : 'linear';

  updateChartTheme();
  state.chart.update();
}

function updateChartTheme() {
  if (!state.chart) return;
  const cols = chartColors();
  state.chart.options.plugins.tooltip.backgroundColor = cols.tooltipBg;
  state.chart.options.plugins.tooltip.titleColor      = cols.tooltipText;
  state.chart.options.plugins.tooltip.bodyColor       = cols.tooltipSub;
  state.chart.options.plugins.tooltip.borderColor     = cols.tooltipBdr;
  state.chart.options.scales.x.ticks.color            = cols.tickColor;
  state.chart.options.scales.y.ticks.color            = cols.tickColor;
  state.chart.options.scales.y.grid.color             = cols.gridColor;
  state.chart.update('none');
}

/* ==========================================================
   Countdown & Auto-refresh
========================================================== */
function resetCountdown() {
  if (state.timer) clearInterval(state.timer);
  state.countdown       = REFRESH_SEC;
  el.countdown.textContent = state.countdown;

  state.timer = setInterval(() => {
    state.countdown--;
    el.countdown.textContent = state.countdown;
    if (state.countdown <= 0) loadRates(false);
  }, 1000);
}

/* ==========================================================
   Load Rates (main)
========================================================== */
async function loadRates(showSpinner = true) {
  if (state.loading) return;
  state.loading = true;

  if (showSpinner) showLoading();
  el.refreshBtn.classList.add('spinning');

  try {
    const data = await fetchRates(state.baseCurrency);

    /* Save previous rates for trend arrows */
    if (state.rates) {
      state.prevRates = { ...state.rates };
      localStorage.setItem(STORAGE_PREV, JSON.stringify(state.prevRates));
    }

    state.rates = data.rates;
    state.rates[state.baseCurrency] = 1;   /* base = 1 by definition */

    renderRateCards(state.rates);
    updateConverter();
    updateChartData();

    const now = new Date();
    el.lastUpdated.textContent =
      `Atualizado às ${now.toLocaleTimeString('pt-BR')} de ${now.toLocaleDateString('pt-BR')}`;
    el.chartSubtitle.textContent =
      `Valor de cada moeda em relação a 1 ${state.baseCurrency}`;

    resetCountdown();

  } catch (err) {
    console.error('CambioLive fetch error:', err);
    showError();
  } finally {
    state.loading = false;
    el.refreshBtn.classList.remove('spinning');
  }
}

/* ==========================================================
   Chart Scale Toggle
========================================================== */
function initScaleToggle() {
  el.scaleLinear.addEventListener('click', () => {
    state.chartLogScale = false;
    el.scaleLinear.classList.add('active');
    el.scaleLog.classList.remove('active');
    updateChartData();
  });

  el.scaleLog.addEventListener('click', () => {
    state.chartLogScale = true;
    el.scaleLog.classList.add('active');
    el.scaleLinear.classList.remove('active');
    updateChartData();
  });
}

/* ==========================================================
   Init
========================================================== */
function init() {
  initTheme();
  el.themeToggle.addEventListener('click', toggleTheme);

  renderBaseTabs();
  populateSelects();

  el.amountInput.addEventListener('input',  updateConverter);
  el.fromCurrency.addEventListener('change', updateConverter);
  el.toCurrency.addEventListener('change',   updateConverter);
  el.swapBtn.addEventListener('click',       swapCurrencies);
  el.refreshBtn.addEventListener('click',    () => loadRates(false));

  initChart();
  initScaleToggle();
  loadRates();
}

document.addEventListener('DOMContentLoaded', init);
