// Snapshot serialization: microstructure metrics plus the Bookmap-style
// liquidity grid. All numbers are JSON-encoded by hand to avoid dependencies.
#include "flow.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <sstream>

namespace of {
namespace {

std::string num(double v, int places = 6) {
  char buf[64];
  std::snprintf(buf, sizeof(buf), "%.*f", places, std::isfinite(v) ? v : 0.0);
  std::string s(buf);
  if (s.find('.') != std::string::npos) {
    while (!s.empty() && s.back() == '0') s.pop_back();
    if (!s.empty() && s.back() == '.') s.pop_back();
  }
  if (s == "-0") s = "0";
  return s;
}

std::string series(const std::vector<std::pair<int64_t, double>>& data) {
  std::ostringstream o;
  o << "[";
  for (size_t i = 0; i < data.size(); i++) {
    if (i) o << ",";
    o << "{\"t\":" << data[i].first << ",\"v\":" << num(data[i].second, 4) << "}";
  }
  o << "]";
  return o.str();
}

double realizedVolBps(const SymbolState& st) {
  if (st.midSamples.size() < 5) return 0;
  std::vector<double> rets;
  for (size_t i = 1; i < st.midSamples.size(); i++) {
    const double a = st.midSamples[i - 1].second, b = st.midSamples[i].second;
    if (a > 0) rets.push_back(std::log(b / a) * 10000.0);
  }
  if (rets.empty()) return 0;
  double mean = 0;
  for (double v : rets) mean += v;
  mean /= rets.size();
  double var = 0;
  for (double v : rets) var += (v - mean) * (v - mean);
  var /= rets.size();
  return std::sqrt(var);
}

}  // namespace

std::string snapshotJson(const std::string& symbol) {
  std::lock_guard<std::mutex> lock(g_mu);
  auto it = g_states.find(symbol);
  std::ostringstream o;
  if (it == g_states.end()) {
    o << "{\"symbol\":\"" << symbol << "\",\"book\":false,\"empty\":true}";
    return o.str();
  }
  SymbolState& st = it->second;
  const bool book = st.hasBook && !st.bids.empty() && !st.asks.empty();
  const double bid = book ? st.bids.begin()->first : 0;
  const double ask = book ? st.asks.begin()->first : 0;
  const double bidQty = book ? st.bids.begin()->second : 0;
  const double askQty = book ? st.asks.begin()->second : 0;
  const double mid = book ? (bid + ask) / 2 : st.prevMid;
  const double micro = book && bidQty + askQty > 0 ? (bid * askQty + ask * bidQty) / (bidQty + askQty) : mid;
  const double spread = book ? ask - bid : 0;
  const double spreadBps = mid > 0 ? spread / mid * 10000.0 : 0;
  const double bidVol = totalBidVol(st);
  const double askVol = totalAskVol(st);
  const double bid5 = topBidVol(st, 5);
  const double ask5 = topAskVol(st, 5);
  const double imbalance = bid5 + ask5 > 0 ? (bid5 - ask5) / (bid5 + ask5) : 0;

  double density = 0;
  if (book) {
    const double band = mid * 0.001;
    for (const auto& kv : st.bids) if (mid - kv.first <= band) density += kv.second;
    for (const auto& kv : st.asks) if (kv.first - mid <= band) density += kv.second;
  }

  const int64_t ts = nowMs();
  const double cancelRate = st.addedQty + st.cancelledQty > 0 ? st.cancelledQty / (st.addedQty + st.cancelledQty) : 0;
  double tradeIntensity = 0;
  while (!st.tradeTimes.empty() && ts - st.tradeTimes.front() > 10000) st.tradeTimes.pop_front();
  if (!st.tradeTimes.empty()) tradeIntensity = static_cast<double>(st.tradeTimes.size()) / 10.0;

  o << "{";
  o << "\"symbol\":\"" << symbol << "\",\"ts\":" << ts << ",\"book\":" << (book ? "true" : "false") << ",";
  o << "\"bestBid\":" << num(bid) << ",\"bestAsk\":" << num(ask) << ",";
  o << "\"mid\":" << num(mid) << ",\"microprice\":" << num(micro) << ",";
  o << "\"spread\":" << num(spread, 8) << ",\"spreadBps\":" << num(spreadBps, 3) << ",";
  o << "\"bidVol\":" << num(bidVol, 4) << ",\"askVol\":" << num(askVol, 4) << ",";
  o << "\"bookDelta\":" << num(bidVol - st.prevBidVol, 4) << ",\"imbalance\":" << num(imbalance, 5) << ",";

  o << "\"metrics\":{\"cancelRate\":" << num(cancelRate, 4)
    << ",\"tradeIntensity\":" << num(tradeIntensity, 3)
    << ",\"volatilityBps\":" << num(realizedVolBps(st), 3)
    << ",\"liquidityDensity\":" << num(density, 3)
    << ",\"ofi\":" << num(st.ofiCum, 4)
    << ",\"absorption\":\"" << st.absorption << "\""
    << ",\"absorbSide\":\"" << st.absorbSide << "\""
    << ",\"tradeCount\":" << st.trades.size() << "},";

  o << "\"spreadStats\":{\"avg\":" << num(st.spreadCount ? st.spreadSum / st.spreadCount : 0, 8)
    << ",\"min\":" << num(st.spreadMin < 1e17 ? st.spreadMin : 0, 8)
    << ",\"max\":" << num(st.spreadMax, 8)
    << ",\"last\":" << num(st.spreadLast, 8) << "},";

  o << "\"depth\":{\"bids\":[";
  int i = 0;
  for (const auto& kv : st.bids) {
    if (i++ >= 18) break;
    if (i > 1) o << ",";
    o << "[" << num(kv.first) << "," << num(kv.second, 4) << "]";
  }
  o << "],\"asks\":[";
  i = 0;
  for (const auto& kv : st.asks) {
    if (i++ >= 18) break;
    if (i > 1) o << ",";
    o << "[" << num(kv.first) << "," << num(kv.second, 4) << "]";
  }
  o << "],\"bidTotal\":" << num(bidVol, 4) << ",\"askTotal\":" << num(askVol, 4)
    << ",\"bidLevels\":" << st.bids.size() << ",\"askLevels\":" << st.asks.size() << "},";

  o << "\"timeSales\":[";
  {
    int n = 0;
    for (auto t = st.trades.rbegin(); t != st.trades.rend() && n < 40; ++t, ++n) {
      if (n) o << ",";
      o << "{\"t\":" << t->ts << ",\"p\":" << num(t->price) << ",\"q\":" << num(t->qty, 5)
        << ",\"s\":\"" << (t->buy ? "buy" : "sell") << "\"}";
    }
  }
  o << "],";

  o << "\"cvd\":" << series(st.cvd) << ",";
  o << "\"bookDeltaSeries\":" << series(st.bookDeltaSeries) << ",";
  o << "\"ofiSeries\":" << series(st.ofiSeries) << ",";

  std::vector<std::pair<double, std::pair<double, double>>> rows(st.profile.begin(), st.profile.end());
  std::sort(rows.begin(), rows.end(), [](const auto& a, const auto& b) { return a.first > b.first; });
  if (rows.size() > 44) {
    size_t best = 0;
    double bestVol = 0;
    for (size_t k = 0; k < rows.size(); k++) {
      const double v = rows[k].second.first + rows[k].second.second;
      if (v > bestVol) { bestVol = v; best = k; }
    }
    size_t start = best > 22 ? best - 22 : 0;
    if (start + 44 > rows.size()) start = rows.size() - 44;
    rows = std::vector<std::pair<double, std::pair<double, double>>>(rows.begin() + start, rows.begin() + start + 44);
  }
  o << "\"volumeProfile\":[";
  for (size_t k = 0; k < rows.size(); k++) {
    if (k) o << ",";
    o << "{\"p\":" << num(rows[k].first) << ",\"v\":" << num(rows[k].second.first + rows[k].second.second, 4) << "}";
  }
  o << "],\"footprint\":[";
  for (size_t k = 0; k < rows.size(); k++) {
    if (k) o << ",";
    const double b = rows[k].second.first, s = rows[k].second.second;
    o << "{\"p\":" << num(rows[k].first) << ",\"b\":" << num(b, 4) << ",\"s\":" << num(s, 4)
      << ",\"d\":" << num(b - s, 4) << "}";
  }
  o << "],";

  o << "\"heatmap\":{\"buckets\":" << kHeatBuckets << ",\"span\":" << num(mid * 0.0025) << ",\"frames\":[";
  for (size_t k = 0; k < st.frames.size(); k++) {
    const auto& f = st.frames[k];
    if (k) o << ",";
    o << "{\"t\":" << f.ts << ",\"m\":" << num(f.mid) << ",\"bid\":[";
    for (size_t j = 0; j < f.bid.size(); j++) {
      if (j) o << ",";
      o << num(f.bid[j], 2);
    }
    o << "],\"ask\":[";
    for (size_t j = 0; j < f.ask.size(); j++) {
      if (j) o << ",";
      o << num(f.ask[j], 2);
    }
    o << "]}";
  }
  o << "]},";

  o << "\"sweeps\":[";
  for (size_t k = 0; k < st.sweeps.size(); k++) {
    if (k) o << ",";
    const auto& s = st.sweeps[k];
    o << "{\"t\":" << s.ts << ",\"bps\":" << num(s.bps, 2) << ",\"price\":" << num(s.price)
      << ",\"side\":\"" << (s.buy ? "buy" : "sell") << "\"}";
  }
  o << "]";
  o << "}";
  return o.str();
}

}  // namespace of
