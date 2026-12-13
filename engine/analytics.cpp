// Trade tape analytics: CVD buckets, footprint/volume-profile aggregation and
// trade-intensity samples.
#include "flow.h"

#include <algorithm>
#include <cmath>

namespace of {

double bucketPrice(SymbolState& st, double price) {
  if (st.bucketStep <= 0) {
    const double raw = std::max(price * 0.0002, 1e-8);
    st.bucketStep = std::pow(10.0, std::floor(std::log10(raw)));
  }
  return std::floor(price / st.bucketStep) * st.bucketStep;
}

void recomputeCvd(SymbolState& st) {
  st.cvd.clear();
  double run = 0;
  for (const auto& kv : st.cvdBuckets) {
    run += kv.second;
    st.cvd.emplace_back(kv.first, run);
  }
  if (st.cvd.size() > 300) st.cvd.erase(st.cvd.begin(), st.cvd.begin() + (st.cvd.size() - 300));
}

void ingestTrade(SymbolState& st, const Trade& t) {
  if (t.ts <= 0 || t.qty <= 0 || t.price <= 0) return;
  if (t.ts <= st.lastTradeTs) return;  // dedupe replayed aggTrades
  st.lastTradeTs = t.ts;

  st.trades.push_back(t);
  while (st.trades.size() > 2500) st.trades.pop_front();

  const int64_t sec = t.ts / 1000;
  st.cvdBuckets[sec] += (t.buy ? t.qty : -t.qty);
  if (st.cvdBuckets.size() > 400) {
    for (auto it = st.cvdBuckets.begin(); it != st.cvdBuckets.end() && st.cvdBuckets.size() > 320;) {
      it = st.cvdBuckets.erase(it);
    }
  }

  auto& bucket = st.profile[bucketPrice(st, t.price)];
  if (t.buy) bucket.first += t.qty;
  else bucket.second += t.qty;
  if (st.profile.size() > kMaxProfileBuckets) {
    for (auto it = st.profile.begin(); it != st.profile.end() && st.profile.size() > 3000;) {
      it = st.profile.erase(it);
    }
  }

  st.tradeTimes.push_back(t.ts);
  while (!st.tradeTimes.empty() && t.ts - st.tradeTimes.front() > 10000) st.tradeTimes.pop_front();
}

}  // namespace of
