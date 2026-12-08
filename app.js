// Синхронизация времени с сервером (NTP-like offset correction)
let serverTimeOffset = 0;

async function syncServerTime() {
    try {
        const t0 = Date.now();
        const res = await fetch('/api/time');
        const data = await res.json();
        const t1 = Date.now();
        const rtt = (t1 - t0) / 2;
        serverTimeOffset = (data.serverTime + rtt) - t1;
    } catch (e) {
        console.warn('Ошибка синхронизации времени с сервером:', e);
    }
}

function getSyncedNow() {
    return new Date(Date.now() + serverTimeOffset);
}

function updateClocks() {
    const now = getSyncedNow();
    const utcStr = now.toISOString().substring(11, 19) + ' UTC';
    
    // MSK (UTC+3)
    const mskDate = new Date(now.getTime() + 3 * 3600 * 1000);
    const mskStr = mskDate.toISOString().substring(11, 19) + ' MSK';

    document.getElementById('utc-clock').textContent = utcStr;
    document.getElementById('msk-clock').textContent = mskStr;
}

setInterval(updateClocks, 250);
syncServerTime();
setInterval(syncServerTime, 30000);

// Инициализация графика Lightweight Charts
const chartContainer = document.getElementById('tv-chart');
const chart = LightweightCharts.createChart(chartContainer, {
    layout: {
        background: { type: 'solid', color: '#0f141f' },
        textColor: '#94a3b8',
    },
    grid: {
        vertLines: { color: 'rgba(51, 65, 85, 0.25)' },
        horzLines: { color: 'rgba(51, 65, 85, 0.25)' },
    },
    crosshair: {
        mode: LightweightCharts.CrosshairMode.Normal,
    },
    rightPriceScale: {
        borderColor: 'rgba(51, 65, 85, 0.5)',
    },
    timeScale: {
        borderColor: 'rgba(51, 65, 85, 0.5)',
        timeVisible: true,
        secondsVisible: true,
    },
});

const candleSeries = chart.addCandlestickSeries({
    upColor: '#10b981',
    downColor: '#ef4444',
    borderDownColor: '#ef4444',
    borderUpColor: '#10b981',
    wickDownColor: '#ef4444',
    wickUpColor: '#10b981',
});

window.addEventListener('resize', () => {
    chart.applyOptions({ width: chartContainer.clientWidth, height: chartContainer.clientHeight });
});

// Управление настройками
let currentPair = 'EUR/USD';
let expirationMinutes = 5;
let minConfidence = 72;
let strategy = 'balanced';
let lastPrice = 0;
let firstPrice = 0;
let tickTimer = null;

function setExpiration(mins) {
    expirationMinutes = mins;
    document.getElementById('exp-slider').value = mins;
    document.getElementById('exp-display').textContent = `${mins} мин`;
}

document.getElementById('exp-slider').addEventListener('input', (e) => {
    expirationMinutes = parseInt(e.target.value, 10);
    document.getElementById('exp-display').textContent = `${expirationMinutes} мин`;
});

document.getElementById('conf-slider').addEventListener('input', (e) => {
    minConfidence = parseInt(e.target.value, 10);
    document.getElementById('conf-display').textContent = `${minConfidence}%`;
});

document.getElementById('strategy-select').addEventListener('change', (e) => {
    strategy = e.target.value;
});

document.getElementById('pair-select').addEventListener('change', (e) => {
    currentPair = e.target.value;
    document.getElementById('chart-pair-title').textContent = currentPair;
    firstPrice = 0;
    loadHistoryAndSubscribe();
});

async function loadHistoryAndSubscribe() {
    if (tickTimer) {
        clearInterval(tickTimer);
    }

    try {
        const res = await fetch(`/api/history?pair=${encodeURIComponent(currentPair)}`);
        const data = await res.json();
        if (data.candles && data.candles.length > 0) {
            const decimals = currentPair.includes('JPY') ? 3 : (currentPair.includes('BTC') ? 2 : 5);
            candleSeries.applyOptions({
                priceFormat: { type: 'price', precision: decimals, minMove: Math.pow(10, -decimals) }
            });
            candleSeries.setData(data.candles);
            firstPrice = data.candles[0].open;
            updatePriceUI(data.candles[data.candles.length - 1].close, data.source);
            if (data.indicators) updateIndicatorsUI(data.indicators);
        }
        setFeedStatus(true);
    } catch (err) {
        console.error('Ошибка загрузки истории:', err);
        setFeedStatus(false);
    }

    // Опрос актуальной свечи каждую 1.5 секунды (оптимально для Vercel Serverless)
    tickTimer = setInterval(async () => {
        try {
            const res = await fetch(`/api/tick?pair=${encodeURIComponent(currentPair)}`);
            if (!res.ok) throw new Error('Tick error');
            const payload = await res.json();
            if (payload.candle) {
                candleSeries.update(payload.candle);
                updatePriceUI(payload.candle.close, payload.source);
            }
            if (payload.indicators) {
                updateIndicatorsUI(payload.indicators);
            }
            setFeedStatus(true);
        } catch (e) {
            setFeedStatus(false);
        }
    }, 1500);
}

function setFeedStatus(isOnline) {
    const ind = document.getElementById('ws-indicator');
    const txt = document.getElementById('ws-status-text');
    if (isOnline) {
        ind.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400 pulse-dot';
        txt.textContent = 'LIVE FEED: ACTIVE';
        txt.className = 'text-xs font-medium text-emerald-400';
    } else {
        ind.className = 'w-2.5 h-2.5 rounded-full bg-amber-400';
        txt.textContent = 'RECONNECTING...';
        txt.className = 'text-xs font-medium text-amber-400';
    }
}

function updatePriceUI(price, source) {
    const decimals = currentPair.includes('JPY') ? 3 : (currentPair.includes('BTC') ? 2 : 5);
    const badge = document.getElementById('live-price-badge');
    badge.textContent = price.toFixed(decimals);

    if (lastPrice > 0) {
        if (price > lastPrice) {
            badge.className = 'mono text-lg font-bold px-2.5 py-0.5 rounded bg-emerald-950/80 text-emerald-400 border border-emerald-700/50';
        } else if (price < lastPrice) {
            badge.className = 'mono text-lg font-bold px-2.5 py-0.5 rounded bg-rose-950/80 text-rose-400 border border-rose-700/50';
        }
    }
    lastPrice = price;

    if (firstPrice > 0) {
        const diffPct = ((price - firstPrice) / firstPrice) * 100;
        const pctEl = document.getElementById('price-change-pct');
        pctEl.textContent = `${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(2)}%`;
        pctEl.className = `mono text-xs font-medium ${diffPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`;
    }

    if (source) {
        document.getElementById('feed-source').textContent = source;
    }
}

function updateIndicatorsUI(ind) {
    document.getElementById('ind-rsi').textContent = ind.rsi.toFixed(2);
    document.getElementById('ind-ema').textContent = `${ind.ema9} / ${ind.ema21}`;
    document.getElementById('ind-macd').textContent = ind.macdHist;
    document.getElementById('ind-atr').textContent = ind.atr;
}

// Запрос ИИ анализа
async function requestAIAnalysis(isManual = false) {
    const btn = document.getElementById('analyze-btn');
    if (isManual) {
        btn.disabled = true;
        btn.textContent = 'АНАЛИЗ НЕЙРОСЕТИ...';
    }

    try {
        const res = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                pair: currentPair,
                expiration: expirationMinutes,
                strategy: strategy,
                minConfidence: minConfidence
            })
        });
        const result = await res.json();
        renderSignal(result, isManual);
    } catch (err) {
        console.error('Ошибка ИИ анализа:', err);
    } finally {
        if (isManual) {
            btn.disabled = false;
            btn.textContent = 'ЗАПУСТИТЬ ИИ-СКАНЕР';
        }
    }
}

function renderSignal(sig, isManual) {
    const box = document.getElementById('signal-box');
    const dirEl = document.getElementById('signal-direction');
    const subEl = document.getElementById('signal-subtitle');
    const metaEl = document.getElementById('signal-meta');
    const reasonEl = document.getElementById('ai-reasoning');
    const timeEl = document.getElementById('signal-timestamp');

    const nowStr = getSyncedNow().toISOString().substring(11, 19) + ' UTC';
    timeEl.textContent = nowStr;
    reasonEl.textContent = sig.reasoning;

    if (sig.direction === 'CALL') {
        box.className = 'rounded-xl p-5 bg-emerald-950/40 border-2 border-emerald-500 text-center flex flex-col items-center justify-center min-h-[170px] shadow-lg shadow-emerald-500/10';
        dirEl.className = 'text-2xl font-extrabold tracking-wider text-emerald-400';
        dirEl.textContent = '▲ ВВЕРХ (CALL)';
        subEl.textContent = `Актив: ${sig.pair} • Сильный бычий импульс`;
        metaEl.classList.remove('hidden');
        document.getElementById('sig-exp').textContent = `${sig.expiration} мин`;
        document.getElementById('sig-prob').textContent = `${sig.confidence}%`;
        document.getElementById('sig-entry').textContent = sig.entryPrice;
        addSignalToHistory(sig, nowStr);
    } else if (sig.direction === 'PUT') {
        box.className = 'rounded-xl p-5 bg-rose-950/40 border-2 border-rose-500 text-center flex flex-col items-center justify-center min-h-[170px] shadow-lg shadow-rose-500/10';
        dirEl.className = 'text-2xl font-extrabold tracking-wider text-rose-400';
        dirEl.textContent = '▼ ВНИЗ (PUT)';
        subEl.textContent = `Актив: ${sig.pair} • Медвежье давление`;
        metaEl.classList.remove('hidden');
        document.getElementById('sig-exp').textContent = `${sig.expiration} мин`;
        document.getElementById('sig-prob').textContent = `${sig.confidence}%`;
        document.getElementById('sig-entry').textContent = sig.entryPrice;
        addSignalToHistory(sig, nowStr);
    } else {
        if (isManual) {
            box.className = 'rounded-xl p-5 bg-slate-900/90 border border-amber-500/50 text-center flex flex-col items-center justify-center min-h-[170px]';
            dirEl.className = 'text-xl font-bold tracking-wider text-amber-400';
            dirEl.textContent = 'НЕЙТРАЛЬНО (НЕТ ВХОДА)';
            subEl.textContent = `Точность (${sig.confidence}%) ниже порога (${minConfidence}%)`;
            metaEl.classList.add('hidden');
        }
    }
}

function addSignalToHistory(sig, timeStr) {
    const container = document.getElementById('signal-history');
    if (container.children.length === 1 && container.children[0].textContent.includes('пуста')) {
        container.innerHTML = '';
    }

    const isCall = sig.direction === 'CALL';
    const item = document.createElement('div');
    item.className = `flex items-center justify-between p-2.5 rounded-lg bg-slate-900/90 border ${isCall ? 'border-emerald-800/60' : 'border-rose-800/60'}`;
    item.innerHTML = `
        <div>
            <div class="font-bold text-slate-200">${sig.pair} <span class="text-slate-400 font-normal">(${sig.expiration}м)</span></div>
            <div class="mono text-[10px] text-slate-400">${timeStr} @ ${sig.entryPrice}</div>
        </div>
        <div class="text-right">
            <div class="font-bold ${isCall ? 'text-emerald-400' : 'text-rose-400'}">${isCall ? '▲ CALL' : '▼ PUT'}</div>
            <div class="mono text-[10px] text-cyan-400">${sig.confidence}%</div>
        </div>
    `;
    container.prepend(item);
}

// Авто-сканирование каждые 15 секунд
setInterval(() => {
    requestAIAnalysis(false);
}, 15000);

// Старт
loadHistoryAndSubscribe();
