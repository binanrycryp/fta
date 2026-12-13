// Order book: snapshot diffing, best-level tracking, book delta, OFI,
// sweeps, absorption and the Bookmap-style liquidity frames.
#include "flow.h"

#include <algorithm>
#include <cmath>

namespace of {

double totalBidVol(const SymbolState& st) {
  double v = 0;
  for (const auto& kv : st.bids) v += kv.second;
  return v;
}

double totalAskVol(const SymbolState& st) {
  double v = 0;
  for (const auto& kv : st.asks) v += kv.second;
  return v;
}

double topBidVol(const SymbolState& st, int levels) {
  double v = 0;
  int i = 0;
  for (const auto& kv : st.bids) {
    if (i++ >= levels) break;
    v += kv.second;
  }
  return v;
}

double topAskVol(const SymbolState& st, int levels) {
  double v = 0;
  int i = 0;
  for (const auto& kv : st.asks) {
    if (i++ >= levels) break;
    v += kv.second;
  }
  return v;
}

void applyBook(SymbolState& st, const std::vector<Level>& bids, const std::vector<Level>& asks) {
  if (bids.empty() || asks.empty()) return;

  std::map<double, double, std::greater<double>> nextBids;
  std::map<double, double> nextAsks;
  for (const auto& l : bids) nextBids[l.price] = l.qty;
  for (const auto& l : asks) nextAsks[l.price] = l.qty;

  // Quote-level churn -> cancel rate / book delta.
  double added = 0, cancelled = 0;
  for (const auto& kv : nextBids) {
    auto it = st.bids.find(kv.first);
    if (it == st.bids.end()) added += kv.second;
    else if (kv.second > it->second) added += kv.second - it->second;
    else cancelled += it->second - kv.second;
  }
  for (const auto& kv : st.bids) {
    if (nextBids.find(kv.first) == nextBids.end()) cancelled += kv.second;
  }
  for (const auto& kv : nextAsks) {
    auto it = st.asks.find(kv.first);
    if (it == st.asks.end()) added += kv.second;
    else if (kv.second > it->second) added += kv.second - it->second;
    else cancelled += it->second - kv.second;
  }
  for (const auto& kv : st.asks) {
    if (nextAsks.find(kv.first) == nextAsks.end()) cancelled += kv.second;
  }
  st.addedQty += added;
  st.cancelledQty += cancelled;
  if (st.addedQty + st.cancelledQty > 4e6) {
    st.addedQty *= 0.5;
    st.cancelledQty *= 0.5;
  }

  const double prevBidVol = totalBidVol(st);
  const double prevAskVol = totalAskVol(st);

  st.bids.swap(nextBids);
  st.asks.swap(nextAsks);
  st.hasBook = true;

  if (st.bids.empty() || st.asks.empty()) return;
  const double bid = st.bids.begin()->first;
  const double ask = st.asks.begin()->first;
  const double bidQty = st.bids.begin()->second;
  const double askQty = st.asks.begin()->second;
  const int64_t ts = nowMs();

  if (st.prevMid > 0 && bid > 0 && ask > 0) {
    // OFI (Cont et al.) from best-level size changes.
    double eBid = 0, eAsk = 0;
    if (bid >= st.prevBid) eBid += bidQty;
    if (bid <= st.prevBid) eBid -= st.prevBidQty;
    if (ask <= st.prevAsk) eAsk += askQty;
    if (ask >= st.prevAsk) eAsk -= st.prevAskQty;
    st.ofiCum += eBid - eAsk;
    pushSeries(st.ofiSeries, ts, st.ofiCum, 160);

    const double bidVol = totalBidVol(st);
    const double askVol = totalAskVol(st);
    pushSeries(st.bookDeltaSeries, ts, (bidVol - prevBidVol) - (askVol - prevAskVol), 160);

    // Liquidity sweep: mid travels >= 8 bps quickly.
    const double moveBps = (bid - st.prevBid) / st.prevMid * 10000.0;
    if (std::fabs(moveBps) >= 8 && ts - st.prevSnapTs < 2500) {
      st.sweeps.push_front(Sweep{ts, std::round(moveBps * 100) / 100, bid, moveBps > 0});
      if (st.sweeps.size() > 10) st.sweeps.pop_back();
    }

    // Absorption: aggressive volume with almost no price progress.
    if (!st.trades.empty() && ts - st.lastAbsorbTs > 1500) {
      double vol = 0, delta = 0;
      for (const auto& t : st.trades) {
        if (ts - t.ts <= 4000) {
          vol += t.qty;
          delta += t.buy ? t.qty : -t.qty;
        }
      }
      const double drift = std::fabs((bid - st.prevMid) / st.prevMid * 10000.0);
      if (vol > 0 && drift < 2.5) {
        st.absorption = delta >= 0
            ? "Aggressive buying is being absorbed by passive offers"
            : "Aggressive selling is being absorbed by passive bids";
        st.absorbSide = delta >= 0 ? "buyers" : "sellers";
        st.lastAbsorbTs = ts;
      }
    }
  }

  st.prevBid = bid;
  st.prevAsk = ask;
  st.prevBidQty = bidQty;
  st.prevAskQty = askQty;
  st.prevSnapTs = ts;

  const double mid = (bid + ask) / 2.0;
  st.prevMid = mid;
  st.lastBid = bid;
  st.lastAsk = ask;

  st.prevBidVol = totalBidVol(st);
  st.prevAskVol = totalAskVol(st);

  const double spread = ask - bid;
  st.spreadLast = spread;
  st.spreadSum += spread;
  st.spreadCount++;
  st.spreadMin = std::min(st.spreadMin, spread);
  st.spreadMax = std::max(st.spreadMax, spread);

  st.midSamples.emplace_back(ts, mid);
  while (!st.midSamples.empty() && ts - st.midSamples.front().first > 60000) st.midSamples.pop_front();

  // Bookmap frame: fixed price grid, captured a few times per second.
  if (ts - st.lastFrameTs >= 650) {
    st.lastFrameTs = ts;
    const double span = mid * 0.0025;
    Frame f;
    f.ts = ts;
    f.mid = mid;
    f.bid.assign(kHeatBuckets, 0.0);
    f.ask.assign(kHeatBuckets, 0.0);
    auto bucketIndex = [&](double price) {
      const int idx = static_cast<int>((price - (mid - span)) / (2 * span) * kHeatBuckets);
      return std::max(0, std::min(kHeatBuckets - 1, idx));
    };
    for (const auto& kv : st.bids) {
      if (std::fabs(kv.first - mid) <= span) f.bid[bucketIndex(kv.first)] += kv.second;
    }
    for (const auto& kv : st.asks) {
      if (std::fabs(kv.first - mid) <= span) f.ask[bucketIndex(kv.first)] += kv.second;
    }
    st.frames.push_back(std::move(f));
    if (static_cast<int>(st.frames.size()) > kHeatFrames) st.frames.pop_front();
  }
}

}  // namespace of
