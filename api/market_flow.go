package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

// Bridge to the C++ order-flow engine. The gateway owns the HTTPS/JSON edge
// (Binance/Yahoo) and posts compact text snapshots; the engine keeps books,
// footprints, heatmaps and microstructure math in memory.

func orderflowURL() string {
	if v := strings.TrimSpace(os.Getenv("ORDERFLOW_URL")); v != "" {
		return strings.TrimRight(v, "/")
	}
	return "http://127.0.0.1:8790"
}

func (s *Server) flowRequest(ctx context.Context, method, path string, body io.Reader) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, method, orderflowURL()+path, body)
	if err != nil {
		return nil, err
	}
	if body != nil {
		req.Header.Set("content-type", "text/plain")
	}
	client := &http.Client{Timeout: 2500 * time.Millisecond}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("orderflow responded %d", resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 8<<20))
}

type flowTrade struct {
	price float64
	qty   float64
	buy   bool
	ts    int64
}

func (s *Server) feedOrderFlow(ctx context.Context, pair string, bids, asks [][2]string, trades []flowTrade) error {
	var b strings.Builder
	b.WriteString("S ")
	b.WriteString(pair)
	b.WriteString("\n")
	for i, lvl := range bids {
		if i >= 250 {
			break
		}
		fmt.Fprintf(&b, "B %s %s\n", lvl[0], lvl[1])
	}
	for i, lvl := range asks {
		if i >= 250 {
			break
		}
		fmt.Fprintf(&b, "A %s %s\n", lvl[0], lvl[1])
	}
	for i, tr := range trades {
		if i >= 800 {
			break
		}
		side := 0
		if tr.buy {
			side = 1
		}
		fmt.Fprintf(&b, "T %d %.10f %.10f %d\n", tr.ts, tr.price, tr.qty, side)
	}
	b.WriteString("E\n")
	_, err := s.flowRequest(ctx, http.MethodPost, "/ingest", strings.NewReader(b.String()))
	return err
}

// feedCandles lets the engine build CVD/footprint/volume-profile for venues
// that only publish OHLCV. Trades are synthetic but volume-accurate.
func (s *Server) feedCandles(ctx context.Context, pair string, candles []marketCandle) error {
	var b strings.Builder
	b.WriteString("S ")
	b.WriteString(pair)
	b.WriteString("\n")
	for _, c := range candles {
		ts := c.T
		if c.Buy > 0 {
			fmt.Fprintf(&b, "T %d %.10f %.10f 1\n", ts, c.Close, c.Buy)
		}
		if c.Sell > 0 {
			fmt.Fprintf(&b, "T %d %.10f %.10f 0\n", ts+1, c.Close, c.Sell)
		}
	}
	b.WriteString("E\n")
	_, err := s.flowRequest(ctx, http.MethodPost, "/ingest", strings.NewReader(b.String()))
	return err
}

func (s *Server) fetchFlowSnapshot(ctx context.Context, pair string) (json.RawMessage, string) {
	body, err := s.flowRequest(ctx, http.MethodGet, "/snapshot?symbol="+pair, nil)
	if err != nil {
		return nil, "offline"
	}
	if !json.Valid(body) {
		return nil, "offline"
	}
	return json.RawMessage(bytes.TrimSpace(body)), "cpp"
}
