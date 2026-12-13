package main

import (
	"context"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Market data for the Trading workspace. Crypto pairs are read from Binance
// public endpoints (klines, aggTrades, depth); FX, metals and equities fall
// back to Yahoo Finance chart data, which only publishes OHLCV - the buy/sell
// split is then modelled from candle structure and flagged as estimated.
// Pairs with no public feed at all get a deterministic simulated book so the
// page still renders, clearly labelled.

type marketCandle struct {
	T     int64   `json:"t"`
	Open  float64 `json:"o"`
	High  float64 `json:"h"`
	Low   float64 `json:"l"`
	Close float64 `json:"c"`
	Vol   float64 `json:"v"`
	Buy   float64 `json:"buy"`
	Sell  float64 `json:"sell"`
	Delta float64 `json:"delta"`
}

type marketLargest struct {
	Price float64 `json:"price"`
	Qty   float64 `json:"qty"`
	Side  string  `json:"side"`
}

type marketDepth struct {
	BidVol    float64 `json:"bidVol"`
	AskVol    float64 `json:"askVol"`
	Imbalance float64 `json:"imbalance"`
}

type marketMetrics struct {
	Delta      float64       `json:"delta"`
	CumDelta   float64       `json:"cumDelta"`
	BuyVol     float64       `json:"buyVol"`
	SellVol    float64       `json:"sellVol"`
	BuyRatio   float64       `json:"buyRatio"`
	VWAP       float64       `json:"vwap"`
	POC        float64       `json:"poc"`
	Depth      *marketDepth  `json:"depth,omitempty"`
	Absorption string        `json:"absorption"`
	AbsorbSide string        `json:"absorbSide"`
	LargePrint marketLargest `json:"largePrint"`
	TradeCount int           `json:"tradeCount"`
	Divergence string        `json:"divergence"`
}

type marketAI struct {
	Bias       string   `json:"bias"`
	Confidence int      `json:"confidence"`
	Summary    string   `json:"summary"`
	Points     []string `json:"points"`
}

type marketResponse struct {
	Pair      string          `json:"pair"`
	Provider  string          `json:"provider"`
	Mode      string          `json:"mode"`
	Notice    string          `json:"notice"`
	Price     float64         `json:"price"`
	ChangePct float64         `json:"changePct"`
	High      float64         `json:"high"`
	Low       float64         `json:"low"`
	UpdatedAt string          `json:"updatedAt"`
	Candles   []marketCandle  `json:"candles"`
	Metrics   marketMetrics   `json:"metrics"`
	AI        marketAI        `json:"ai"`
	Flow      json.RawMessage `json:"flow,omitempty"`
	Engine    string          `json:"engine,omitempty"`
}

type marketCacheEntry struct {
	at   time.Time
	data marketResponse
}

var (
	marketMu    sync.Mutex
	marketCache = map[string]marketCacheEntry{}
)

const marketCacheTTL = 5 * time.Second

type pairSpec struct {
	futures  string // Binance Futures symbol (fapi)
	spot     string // Binance Spot symbol (api)
	yahoo    string // Yahoo Finance fallback symbol
	label    string
	base     float64
	interval string
	span     string
}

var marketPairs = map[string]pairSpec{
	"XAUUSD":   {futures: "XAUUSDT", label: "Gold (XAUUSDT)", base: 2380},
	"BTCUSDT":  {futures: "BTCUSDT", spot: "BTCUSDT", base: 64000},
	"ETHUSDT":  {futures: "ETHUSDT", spot: "ETHUSDT", base: 3200},
	"SOLUSDT":  {futures: "SOLUSDT", spot: "SOLUSDT", base: 145},
	"AUDCAD":   {yahoo: "AUDCAD=X", base: 0.91, interval: "5m", span: "1d"},
	"GBPUSD":   {yahoo: "GBPUSD=X", base: 1.27, interval: "5m", span: "1d"},
	"AAOIUSDT": {futures: "AAOIUSDT", yahoo: "AAOI", base: 28, interval: "5m", span: "1d"},
	"AAPLUSDT": {futures: "AAPLUSDT", yahoo: "AAPL", base: 225, interval: "5m", span: "1d"},
	"ANTUSDT":  {futures: "ANTUSDT", spot: "ANTUSDT", base: 7.4},
}

func (s *Server) handleMarketOrderflow(w http.ResponseWriter, r *http.Request) {
	pair := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("pair")))
	spec, ok := marketPairs[pair]
	if !ok {
		writeError(w, http.StatusBadRequest, "bad_pair", "unknown trading pair")
		return
	}

	marketMu.Lock()
	if entry, found := marketCache[pair]; found && time.Since(entry.at) < marketCacheTTL {
		marketMu.Unlock()
		writeJSON(w, http.StatusOK, entry.data)
		return
	}
	marketMu.Unlock()

	ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
	defer cancel()

	res, err := s.fetchMarket(ctx, pair, spec)
	if err != nil {
		res = simulatedMarket(pair, spec, err.Error())
	}

	marketMu.Lock()
	marketCache[pair] = marketCacheEntry{at: time.Now(), data: res}
	marketMu.Unlock()

	writeJSON(w, http.StatusOK, res)
}

func (s *Server) fetchMarket(ctx context.Context, pair string, spec pairSpec) (marketResponse, error) {
	// Every pair goes to Binance Futures first; spot, Yahoo and a simulated
	// book are fallbacks for instruments the futures venue does not list.
	if spec.futures != "" {
		if res, err := s.fetchBinance(ctx, pair, spec.futures, "https://fapi.binance.com/fapi/v1", "Binance Futures", 1000); err == nil && len(res.Candles) > 4 {
			if time.Since(time.UnixMilli(res.Candles[len(res.Candles)-1].T)) > 12*time.Hour {
				res.Mode = "estimated"
				res.Notice = "Latest prints for this pair are stale on Binance Futures; flow below is modelled from stored candles."
			}
			return res, nil
		}
	}
	if spec.spot != "" {
		if res, err := s.fetchBinance(ctx, pair, spec.spot, "https://api.binance.com/api/v3", "Binance Spot", 500); err == nil && len(res.Candles) > 4 {
			if time.Since(time.UnixMilli(res.Candles[len(res.Candles)-1].T)) > 12*time.Hour {
				res.Mode = "estimated"
				res.Notice = "Latest prints for this pair are stale on Binance Spot; flow below is modelled from stored candles."
			}
			return res, nil
		}
	}
	if spec.yahoo != "" {
		if res, err := s.fetchYahoo(ctx, pair, spec); err == nil {
			return res, nil
		}
	}
	return simulatedMarket(pair, spec, "no Binance or Yahoo feed available"), nil
}

func (s *Server) fetchBinance(ctx context.Context, pair, symbol, base, provider string, depthLimit int) (marketResponse, error) {
	klinesURL := fmt.Sprintf("%s/klines?symbol=%s&interval=1m&limit=180", base, url.QueryEscape(symbol))
	body, err := s.marketGet(ctx, klinesURL)
	if err != nil {
		return marketResponse{}, err
	}

	var rows [][]json.RawMessage
	if err := json.Unmarshal(body, &rows); err != nil || len(rows) == 0 {
		return marketResponse{}, fmt.Errorf("binance klines: %v", err)
	}

	candles := make([]marketCandle, 0, len(rows))
	for _, row := range rows {
		if len(row) < 6 {
			continue
		}
		open, _ := strconv.ParseFloat(strings.Trim(string(row[1]), `"`), 64)
		high, _ := strconv.ParseFloat(strings.Trim(string(row[2]), `"`), 64)
		low, _ := strconv.ParseFloat(strings.Trim(string(row[3]), `"`), 64)
		closeP, _ := strconv.ParseFloat(strings.Trim(string(row[4]), `"`), 64)
		vol, _ := strconv.ParseFloat(strings.Trim(string(row[5]), `"`), 64)
		var openTime int64
		_ = json.Unmarshal(row[0], &openTime)
		if closeP <= 0 {
			continue
		}
		candles = append(candles, marketCandle{T: openTime, Open: open, High: high, Low: low, Close: closeP, Vol: vol})
	}
	if len(candles) == 0 {
		return marketResponse{}, fmt.Errorf("no candles for %s", pair)
	}

	// Taker flow from the last 1000 aggregated trades.
	var trades []struct {
		Price string `json:"p"`
		Qty   string `json:"q"`
		Maker bool   `json:"m"`
		Time  int64  `json:"T"`
	}
	if raw, err := s.marketGet(ctx, fmt.Sprintf("%s/aggTrades?symbol=%s&limit=1000", base, url.QueryEscape(symbol))); err == nil {
		_ = json.Unmarshal(raw, &trades)
	}
	if len(trades) == 0 {
		// Some tokenised instruments only stream prints on spot.
		if raw, err := s.marketGet(ctx, fmt.Sprintf("https://api.binance.com/api/v3/aggTrades?symbol=%s&limit=1000", url.QueryEscape(symbol))); err == nil {
			_ = json.Unmarshal(raw, &trades)
		}
	}

	byMinute := map[int64]int{}
	for i := range candles {
		byMinute[candles[i].T] = i
	}
	var totalBuy, totalSell float64
	largest := marketLargest{}
	for _, tr := range trades {
		p, _ := strconv.ParseFloat(tr.Price, 64)
		q, _ := strconv.ParseFloat(tr.Qty, 64)
		if q <= 0 {
			continue
		}
		side := "buy"
		if tr.Maker {
			side = "sell"
		}
		if q > largest.Qty {
			largest = marketLargest{Price: p, Qty: q, Side: side}
		}
		bucket := tr.Time - tr.Time%60000
		if idx, ok := byMinute[bucket]; ok {
			if tr.Maker {
				candles[idx].Sell += q
				totalSell += q
			} else {
				candles[idx].Buy += q
				totalBuy += q
			}
		}
	}

	for i := range candles {
		c := &candles[i]
		if c.Buy == 0 && c.Sell == 0 {
			estimateSplit(c)
		} else {
			c.Delta = c.Buy - c.Sell
		}
	}

	var depth *marketDepth
	var bookBids, bookAsks [][2]string
	if raw, err := s.marketGet(ctx, fmt.Sprintf("%s/depth?symbol=%s&limit=%d", base, url.QueryEscape(symbol), depthLimit)); err == nil {
		var book struct {
			Bids [][]string `json:"bids"`
			Asks [][]string `json:"asks"`
		}
		if json.Unmarshal(raw, &book) == nil {
			for _, b := range book.Bids {
				if len(b) > 1 {
					bookBids = append(bookBids, [2]string{b[0], b[1]})
				}
			}
			for _, a := range book.Asks {
				if len(a) > 1 {
					bookAsks = append(bookAsks, [2]string{a[0], a[1]})
				}
			}
			var bidVol, askVol float64
			for _, b := range book.Bids {
				if len(b) > 1 {
					q, _ := strconv.ParseFloat(b[1], 64)
					bidVol += q
				}
			}
			for _, a := range book.Asks {
				if len(a) > 1 {
					q, _ := strconv.ParseFloat(a[1], 64)
					askVol += q
				}
			}
			if bidVol+askVol > 0 {
				depth = &marketDepth{BidVol: bidVol, AskVol: askVol, Imbalance: (bidVol - askVol) / (bidVol + askVol)}
			}
		}
	}

	last := candles[len(candles)-1]
	first := candles[0]
	res := marketResponse{
		Pair:      pair,
		Provider:  provider,
		Mode:      "live",
		Price:     last.Close,
		ChangePct: pctChange(first.Open, last.Close),
		High:      maxHigh(candles),
		Low:       minLow(candles),
		UpdatedAt: time.Now().UTC().Format(time.RFC3339),
		Candles:   candles,
	}
	res.Metrics = buildMetrics(candles, depth, totalBuy, totalSell, len(trades), largest)
	res.AI = buildAI(pair, res)

	feed := make([]flowTrade, 0, len(trades))
	for _, tr := range trades {
		p, _ := strconv.ParseFloat(tr.Price, 64)
		q, _ := strconv.ParseFloat(tr.Qty, 64)
		feed = append(feed, flowTrade{price: p, qty: q, buy: !tr.Maker, ts: tr.Time})
	}
	_ = s.feedOrderFlow(ctx, pair, bookBids, bookAsks, feed)
	res.Flow, res.Engine = s.fetchFlowSnapshot(ctx, pair)
	return res, nil
}

func (s *Server) fetchYahoo(ctx context.Context, pair string, spec pairSpec) (marketResponse, error) {
	interval, span := spec.interval, spec.span
	if interval == "" {
		interval = "5m"
	}
	if span == "" {
		span = "1d"
	}
	endpoint := fmt.Sprintf("https://query1.finance.yahoo.com/v8/finance/chart/%s?interval=%s&range=%s", url.QueryEscape(spec.yahoo), interval, span)
	body, err := s.marketGet(ctx, endpoint)
	if err != nil {
		return marketResponse{}, err
	}
	var payload struct {
		Chart struct {
			Result []struct {
				Meta struct {
					Price float64 `json:"regularMarketPrice"`
					Prev  float64 `json:"chartPreviousClose"`
				} `json:"meta"`
				Timestamp  []int64 `json:"timestamp"`
				Indicators struct {
					Quote []struct {
						Open   []*float64 `json:"open"`
						High   []*float64 `json:"high"`
						Low    []*float64 `json:"low"`
						Close  []*float64 `json:"close"`
						Volume []*float64 `json:"volume"`
					} `json:"quote"`
				} `json:"indicators"`
			} `json:"result"`
			Error *struct {
				Description string `json:"description"`
			} `json:"error"`
		} `json:"chart"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return marketResponse{}, err
	}
	if len(payload.Chart.Result) == 0 || len(payload.Chart.Result[0].Indicators.Quote) == 0 {
		desc := "no chart data"
		if payload.Chart.Error != nil {
			desc = payload.Chart.Error.Description
		}
		return marketResponse{}, fmt.Errorf("yahoo: %s", desc)
	}
	r0 := payload.Chart.Result[0]
	q := r0.Indicators.Quote[0]
	candles := make([]marketCandle, 0, len(r0.Timestamp))
	for i, ts := range r0.Timestamp {
		if i >= len(q.Open) || q.Open[i] == nil || q.High[i] == nil || q.Low[i] == nil || q.Close[i] == nil {
			continue
		}
		vol := 0.0
		if i < len(q.Volume) && q.Volume[i] != nil {
			vol = *q.Volume[i]
		}
		if vol <= 0 {
			vol = 1
		}
		c := marketCandle{T: ts * 1000, Open: *q.Open[i], High: *q.High[i], Low: *q.Low[i], Close: *q.Close[i], Vol: vol}
		estimateSplit(&c)
		candles = append(candles, c)
	}
	if len(candles) == 0 {
		return marketResponse{}, fmt.Errorf("yahoo: empty series")
	}
	last := candles[len(candles)-1]
	prev := r0.Meta.Prev
	if prev <= 0 {
		prev = candles[0].Open
	}
	res := marketResponse{
		Pair:      pair,
		Provider:  "Yahoo Finance",
		Mode:      "estimated",
		Notice:    "This venue publishes OHLCV only. Buy/sell flow is modelled from candle structure, not tick prints.",
		Price:     last.Close,
		ChangePct: pctChange(prev, last.Close),
		High:      maxHigh(candles),
		Low:       minLow(candles),
		UpdatedAt: time.Now().UTC().Format(time.RFC3339),
		Candles:   candles,
	}
	res.Metrics = buildMetrics(candles, nil, 0, 0, 0, marketLargest{})
	res.AI = buildAI(pair, res)
	_ = s.feedCandles(ctx, pair, candles)
	res.Flow, res.Engine = s.fetchFlowSnapshot(ctx, pair)
	return res, nil
}

func (s *Server) marketGet(ctx context.Context, endpoint string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("accept", "application/json")
	req.Header.Set("user-agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36")
	resp, err := s.marketClient().Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("%s responded %d", endpoint, resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 4<<20))
}

func (s *Server) marketClient() *http.Client {
	// Reuse the server client but guarantee a bound on market calls.
	return &http.Client{Timeout: 10 * time.Second}
}

func estimateSplit(c *marketCandle) {
	rng := c.High - c.Low
	if rng <= 0 {
		c.Buy = c.Vol / 2
		c.Sell = c.Vol / 2
	} else {
		ratio := (c.Close - c.Low) / rng
		ratio = math.Min(1, math.Max(0, ratio))
		c.Buy = c.Vol * ratio
		c.Sell = c.Vol - c.Buy
	}
	c.Delta = c.Buy - c.Sell
}

func pctChange(from, to float64) float64 {
	if from == 0 {
		return 0
	}
	return round((to-from)/from*100, 2)
}

func buildMetrics(candles []marketCandle, depth *marketDepth, totalBuy, totalSell float64, tradeCount int, largest marketLargest) marketMetrics {
	m := marketMetrics{Depth: depth, TradeCount: tradeCount, LargePrint: largest}
	windowStart := len(candles) - 30
	if windowStart < 0 {
		windowStart = 0
	}
	var pv, volSum, deltaSum, buySum, sellSum float64
	for _, c := range candles[windowStart:] {
		tp := (c.High + c.Low + c.Close) / 3
		pv += tp * c.Vol
		volSum += c.Vol
		deltaSum += c.Delta
		buySum += c.Buy
		sellSum += c.Sell
	}
	if volSum > 0 {
		m.VWAP = round(pv/volSum, 4)
	}
	if totalBuy+sellSum > 0 && totalBuy > 0 {
		m.BuyVol = round(totalBuy, 4)
		m.SellVol = round(totalSell, 4)
		m.BuyRatio = round(totalBuy/(totalBuy+totalSell), 4)
	} else if buySum+sellSum > 0 {
		m.BuyVol = round(buySum, 4)
		m.SellVol = round(sellSum, 4)
		m.BuyRatio = round(buySum/(buySum+sellSum), 4)
	}
	m.Delta = round(deltaSum, 4)
	var cum float64
	for _, c := range candles {
		cum += c.Delta
	}
	m.CumDelta = round(cum, 4)
	m.POC = round(volumePOC(candles[windowStart:]), 4)

	// Absorption: heavy volume, small body.
	var avgVol float64
	for _, c := range candles[windowStart:] {
		avgVol += c.Vol
	}
	avgVol /= float64(len(candles[windowStart:]))
	for _, c := range candles[windowStart:] {
		rng := c.High - c.Low
		if rng <= 0 || avgVol <= 0 {
			continue
		}
		body := math.Abs(c.Close - c.Open)
		if c.Vol > avgVol*1.35 && body/rng < 0.32 {
			m.Absorption = fmt.Sprintf("Heavy volume with a %.0f%% body at %.4f - passive %s absorbed the move", body/rng*100, c.Close, sideWord(c.Delta))
			m.AbsorbSide = sideWord(c.Delta)
			break
		}
	}
	if m.Absorption == "" {
		m.Absorption = "No absorption candle in the last 30 bars; flow is being accepted at current prices."
	}

	// Delta divergence: price up, cumulative delta down (or inverse) over 8 bars.
	if len(candles) > 9 {
		p0 := candles[len(candles)-9].Close
		p1 := candles[len(candles)-1].Close
		var d float64
		for _, c := range candles[len(candles)-8:] {
			d += c.Delta
		}
		if p1 > p0 && d < 0 {
			m.Divergence = "Price is rising while delta is negative - buyers are lifting offers without aggressive size."
		} else if p1 < p0 && d > 0 {
			m.Divergence = "Price is falling while delta is positive - sellers are hitting bids into passive demand."
		} else {
			m.Divergence = "Price and delta agree over the last eight bars."
		}
	}
	return m
}

func volumePOC(candles []marketCandle) float64 {
	if len(candles) == 0 {
		return 0
	}
	lo, hi := candles[0].Low, candles[0].High
	for _, c := range candles {
		if c.Low < lo {
			lo = c.Low
		}
		if c.High > hi {
			hi = c.High
		}
	}
	buckets := 36
	width := (hi - lo) / float64(buckets)
	if width <= 0 {
		return candles[len(candles)-1].Close
	}
	profile := make([]float64, buckets)
	for _, c := range candles {
		idx := int((c.Close - lo) / width)
		if idx < 0 {
			idx = 0
		}
		if idx >= buckets {
			idx = buckets - 1
		}
		profile[idx] += c.Vol
	}
	best := 0
	for i, v := range profile {
		if v > profile[best] {
			best = i
		}
	}
	return lo + (float64(best)+0.5)*width
}

func buildAI(pair string, res marketResponse) marketAI {
	m := res.Metrics
	moveScore := 0.0
	if res.ChangePct > 0 {
		moveScore = 1
	} else if res.ChangePct < 0 {
		moveScore = -1
	}
	deltaScore := 0.0
	if m.CumDelta > 0 {
		deltaScore = 1
	} else if m.CumDelta < 0 {
		deltaScore = -1
	}
	depthScore := 0.0
	if m.Depth != nil {
		if m.Depth.Imbalance > 0.05 {
			depthScore = 1
		} else if m.Depth.Imbalance < -0.05 {
			depthScore = -1
		}
	}
	score := moveScore*0.35 + deltaScore*0.4 + depthScore*0.25
	bias := "neutral"
	if score > 0.18 {
		bias = "bullish"
	} else if score < -0.18 {
		bias = "bearish"
	}
	confidence := int(math.Round(52 + math.Abs(score)*38))
	if confidence > 92 {
		confidence = 92
	}
	points := []string{}
	if len(res.Candles) > 0 {
		last := res.Candles[len(res.Candles)-1]
		points = append(points, fmt.Sprintf("Last print %.4f, session range %.4f - %.4f.", last.Close, res.Low, res.High))
	}
	points = append(points, fmt.Sprintf("30-bar delta %+.3f with %.0f%% taker buys; VWAP sits at %.4f.", m.Delta, m.BuyRatio*100, m.VWAP))
	if m.Depth != nil {
		points = append(points, fmt.Sprintf("Book imbalance %+.0f%% (%s side heavier within 200 levels).", m.Depth.Imbalance*100, sideWord(m.Depth.Imbalance)))
	}
	points = append(points, m.Divergence)
	if m.AbsorbSide != "" {
		points = append(points, "POC at "+strconv.FormatFloat(m.POC, 'f', 4, 64)+"; watch for a retest before adding risk.")
	}

	summary := fmt.Sprintf("%s is %s on the session. ", pair, bias)
	switch bias {
	case "bullish":
		summary += "Aggressive buyers are in control and the book leans bid; pullbacks into VWAP are the higher-quality long entries."
	case "bearish":
		summary += "Sellers are pressing and the book leans offered; rallies into VWAP are the cleaner short setups."
	default:
		summary += "Flow is balanced, so treat the range edges as the decision points and wait for a delta expansion before sizing up."
	}
	return marketAI{Bias: bias, Confidence: confidence, Summary: summary, Points: points}
}

func sideWord(v float64) string {
	if v >= 0 {
		return "buyers"
	}
	return "sellers"
}

func maxHigh(candles []marketCandle) float64 {
	v := candles[0].High
	for _, c := range candles {
		if c.High > v {
			v = c.High
		}
	}
	return round(v, 4)
}

func minLow(candles []marketCandle) float64 {
	v := candles[0].Low
	for _, c := range candles {
		if c.Low < v {
			v = c.Low
		}
	}
	return round(v, 4)
}

func round(v float64, places int) float64 {
	p := math.Pow(10, float64(places))
	return math.Round(v*p) / p
}

// simulatedMarket keeps the workspace usable for pairs without a public feed.
func simulatedMarket(pair string, spec pairSpec, reason string) marketResponse {
	now := time.Now().UTC()
	h := fnv.New64a()
	_, _ = h.Write([]byte(pair))
	seed := h.Sum64()
	bucket := now.Unix() / 60
	rnd := func() float64 {
		seed = seed*6364136223846793005 + 1442695040888963407
		return float64((seed>>11)&0xFFFFFFFF) / float64(1<<32)
	}
	base := spec.base
	price := base
	candles := make([]marketCandle, 0, 120)
	start := (bucket - 119) * 60000
	for i := 0; i < 120; i++ {
		drift := (rnd() - 0.5) * base * 0.0012
		open := price
		closeP := open + drift
		high := math.Max(open, closeP) + rnd()*base*0.0006
		low := math.Min(open, closeP) - rnd()*base*0.0006
		vol := base * (0.4 + rnd()*1.6)
		c := marketCandle{T: start + int64(i)*60000, Open: open, High: high, Low: low, Close: closeP, Vol: vol}
		estimateSplit(&c)
		candles = append(candles, c)
		price = closeP
	}
	last := candles[len(candles)-1]
	res := marketResponse{
		Pair:      pair,
		Provider:  "Simulated book",
		Mode:      "simulated",
		Notice:    "No free tick-level order-flow feed is published for this pair, so this view uses a deterministic simulated book. " + reason,
		Price:     round(last.Close, 4),
		ChangePct: pctChange(candles[0].Open, last.Close),
		High:      maxHigh(candles),
		Low:       minLow(candles),
		UpdatedAt: now.Format(time.RFC3339),
		Candles:   candles,
	}
	// Deterministic book depth around the last price.
	res.Metrics = buildMetrics(candles, &marketDepth{BidVol: 120 + rnd()*80, AskVol: 110 + rnd()*80, Imbalance: round(rnd()*0.32-0.16, 3)}, 0, 0, 0, marketLargest{Price: last.Close, Qty: 12 + rnd()*18, Side: sideWord(last.Delta)})
	res.AI = buildAI(pair, res)
	return res
}
