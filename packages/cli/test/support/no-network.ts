const CLOSED = "http://127.0.0.1:9";

for (const name of ["HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"]) {
  process.env[name] = CLOSED;
}

for (const name of ["NO_PROXY", "no_proxy"]) {
  process.env[name] = "127.0.0.1,localhost,[::1]";
}
