const { fetchRealMarketSeries, calculateIndicators } = require('./_market');

module.exports = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    const pair = req.query.pair || 'EUR/USD';
    const data = await fetchRealMarketSeries(pair);
    const lastCandle = data.candles[data.candles.length - 1];
    const indicators = calculateIndicators(data.candles, pair);

    res.status(200).json({
        candle: lastCandle,
        indicators,
        source: data.source,
        serverTime: Date.now()
    });
};
