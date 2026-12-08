const { fetchRealMarketSeries, calculateIndicators } = require('./_market');

module.exports = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method Not Allowed' });
    }

    const { pair = 'EUR/USD', expiration = 5, strategy = 'balanced', minConfidence = 72 } = req.body || {};
    const data = await fetchRealMarketSeries(pair);
    const ind = calculateIndicators(data.candles, pair);

    let score = 0;
    const factors = [];

    if (ind.ema9Raw > ind.ema21Raw) {
        score += 28;
        factors.push('бычье пересечение EMA(9) > EMA(21)');
    } else {
        score -= 28;
        factors.push('медвежий тренд EMA(9) < EMA(21)');
    }

    if (ind.rsi < 32) {
        score += 32;
        factors.push(`зона перепроданности RSI (${ind.rsi.toFixed(1)})`);
    } else if (ind.rsi > 68) {
        score -= 32;
        factors.push(`зона перекупленности RSI (${ind.rsi.toFixed(1)})`);
    } else if (ind.rsi > 52) {
        score += 14;
        factors.push(`восходящий моментум RSI (${ind.rsi.toFixed(1)})`);
    } else if (ind.rsi < 48) {
        score -= 14;
        factors.push(`нисходящий моментум RSI (${ind.rsi.toFixed(1)})`);
    }

    if (ind.macdRaw > 0) {
        score += 22;
        factors.push('положительный импульс MACD');
    } else {
        score -= 22;
        factors.push('отрицательный импульс MACD');
    }

    let confidence = Math.min(94, Math.max(52, Math.round(50 + Math.abs(score) * 0.52)));
    if (strategy === 'conservative') confidence -= 4;
    if (strategy === 'scalping' && expiration <= 5) confidence += 3;
    if (expiration >= 15 && Math.abs(score) >= 50) confidence += 2;

    let direction = 'NEUTRAL';
    if (confidence >= minConfidence) {
        direction = score > 0 ? 'CALL' : 'PUT';
    }

    let reasoning = `Для экспирации ${expiration} мин по паре ${pair} зафиксировано: ${factors.join(', ')}. `;
    if (direction === 'CALL') {
        reasoning += `Совокупность факторов указывает на рост котировки в ближайшие ${expiration} мин.`;
    } else if (direction === 'PUT') {
        reasoning += `Совокупность факторов указывает на снижение котировки в ближайшие ${expiration} мин.`;
    } else {
        reasoning += `Текущая уверенность (${confidence}%) ниже заданного порога (${minConfidence}%), рекомендуется дождаться подтверждения импульса.`;
    }

    if (process.env.OPENAI_API_KEY && direction !== 'NEUTRAL') {
        try {
            const aiResp = await fetch('https://api.openai.com/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
                },
                body: JSON.stringify({
                    model: 'gpt-4o-mini',
                    messages: [{
                        role: 'user',
                        content: `Ты квант-аналитик. Дай краткое (2 предложения на русском) обоснование сигнала ${direction} на ${expiration} мин для ${pair} при цене ${ind.currentPrice}, RSI=${ind.rsi.toFixed(1)}, EMA9=${ind.ema9}, EMA21=${ind.ema21}.`
                    }],
                    max_tokens: 120
                })
            });
            if (aiResp.ok) {
                const aiData = await aiResp.json();
                reasoning = aiData.choices[0].message.content.trim();
            }
        } catch (e) {
            // Fallback to built-in reasoning
        }
    }

    res.status(200).json({
        pair,
        expiration,
        direction,
        confidence,
        entryPrice: ind.currentPrice,
        reasoning
    });
};
