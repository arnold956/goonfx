(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);

  const DERIV_API = '/api';
  let derivConfig = null;
  let derivAccount = null;
  let derivAccounts = [];
  let derivMarkets = [];
  const marketSymbols = {};
  let selectedDerivSymbol = '';

  function authMessage(message, error = false) {
    const el = $('#authMessage');
    if (!el) return;
    el.textContent = message;
    el.style.color = error ? 'var(--red)' : 'var(--green)';
  }
  function showAuth() {
    $('#authOverlay').classList.remove('hidden');
    $('#authOverlay').setAttribute('aria-hidden','false');
    authMessage(derivAccount ? 'Your Deriv account is connected.' : 'Continue to Deriv to sign in securely.');
  }
  function hideAuth() {
    $('#authOverlay').classList.add('hidden');
    $('#authOverlay').setAttribute('aria-hidden','true');
  }
  async function api(path, options = {}) {
    const response = await fetch(DERIV_API + path, {
      ...options, credentials: 'same-origin',
      headers: { 'Content-Type':'application/json', ...(options.headers || {}) }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Deriv service request failed.');
    return result;
  }
  function base64url(bytes) {
    let binary = '';
    bytes.forEach(b => binary += String.fromCharCode(b));
    return btoa(binary).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
  }
  async function startDerivOAuth() {
    try {
      if (!derivConfig) derivConfig = await api('/oauth/config');
      if (!derivConfig.client_id || !derivConfig.redirect_uri) throw new Error('Deriv OAuth is not configured on the server.');
      const verifier = base64url(crypto.getRandomValues(new Uint8Array(64)));
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
      const challenge = base64url(new Uint8Array(digest));
      const state = base64url(crypto.getRandomValues(new Uint8Array(32)));
      sessionStorage.setItem('gx_deriv_verifier', verifier);
      sessionStorage.setItem('gx_deriv_state', state);
      const url = new URL('https://auth.deriv.com/oauth2/auth');
      url.search = new URLSearchParams({
        response_type:'code',
        client_id:derivConfig.client_id,
        redirect_uri:derivConfig.redirect_uri,
        scope:derivConfig.scope || 'trade',
        state,
        code_challenge:challenge,
        code_challenge_method:'S256'
      }).toString();
      window.location.assign(url.toString());
    } catch (error) { authMessage(error.message || 'Could not start Deriv authorization.', true); }
  }
  async function handleDerivCallback() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const returnedState = params.get('state');
    const oauthError = params.get('error_description') || params.get('error');
    if (oauthError) {
      history.replaceState({}, '', window.location.pathname);
      authMessage('Deriv authorization was not completed: ' + oauthError, true);
      showAuth();
      return;
    }
    if (!code) return;
    const verifier = sessionStorage.getItem('gx_deriv_verifier');
    const expectedState = sessionStorage.getItem('gx_deriv_state');
    sessionStorage.removeItem('gx_deriv_verifier');
    sessionStorage.removeItem('gx_deriv_state');
    history.replaceState({}, '', window.location.pathname);
    if (!verifier || !returnedState || returnedState !== expectedState) {
      authMessage('Security check failed. Please connect to Deriv again.', true);
      showAuth();
      return;
    }
    try {
      if (!derivConfig) derivConfig = await api('/oauth/config');
      await api('/oauth/exchange', { method:'POST', body:JSON.stringify({
        code, code_verifier:verifier,
        redirect_uri:derivConfig.redirect_uri,
        client_id:derivConfig.client_id
      })});
      authMessage('Deriv authorization successful. Loading your accounts…');
      await loadDerivAccounts();
      hideAuth();
    } catch (error) {
      authMessage(error.message || 'Deriv authorization failed.', true);
      showAuth();
    }
  }
  function renderDerivAccount() {
    const connected = Boolean(derivAccount);
    $('#accountOpen').textContent = connected ? 'Deriv connected' : 'Connect Deriv';
    $('#balanceLabel').textContent = connected ? (derivAccount.account_type === 'real' ? 'DERIV REAL BALANCE' : 'DERIV DEMO BALANCE') : 'DERIV BALANCE';
    $('#topBalance').textContent = connected
      ? Number(derivAccount.balance || 0).toLocaleString('en-US',{style:'currency',currency:derivAccount.currency || 'USD'})
      : 'Connect Deriv';
    const select = $('#accountSelect');
    select.disabled = !connected;
    select.innerHTML = connected ? derivAccounts.map(a =>
      '<option value="' + String(a.account_id).replace(/"/g,'&quot;') + '">' +
      (a.account_type === 'real' ? 'REAL' : 'DEMO') + ' · ' + a.account_id + ' · ' + a.currency + '</option>'
    ).join('') : '<option>Not connected</option>';
    if (connected) select.value = derivAccount.account_id;
    $('#authUser').classList.toggle('hidden', !connected);
    $('#authUserEmail').textContent = connected ? derivAccount.account_id + ' · ' + derivAccount.mode : '';
  }
  async function loadDerivAccounts() {
    const result = await api('/accounts');
    derivAccounts = result.accounts || [];
    derivAccount = result.current || derivAccounts[0] || null;
    renderDerivAccount();
    if (derivAccount) authMessage('Connected to Deriv. Your selected account balance is live.');
    return result;
  }
  async function loadDerivMarkets() {
    try {
      const result = await api('/markets');
      derivMarkets = result.markets || [];
      const names = [
        ['V10',/volatility 10 index/i],
        ['V25',/volatility 25 index/i],
        ['V50',/volatility 50 index/i],
        ['V75',/volatility 75 index/i],
        ['V100',/volatility 100 index/i],
        ['V10S',/volatility 10.*1s/i],
        ['V25S',/volatility 25.*1s/i],
        ['V50S',/volatility 50.*1s/i],
        ['V75S',/volatility 75.*1s/i],
        ['V100S',/volatility 100.*1s/i]
      ];
      names.forEach(([key, pattern]) => {
        const match = derivMarkets.find(m => pattern.test(m.display || ''));
        if (match) marketSymbols[key] = match.symbol;
      });
      selectedDerivSymbol = marketSymbols[currentMarket] || '';
      const select = $('#marketSelect');
      if (Object.keys(marketSymbols).length) {
        select.querySelectorAll('option').forEach(option => {
          if (!marketSymbols[option.value]) option.disabled = true;
        });
        await fetchDerivTicks();
      } else authMessage('Deriv market catalogue loaded, but the selected volatility symbols were not found.', true);
    } catch (error) { authMessage('Could not load Deriv markets: ' + error.message, true); }
  }
  async function fetchDerivTicks() {
    const symbol = marketSymbols[currentMarket];
    if (!symbol) return;
    selectedDerivSymbol = symbol;
    try {
      const result = await api('/markets/' + encodeURIComponent(symbol) + '/ticks?count=90');
      const prices = result.prices || [];
      const times = result.times || [];
      if (!prices.length) return;
      ticks = prices.map((p,i) => ({price:Number(p),digit:digitOf(Number(p)),time:Number(times[i] || Date.now()/1000)*1000}));
      price = Number(prices[prices.length-1]);
      previousPrice = Number(prices[0]) || price;
      renderMarket();
    } catch (error) { authMessage('Deriv tick feed error: ' + error.message, true); }
  }
  async function initAuth() {
    $('#accountOpen').addEventListener('click', showAuth);
    $('#authClose').addEventListener('click', hideAuth);
    $('#authOverlay').addEventListener('click', event => { if (event.target === $('#authOverlay')) hideAuth(); });
    $('#derivConnect').addEventListener('click', startDerivOAuth);
    $('#authLogout').addEventListener('click', async () => {
      try {
        await api('/logout', {method:'POST',body:'{}'});
        derivAccount = null; derivAccounts = [];
        renderDerivAccount();
        authMessage('Deriv disconnected.');
      } catch (error) { authMessage(error.message, true); }
    });
    $('#accountSelect').addEventListener('change', async event => {
      try {
        const result = await api('/select-account',{method:'POST',body:JSON.stringify({account_id:event.target.value})});
        derivAccount = result.current;
        await loadDerivAccounts();
      } catch (error) { authMessage(error.message, true); }
    });
    try {
      derivConfig = await api('/oauth/config');
      await handleDerivCallback();
      await loadDerivAccounts();
    } catch (error) {
      if (!window.location.search.includes('code=')) authMessage('Connect your Deriv account to load its balance and trading permissions.');
    }
  }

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
    renderAccount();\n    renderDerivAccount();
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
    const current = ticks.length ? ticks[ticks.length - 1].digit : 0;
    const recent = ticks.slice(-100);
    const counts = Array(9).fill(0);
    recent.forEach(t => { if (t.digit >= 1 && t.digit <= 9) counts[t.digit - 1]++; });
    const total = Math.max(1, recent.length);
    const observed = counts.map(n => n / total * 100);
    const latestShown = current >= 1 && current <= 9 ? current : 1;
    $('#digitStrip').innerHTML = observed.map((pct, i) =>
      '<div class="digit-prob-cell ' + (i + 1 === latestShown ? 'predicted last-hit' : '') + '"><span class="digit-orb">' + (i + 1) + '</span><strong>' + pct.toFixed(1) + '%</strong></div>'
    ).join('');
    const cursor = $('#predictionCursor');
    if (cursor) cursor.style.left = (((latestShown - 1) / 8) * 100) + '%';
    const label = $('#predictionLabel');
    if (label) label.textContent = 'LATEST DERIV DIGIT · ' + latestShown;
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
    const left = 10, right = 62, top = 14, bottom = 23;
    const plotW = w - left - right, plotH = h - top - bottom;
    ctx.font = "9px 'DM Mono', monospace";
    ctx.textAlign = 'right';
    const values = ticks.slice(- ninety()).map(t => t.price);
    if (values.length < 6) return;
    const candles = [];
    for (let i = 0; i < values.length; i += 3) {
      const group = values.slice(i, i + 3);
      const open = i === 0 ? (values[i - 1] || group[0]) : values[i - 1];
      const close = group[group.length - 1];
      candles.push({open, close, high:Math.max(open,...group), low:Math.min(open,...group)});
    }
    const min = Math.min(...candles.map(c => c.low));
    const max = Math.max(...candles.map(c => c.high));
    const pad = (max - min || 1) * .12;
    const lo = min - pad, hi = max + pad, range = hi - lo || 1;
    const y = v => top + (hi - v) / range * plotH;
    ctx.strokeStyle = '#1b2a34'; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const gy = top + plotH * i / 4;
      ctx.beginPath(); ctx.moveTo(left, gy); ctx.lineTo(left + plotW, gy); ctx.stroke();
      const label = hi - (hi - lo) * i / 4;
      ctx.fillStyle = '#748590'; ctx.fillText(label.toFixed(3), w - 5, gy + 3);
    }
    const slot = plotW / candles.length;
    const bodyW = Math.max(3, Math.min(11, slot * .58));
    candles.forEach((c, i) => {
      const x = left + i * slot + slot / 2;
      const up = c.close >= c.open;
      const color = up ? '#20d6a0' : '#ff6577';
      ctx.strokeStyle = color; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(x, y(c.high)); ctx.lineTo(x, y(c.low)); ctx.stroke();
      const topY = Math.min(y(c.open), y(c.close));
      const bodyH = Math.max(2, Math.abs(y(c.open) - y(c.close)));
      ctx.fillStyle = color; ctx.fillRect(x - bodyW / 2, topY, bodyW, bodyH);
      ctx.strokeStyle = color; ctx.strokeRect(x - bodyW / 2, topY, bodyW, bodyH);
    });
    const last = candles[candles.length - 1];
    const lastY = y(last.close);
    ctx.setLineDash([4,4]); ctx.strokeStyle = '#20d6a077'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(left, lastY); ctx.lineTo(left + plotW, lastY); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#153d31'; ctx.fillRect(left + plotW + 4, lastY - 9, right - 8, 18);
    ctx.fillStyle = '#7ff0c9'; ctx.textAlign = 'center'; ctx.fillText(last.close.toFixed(3), left + plotW + right / 2, lastY + 3);
    ctx.fillStyle = '#71818c'; ctx.textAlign = 'left'; ctx.fillText('LIVE · 3 TICK CANDLES', left, h - 5);
  }
  function ninety(){ return  ninetyValue; }
  const ninetyValue = 90;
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
  async function placeTrade() {
    if (!derivAccount) return showNotice('Connect your Deriv account before placing a trade.', true);
    const symbol = marketSymbols[currentMarket];
    if (!symbol) return showNotice('This market is not currently available from Deriv.', true);
    const stake = Number($('#stakeInput').value);
    const duration = Number($('#durationInput').value);
    if (!Number.isFinite(stake) || stake <= 0 || !Number.isInteger(duration) || duration < 1 || duration > 20) {
      return showNotice('Enter a valid stake and duration (1–20 ticks).', true);
    }
    if (contract === 'overunder' && ((choice === 'over' && barrier === 9) || (choice === 'under' && barrier === 0))) {
      return showNotice('That selection has no possible winning digit. Change the barrier.', true);
    }
    const contractType = contract === 'evenodd'
      ? (choice === 'even' ? 'DIGITEVEN' : 'DIGITODD')
      : (choice === 'over' ? 'DIGITOVER' : 'DIGITUNDER');
    const request = { underlying_symbol:symbol, contract_type:contractType, amount:stake, duration, duration_unit:'t' };
    if (contract === 'overunder') request.barrier = barrier;
    const button = $('#placeTrade');
    const original = button.innerHTML;
    button.disabled = true;
    button.textContent = 'REQUESTING DERIV QUOTE…';
    try {
      const quoted = await api('/proposal', {method:'POST', body:JSON.stringify(request)});
      const proposal = quoted.proposal;
      const ask = Number(proposal && proposal.ask_price);
      if (!proposal || !proposal.id || !Number.isFinite(ask) || ask <= 0) throw new Error('Deriv returned an invalid proposal.');
      const currency = derivAccount.currency || 'USD';
      const mode = derivAccount.account_type === 'real' ? 'REAL' : 'DEMO';
      const approved = confirm(
        'Deriv quote\n' + mode + ' account · ' + contractType + ' · ' + symbol +
        '\nStake: ' + ask.toFixed(2) + ' ' + currency +
        '\nPotential payout: ' + Number(proposal.payout || 0).toFixed(2) + ' ' + currency +
        '\n\nPlace this trade on your selected Deriv account?'
      );
      if (!approved) return showNotice('Trade cancelled. No order was sent.');
      button.textContent = 'SUBMITTING TO DERIV…';
      const result = await api('/buy', {
        method:'POST',
        body:JSON.stringify({proposal_id:proposal.id, price:ask})
      });
      if (!result.executed || !result.contract_id) throw new Error('Deriv did not confirm the purchase.');
      showNotice('Trade confirmed by Deriv. Contract ID: ' + result.contract_id);
      showToast('Deriv trade purchased · ' + result.contract_id);
      await loadDerivAccounts();
    } catch (error) {
      showNotice(error.message || 'Deriv trade failed.', true);
    } finally {
      button.disabled = false;
      button.innerHTML = original;
    }
  }

  function placeDemoTradeDisabled() {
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
      currentMarket = e.target.value; fetchDerivTicks();
    });
    $('#exportHistory').addEventListener('click', exportCSV);
    // No local demo-wallet reset: account balances are supplied by Deriv.
    window.addEventListener('resize', drawChart);
  }
  function init() {
    bindEvents();
    initAuth();
    loadDerivMarkets();
    updateBarrier();
    updateQuote();
    renderAccount();
    renderActivity();
    renderHistory();
    renderAnalytics();
    setInterval(fetchDerivTicks, 2500);
    setInterval(() => { $('#marketClock').textContent = new Date().toLocaleTimeString('en-GB'); }, 1000);
  }
  init();
})();