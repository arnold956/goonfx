(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const STORE = 'goonfx_independent_demo_v1';
  const START_BALANCE = 10000;
  const PAYOUT = 1.85;
  const markets = {
    'V10': { name: 'Volatility 10 Index', price: 10482.630, volatility: 0.00045 },
    'V25': { name: 'Volatility 25 Index', price: 5821.420, volatility: 0.00072 },
    'V50': { name: 'Volatility 50 Index', price: 2387.910, volatility: 0.0011 },
    'V75': { name: 'Volatility 75 Index', price: 761.350, volatility: 0.00155 },
    'V100': { name: 'Volatility 100 Index', price: 12450.250, volatility: 0.0021 },
    'V10S': { name: 'Volatility 10 (1s) Index', price: 10482.630, volatility: 0.00065 },
    'V25S': { name: 'Volatility 25 (1s) Index', price: 5821.420, volatility: 0.001 },
    'V50S': { name: 'Volatility 50 (1s) Index', price: 2387.910, volatility: 0.0015 },
    'V75S': { name: 'Volatility 75 (1s) Index', price: 761.350, volatility: 0.0021 },
    'V100S': { name: 'Volatility 100 (1s) Index', price: 12450.250, volatility: 0.0028 }
  };
  let data = loadData();
  let currentMarket = 'V10';
  let price = markets[currentMarket].price;
  let previousPrice = price;
  let ticks = [];
  const marketTicks = Object.fromEntries(Object.keys(markets).map(key => [key, []]));
  let pending = [];
  let contract = 'overunder';
  let choice = 'over';
  let barrier = 5;
  let toastTimer;

  function loadData() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (saved && Number.isFinite(saved.balance) && Array.isArray(saved.history)) return saved;
    } catch (_) {}
    return { balance: START_BALANCE, history: [], riskLimit: 1000 };
  }
  function save() {
    localStorage.setItem(STORE, JSON.stringify(data));
    renderAccount();
  }
  function money(n) { return '$' + Number(n || 0).toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2}); }
  function digitOf(value) {
    const decimals = String(value.toFixed(3)).split('.')[1] || '000';
    return Number(decimals.slice(-1));
  }
  function randomMove() {
    Object.keys(markets).forEach(key => {
      const m = markets[key];
      const change = (Math.random() - .5) * m.price * m.volatility;
      m.price = Number(Math.max(m.price * .5, m.price + change).toFixed(3));
      const stream = marketTicks[key];
      stream.push({ price: m.price, digit: digitOf(m.price), time: Date.now() });
      if (stream.length > 120) stream.shift();
    });
    ticks = marketTicks[currentMarket];
    price = markets[currentMarket].price;
    settlePending();
    renderMarket();
  }
  function seedTicks() {
    Object.keys(markets).forEach(key => {
      const m = markets[key];
      const stream = marketTicks[key];
      stream.length = 0;
      for (let i = 0; i < 75; i++) {
        m.price = Number((m.price + (Math.random() - .5) * m.price * m.volatility).toFixed(3));
        stream.push({ price: m.price, digit: digitOf(m.price), time: Date.now() - (75 - i) * 900 });
      }
    });
    ticks = marketTicks[currentMarket];
    price = markets[currentMarket].price;
    previousPrice = ticks[0].price;
    renderMarket();
  }
  function renderMarket() {
    const latest = ticks[ticks.length - 1];
    if (!latest) return;
    $('#livePrice').textContent = price.toLocaleString('en-US', {minimumFractionDigits:3, maximumFractionDigits:3});
    $('#lastDigit').textContent = latest.digit;
    const change = previousPrice ? ((price - previousPrice) / previousPrice) * 100 : 0;
    $('#priceChange').textContent = (change >= 0 ? '+' : '') + change.toFixed(3) + '%';
    $('#priceChange').style.color = change >= 0 ? 'var(--green)' : 'var(--red)';
    $('#marketClock').textContent = new Date().toLocaleTimeString('en-GB');
    renderDigitStrip();
    drawChart();
  }
  function renderDigitStrip() {
    const counts = Array(10).fill(0);
    ticks.slice(-100).forEach(t => counts[t.digit]++);
    const total = Math.max(1, ticks.slice(-100).length);
    $('#digitStrip').innerHTML = counts.map((n, d) =>
      '<div class="digit-cell ' + (ticks[ticks.length - 1]?.digit === d ? 'latest' : '') + '"><strong>' + d + '</strong><span>' + (n / total * 100).toFixed(0) + '%</span></div>'
    ).join('');
  }
  function drawChart() {
    const canvas = $('#priceChart');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = rect.width, h = rect.height;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#1c2a33';
    ctx.lineWidth = 1;
    for (let y = 15; y < h; y += 43) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    const values = ticks.slice(-75).map(t => t.price);
    if (values.length < 2) return;
    const min = Math.min(...values), max = Math.max(...values), range = max - min || 1;
    const points = values.map((v, i) => ({x: 4 + i * (w - 8) / (values.length - 1), y: h - 10 - ((v - min) / range) * (h - 22)}));
    ctx.beginPath();
    points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.strokeStyle = '#1dd99a'; ctx.lineWidth = 2; ctx.stroke();
    const last = points[points.length - 1];
    ctx.beginPath(); ctx.arc(last.x, last.y, 3, 0, Math.PI * 2); ctx.fillStyle = '#1dd99a'; ctx.fill();
  }
  function renderAccount() {
    $('#topBalance').textContent = money(data.balance);
    const settled = data.history.filter(t => t.status !== 'PENDING');
    const pnl = settled.reduce((sum, t) => sum + t.net, 0);
    $('#sessionPnl').textContent = money(pnl);
    $('#sessionPnl').style.color = pnl >= 0 ? 'var(--green)' : 'var(--red)';
    $('#sessionCount').textContent = settled.length + ' settled trades';
  }
  function updateBarrier() {
    $('#barrierValue').textContent = barrier;
    $('#overBarrier').textContent = barrier;
    $('#underBarrier').textContent = barrier;
  }
  function updateQuote() {
    const stake = Math.max(0, Number($('#stakeInput').value) || 0);
    $('#potentialReturn').textContent = money(stake * PAYOUT);
    $('#potentialProfit').textContent = money(stake * (PAYOUT - 1));
  }
  function showToast(message) {
    const el = $('#resultToast');
    el.textContent = message; el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }
  function showNotice(message, error = false) {
    const el = $('#tradeNotice');
    el.textContent = message;
    el.style.color = error ? 'var(--red)' : '#e9b86a';
  }
  function isWinner(trade, digit) {
    if (trade.contract === 'evenodd') return trade.choice === (digit % 2 === 0 ? 'even' : 'odd');
    return trade.choice === 'over' ? digit > trade.barrier : digit < trade.barrier;
  }
  function placeTrade() {
    const stake = Number($('#stakeInput').value);
    const duration = Number($('#durationInput').value);
    const maxStake = Math.min(1000, Number(data.riskLimit) || 1000);
    if (!Number.isFinite(stake) || stake < 1 || stake > 1000) return showNotice('Stake must be between $1 and $1,000.', true);
    if (stake > maxStake) return showNotice('Stake exceeds your current per-trade risk limit of ' + money(maxStake) + '.', true);
    if (stake > data.balance) return showNotice('Insufficient demo balance. Reduce your stake or reset the demo account.', true);
    if (!Number.isInteger(duration) || duration < 1 || duration > 20) return showNotice('Duration must be between 1 and 20 ticks.', true);
    if (contract === 'overunder' && ((choice === 'over' && barrier === 9) || (choice === 'under' && barrier === 0))) return showNotice('That selection has no possible winning digit. Change the barrier.', true);
    const latest = ticks[ticks.length - 1];
    const trade = {
      id: 'GX-' + Date.now().toString(36).toUpperCase() + '-' + Math.floor(Math.random() * 90 + 10),
      contract, choice, barrier, market: currentMarket, stake,
      entryDigit: latest ? latest.digit : digitOf(price),
      entryPrice: price, duration, remaining: duration,
      status: 'PENDING', resultDigit: null, net: -stake,
      createdAt: new Date().toISOString()
    };
    data.balance = Number((data.balance - stake).toFixed(2));
    data.history.unshift(trade);
    pending.push(trade.id);
    save(); renderActivity(); renderHistory(); renderAnalytics();
    showNotice('Trade placed. Waiting for ' + duration + ' simulated tick' + (duration === 1 ? '' : 's') + ' to settle.');
    showToast('Demo trade placed · ' + trade.id);
    $('#placeTrade').disabled = true;
    setTimeout(() => { $('#placeTrade').disabled = false; }, 500);
  }
  function settlePending() {
    const latest = ticks[ticks.length - 1];
    if (!latest) return;
    let changed = false;
    data.history.forEach(trade => {
      if (trade.status !== 'PENDING') return;
      trade.remaining -= 1;
      if (trade.remaining <= 0) {
        const finalTick = marketTicks[trade.market]?.[marketTicks[trade.market].length - 1] || latest;
        trade.resultDigit = finalTick.digit;
        const won = isWinner(trade, latest.digit);
        trade.status = won ? 'WON' : 'LOST';
        trade.net = won ? Number((trade.stake * (PAYOUT - 1)).toFixed(2)) : Number((-trade.stake).toFixed(2));
        if (won) data.balance = Number((data.balance + trade.stake * PAYOUT).toFixed(2));
        trade.settledAt = new Date().toISOString();
        showToast((won ? 'WIN' : 'LOSS') + ' · ' + trade.id + ' · final digit ' + latest.digit);
        changed = true;
      }
    });
    pending = data.history.filter(t => t.status === 'PENDING').map(t => t.id);
    if (changed || data.history.some(t => t.status === 'PENDING')) {
      save(); renderActivity(); renderHistory(); renderAnalytics();
    }
  }
  function renderActivity() {
    const host = $('#activeTrades');
    const items = data.history.slice(0, 5);
    if (!items.length) {
      host.innerHTML = '<div class="empty-state"><span>◷</span><b>No trades yet</b><p>Place a demo trade to see it here.</p></div>';
      return;
    }
    host.innerHTML = items.map(t => {
      const label = t.contract === 'evenodd' ? t.choice.toUpperCase() : t.choice.toUpperCase() + ' ' + t.barrier;
      const status = t.status === 'PENDING' ? 'PENDING' : t.status;
      const result = t.status === 'PENDING' ? '−' + t.remaining + ' ticks' : (t.net > 0 ? '+' : '') + money(t.net);
      return '<div class="activity-item"><div><b>' + label + ' · ' + t.market + '</b><small>' + new Date(t.createdAt).toLocaleTimeString() + ' · ' + money(t.stake) + ' stake</small></div><div style="text-align:right"><strong class="' + (t.status === 'WON' ? 'green-text' : t.status === 'LOST' ? 'red-text' : '') + '">' + result + '</strong><small>' + status + '</small></div></div>';
    }).join('');
  }
  function renderHistory() {
    const all = data.history;
    const settled = all.filter(t => t.status !== 'PENDING');
    const wins = settled.filter(t => t.status === 'WON').length;
    const losses = settled.filter(t => t.status === 'LOST').length;
    const net = settled.reduce((s, t) => s + t.net, 0);
    $('#historyTotal').textContent = all.length;
    $('#historyWins').textContent = wins;
    $('#historyLosses').textContent = losses;
    $('#historyNet').textContent = money(net);
    $('#historyNet').style.color = net >= 0 ? 'var(--green)' : 'var(--red)';
    const rows = $('#historyRows');
    if (!all.length) { rows.innerHTML = '<tr><td colspan="8" class="table-empty">No trades have been placed yet.</td></tr>'; return; }
    rows.innerHTML = all.map(t => '<tr><td>' + t.id + '</td><td>' + (t.contract === 'evenodd' ? 'Even / Odd' : 'Over / Under') + ' · ' + t.choice.toUpperCase() + (t.contract === 'overunder' ? ' ' + t.barrier : '') + '</td><td>' + t.market + '</td><td>' + money(t.stake) + '</td><td>' + t.entryDigit + '</td><td>' + (t.resultDigit == null ? '—' : t.resultDigit) + '</td><td><span class="outcome ' + (t.status === 'WON' ? 'win' : t.status === 'LOST' ? 'loss' : 'pending') + '">' + t.status + '</span></td><td class="' + (t.net > 0 ? 'green-text' : t.net < 0 ? 'red-text' : '') + '">' + (t.net > 0 ? '+' : '') + money(t.net) + '</td></tr>').join('');
  }
  function renderAnalytics() {
    const settled = data.history.filter(t => t.status !== 'PENDING');
    const wins = settled.filter(t => t.status === 'WON');
    const net = settled.reduce((s, t) => s + t.net, 0);
    const avg = data.history.length ? data.history.reduce((s, t) => s + t.stake, 0) / data.history.length : 0;
    let streak = 0, best = 0;
    [...settled].reverse().forEach(t => { if (t.status === 'WON') { streak++; best = Math.max(best, streak); } else streak = 0; });
    $('#winRate').textContent = settled.length ? (wins.length / settled.length * 100).toFixed(1) + '%' : '0%';
    $('#analyticsPnl').textContent = money(net);
    $('#analyticsPnl').style.color = net >= 0 ? 'var(--green)' : 'var(--red)';
    $('#averageStake').textContent = money(avg);
    $('#bestStreak').textContent = best;
    const counts = Array(10).fill(0);
    ticks.slice(-100).forEach(t => counts[t.digit]++);
    const max = Math.max(1, ...counts);
    $('#digitStats').innerHTML = counts.map((n, d) => '<div class="digit-stat"><b>' + d + '</b><span><i style="width:' + (n / max * 100) + '%"></i></span><small>' + n + '</small></div>').join('');
    const overUnder = settled.filter(t => t.contract === 'overunder').length;
    const evenOdd = settled.filter(t => t.contract === 'evenodd').length;
    const winsOU = settled.filter(t => t.contract === 'overunder' && t.status === 'WON').length;
    const winsEO = settled.filter(t => t.contract === 'evenodd' && t.status === 'WON').length;
    $('#contractStats').innerHTML = '<div class="contract-stat"><span>Over / Under</span><strong>' + overUnder + ' trades · ' + winsOU + ' wins</strong></div><div class="contract-stat"><span>Even / Odd</span><strong>' + evenOdd + ' trades · ' + winsEO + ' wins</strong></div><div class="contract-stat"><span>Pending</span><strong>' + data.history.filter(t => t.status === 'PENDING').length + '</strong></div>';
  }
  function setContract(next) {
    contract = next;
    document.querySelectorAll('.contract-tab').forEach(b => b.classList.toggle('active', b.dataset.contract === contract));
    $('#overUnderControls').classList.toggle('hidden', contract !== 'overunder');
    $('#evenOddControls').classList.toggle('hidden', contract !== 'evenodd');
    choice = contract === 'overunder' ? 'over' : 'even';
    document.querySelectorAll('.choice-button').forEach(b => b.classList.toggle('selected', b.dataset.choice === choice));
  }
  function selectChoice(next) {
    choice = next;
    document.querySelectorAll('.choice-button').forEach(b => b.classList.toggle('selected', b.dataset.choice === choice));
  }
  function exportCSV() {
    const header = ['Trade ID','Contract','Choice','Market','Stake','Entry digit','Result digit','Status','Net P/L','Created'];
    const lines = data.history.map(t => [t.id,t.contract === 'evenodd' ? 'Even/Odd' : 'Over/Under',t.choice,t.market,t.stake,t.entryDigit,t.resultDigit ?? '',t.status,t.net,t.createdAt]);
    const csv = [header, ...lines].map(row => row.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
    const blob = new Blob([csv], {type:'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'goonfx-demo-history.csv'; a.click();
    URL.revokeObjectURL(url);
  }
  function resetDemo() {
    if (!confirm('Reset your demo account to $10,000 and clear all trade history?')) return;
    data = {balance:START_BALANCE,history:[],riskLimit:1000};
    save(); renderActivity(); renderHistory(); renderAnalytics();
    showToast('Demo account reset.');
  }
  function navigate(view) {
    document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === view + 'View'));
    if (view === 'analytics') renderAnalytics();
    if (view === 'history') renderHistory();
  }
  function bindEvents() {
    document.querySelectorAll('.nav-item').forEach(b => b.addEventListener('click', () => navigate(b.dataset.view)));
    document.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => navigate(b.dataset.goto)));
    document.querySelectorAll('.contract-tab').forEach(b => b.addEventListener('click', () => setContract(b.dataset.contract)));
    document.querySelectorAll('.choice-button').forEach(b => b.addEventListener('click', () => selectChoice(b.dataset.choice)));
    $('#barrierDown').addEventListener('click', () => { barrier = Math.max(0, barrier - 1); updateBarrier(); });
    $('#barrierUp').addEventListener('click', () => { barrier = Math.min(9, barrier + 1); updateBarrier(); });
    $('#stakeInput').addEventListener('input', updateQuote);
    $('#placeTrade').addEventListener('click', placeTrade);
    $('#marketSelect').addEventListener('change', e => {
      currentMarket = e.target.value; price = markets[currentMarket].price; previousPrice = price;
      seedTicks(); renderMarket();
    });
    $('#exportHistory').addEventListener('click', exportCSV);
    $('#resetDemo').addEventListener('click', resetDemo);
    window.addEventListener('resize', drawChart);
  }
  function init() {
    bindEvents();
    seedTicks();
    updateBarrier();
    updateQuote();
    renderAccount();
    renderActivity();
    renderHistory();
    renderAnalytics();
    setInterval(randomMove, 900);
    setInterval(() => { $('#marketClock').textContent = new Date().toLocaleTimeString('en-GB'); }, 1000);
  }
  init();
})();