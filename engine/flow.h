// Shared types and module contracts for the order-flow engine.
#pragma once

#include <cstdint>
#include <deque>
#include <map>
#include <mutex>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

namespace of {

constexpr int kHeatBuckets = 48;      // Bookmap-style price rows
constexpr int kHeatFrames = 90;       // time columns kept in memory
constexpr int kMaxProfileBuckets = 4000;

struct Trade {
  int64_t ts = 0;
  double price = 0;
  double qty = 0;
  bool buy = true;
};

struct Level {
  double price = 0;
  double qty = 0;
};

struct Frame {
  int64_t ts = 0;
  double mid = 0;
  std::vector<double> bid;
  std::vector<double> ask;
};

struct Sweep {
  int64_t ts = 0;
  double bps = 0;
  double price = 0;
  bool buy = true;
};

struct SymbolState {
  std::map<double, double, std::greater<double>> bids;
  std::map<double, double> asks;
  bool hasBook = false;

  double prevBid = 0, prevAsk = 0, prevBidQty = 0, prevAskQty = 0;
  double prevBidVol = 0, prevAskVol = 0, prevMid = 0;
  int64_t prevSnapTs = 0;
  double lastBid = 0, lastAsk = 0;

  double addedQty = 0, cancelledQty = 0;
  int64_t spreadCount = 0;
  double spreadSum = 0, spreadMin = 1e18, spreadMax = 0, spreadLast = 0;

  std::deque<Trade> trades;
  std::map<int64_t, double> cvdBuckets;  // second -> signed volume
  std::vector<std::pair<int64_t, double>> cvd;
  std::vector<std::pair<int64_t, double>> bookDeltaSeries;
  std::vector<std::pair<int64_t, double>> ofiSeries;
  double ofiCum = 0;

  std::map<double, std::pair<double, double>> profile;  // price -> (buy, sell)
  double bucketStep = 0;
  std::deque<Frame> frames;
  int64_t lastFrameTs = 0;

  std::deque<Sweep> sweeps;
  std::deque<std::pair<int64_t, double>> midSamples;
  int64_t lastTradeTs = 0;
  int64_t lastAbsorbTs = 0;
  std::string absorption;
  std::string absorbSide;

  std::deque<double> tradeTimes;  // ms timestamps for intensity
};

extern std::mutex g_mu;
extern std::unordered_map<std::string, SymbolState> g_states;

SymbolState& stateFor(const std::string& symbol);
int64_t nowMs();
void pushSeries(std::vector<std::pair<int64_t, double>>& series, int64_t ts, double value, size_t cap = 240);

// book.cpp
double totalBidVol(const SymbolState& st);
double totalAskVol(const SymbolState& st);
double topBidVol(const SymbolState& st, int levels);
double topAskVol(const SymbolState& st, int levels);
void applyBook(SymbolState& st, const std::vector<Level>& bids, const std::vector<Level>& asks);

// analytics.cpp
double bucketPrice(SymbolState& st, double price);
void ingestTrade(SymbolState& st, const Trade& t);
void recomputeCvd(SymbolState& st);

// engine.cpp
void ingestText(const std::string& body);
std::string snapshotJson(const std::string& symbol);

// server.cpp
int runServer(int port);

}  // namespace of
