// Minimal blocking HTTP/1.1 server (Windows winsock / POSIX sockets).
#include "flow.h"

#ifdef _WIN32
#define NOMINMAX
#define _CRT_SECURE_NO_WARNINGS
#define WIN32_LEAN_AND_MEAN
#include <winsock2.h>
#include <ws2tcpip.h>
#pragma comment(lib, "ws2_32.lib")
using sock_t = SOCKET;
#define CLOSE_SOCK closesocket
#else
#include <arpa/inet.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>
using sock_t = int;
#define CLOSE_SOCK close
#define INVALID_SOCKET -1
#endif

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <sstream>
#include <string>
#include <thread>

namespace of {
namespace {

std::string handleRequest(const std::string& method, const std::string& path, const std::string& body) {
  if (method == "POST" && path.rfind("/ingest", 0) == 0) {
    ingestText(body);
    return "{\"ok\":true}";
  }
  if (path.rfind("/snapshot", 0) == 0) {
    std::string symbol;
    const size_t q = path.find("symbol=");
    if (q != std::string::npos) {
      symbol = path.substr(q + 7);
      const size_t amp = symbol.find('&');
      if (amp != std::string::npos) symbol = symbol.substr(0, amp);
    }
    if (symbol.empty()) return "{\"error\":\"symbol required\"}";
    return snapshotJson(symbol);
  }
  if (path.rfind("/healthz", 0) == 0) {
    return "{\"ok\":true,\"service\":\"orderflow-engine\"}";
  }
  return "{\"error\":\"not found\"}";
}

void sendAll(sock_t fd, const std::string& data) {
  size_t sent = 0;
  while (sent < data.size()) {
    const int n = send(fd, data.data() + sent, static_cast<int>(data.size() - sent), 0);
    if (n <= 0) return;
    sent += static_cast<size_t>(n);
  }
}

void serveConn(sock_t fd) {
  std::string req;
  char buf[8192];
  size_t headerEnd = std::string::npos;
  while (headerEnd == std::string::npos) {
    const int n = recv(fd, buf, sizeof(buf), 0);
    if (n <= 0) {
      CLOSE_SOCK(fd);
      return;
    }
    req.append(buf, static_cast<size_t>(n));
    headerEnd = req.find("\r\n\r\n");
    if (req.size() > (8u << 20)) break;
  }
  const std::string head = req.substr(0, headerEnd == std::string::npos ? req.size() : headerEnd);
  std::string body = headerEnd == std::string::npos ? "" : req.substr(headerEnd + 4);

  size_t contentLength = 0;
  size_t cl = head.find("Content-Length:");
  if (cl == std::string::npos) cl = head.find("content-length:");
  if (cl != std::string::npos) contentLength = std::strtoul(head.c_str() + cl + 15, nullptr, 10);
  while (body.size() < contentLength) {
    const int n = recv(fd, buf, sizeof(buf), 0);
    if (n <= 0) break;
    body.append(buf, static_cast<size_t>(n));
  }

  std::istringstream hs(head);
  std::string method, path;
  hs >> method >> path;

  std::string payload;
  try {
    payload = handleRequest(method, path, body);
  } catch (const std::exception& e) {
    payload = std::string("{\"error\":\"") + e.what() + "\"}";
  }

  std::ostringstream resp;
  resp << "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
       << "Content-Length: " << payload.size() << "\r\n"
       << "Access-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n"
       << payload;
  sendAll(fd, resp.str());
  CLOSE_SOCK(fd);
}

}  // namespace

int runServer(int port) {
#ifdef _WIN32
  WSADATA wsa;
  if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) {
    std::fprintf(stderr, "WSAStartup failed\n");
    return 1;
  }
#endif
  sock_t server = socket(AF_INET, SOCK_STREAM, 0);
  if (server == INVALID_SOCKET) {
    std::fprintf(stderr, "socket() failed\n");
    return 1;
  }
  int one = 1;
  setsockopt(server, SOL_SOCKET, SO_REUSEADDR, reinterpret_cast<const char*>(&one), sizeof(one));

  sockaddr_in addr{};
  addr.sin_family = AF_INET;
  addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  addr.sin_port = htons(static_cast<unsigned short>(port));
  if (bind(server, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0) {
    std::fprintf(stderr, "bind(%d) failed\n", port);
    return 1;
  }
  if (listen(server, 32) != 0) {
    std::fprintf(stderr, "listen failed\n");
    return 1;
  }
  std::printf("orderflow engine listening on 127.0.0.1:%d\n", port);
  std::fflush(stdout);

  for (;;) {
    sock_t fd = accept(server, nullptr, nullptr);
    if (fd == INVALID_SOCKET) continue;
    std::thread(serveConn, fd).detach();
  }
  return 0;
}

}  // namespace of
