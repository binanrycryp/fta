// Engine core: globals, line-protocol ingest and shared helpers.
#include "flow.h"

#include <chrono>
#include <sstream>

namespace of {

std::mutex g_mu;
std::unordered_map<std::string, SymbolState> g_states;

int64_t nowMs() {
  return std::chrono::duration_cast<std::chrono::milliseconds>(
             std::chrono::system_clock::now().time_since_epoch())
      .count();
}

SymbolState& stateFor(const std::string& symbol) { return g_states[symbol]; }

void pushSeries(std::vector<std::pair<int64_t, double>>& series, int64_t ts, double value, size_t cap) {
  if (!series.empty() && series.back().first == ts) {
    series.back().second = value;
  } else {
    series.emplace_back(ts, value);
  }
  if (series.size() > cap) series.erase(series.begin(), series.begin() + (series.size() - cap));
}

void ingestText(const std::string& body) {
  std::istringstream in(body);
  std::string line;
  std::string symbol;
  std::vector<Level> bids, asks;
  std::vector<Trade> trades;
  bool touchedBook = false;

  while (std::getline(in, line)) {
    if (line.empty()) continue;
    std::istringstream ls(line);
    char kind = 0;
    ls >> kind;
    if (kind == 'S') {
      ls >> symbol;
    } else if (kind == 'B' || kind == 'A') {
      double price = 0, qty = 0;
      if (ls >> price >> qty && qty > 0) {
        (kind == 'B' ? bids : asks).push_back(Level{price, qty});
        touchedBook = true;
      }
    } else if (kind == 'T') {
      Trade t;
      int buy = 1;
      if (ls >> t.ts >> t.price >> t.qty >> buy) {
        t.buy = buy != 0;
        trades.push_back(t);
      }
    }
  }
  if (symbol.empty()) return;

  std::lock_guard<std::mutex> lock(g_mu);
  SymbolState& st = stateFor(symbol);
  if (touchedBook) applyBook(st, bids, asks);
  for (const auto& t : trades) ingestTrade(st, t);
  if (!trades.empty()) recomputeCvd(st);
}

}  // namespace of
