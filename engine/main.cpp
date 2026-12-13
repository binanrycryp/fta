// Entry point: orderflow.exe [port]
#include "flow.h"

#include <cstdlib>

int main(int argc, char** argv) {
  int port = 8790;
  if (argc > 1) port = std::atoi(argv[1]);
  if (const char* env = std::getenv("ORDERFLOW_PORT")) port = std::atoi(env);
  if (port <= 0) port = 8790;
  return of::runServer(port);
}
