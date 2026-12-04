// Local-only authenticated proxies. The checked-in TLS key is exclusively a public test fixture.
const http = require('node:http'),
  net = require('node:net');
async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server.address().port;
}
function track(server) {
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  return async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  };
}
async function httpProxy(username = 'user', password = 'secret', tlsOptions) {
  let requests = 0;
  const authFlags = [];
  const auth = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');
  const serve = (req, res) => {
    requests++;
    const received = String(req.headers['proxy-authorization'] || '');
    const decoded = received.startsWith('Basic ')
      ? Buffer.from(received.slice(6), 'base64').toString()
      : '';
    authFlags.push({
      present: !!received,
      usernameOk: decoded.split(':')[0] === username,
      passwordOk: decoded.slice(decoded.indexOf(':') + 1) === password,
    });
    if (req.headers['proxy-authorization'] !== auth) {
      res.writeHead(407);
      res.end();
      return;
    }
    const url = new URL(req.url),
      headers = { ...req.headers };
    delete headers['proxy-authorization'];
    const upstream = http.request(url, { method: req.method, headers }, (response) => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstream.on('error', () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  };
  const server = tlsOptions
    ? require('node:https').createServer(tlsOptions, serve)
    : http.createServer(serve);
  server.on('connect', (request, socket, head) => {
    requests++;
    if (request.headers['proxy-authorization'] !== auth) {
      socket.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
      return;
    }
    const [host, port] = request.url.split(':');
    const upstream = net.connect(Number(port), host, () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
    socket.on('close', () => upstream.destroy());
  });
  const close = track(server),
    port = await listen(server);
  return {
    url: `${tlsOptions ? 'https' : 'http'}://127.0.0.1:${port}`,
    get requests() {
      return requests;
    },
    authFlags,
    close,
  };
}
async function socksProxy(username = 'user', password = 'secret') {
  let requests = 0;
  const server = net.createServer((socket) => {
    let buffer = Buffer.alloc(0),
      state = 'greeting';
    socket.on('error', () => {});
    const receive = (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (true) {
        if (state === 'greeting') {
          if (buffer.length < 2 || buffer.length < 2 + buffer[1]) return;
          buffer = buffer.subarray(2 + buffer[1]);
          socket.write(Buffer.from([5, 2]));
          state = 'auth';
        } else if (state === 'auth') {
          if (buffer.length < 2 || buffer.length < 3 + buffer[1]) return;
          const n = buffer[1],
            m = buffer[2 + n];
          if (buffer.length < 3 + n + m) return;
          const user = buffer.subarray(2, 2 + n).toString(),
            pass = buffer.subarray(3 + n, 3 + n + m).toString();
          buffer = buffer.subarray(3 + n + m);
          if (user !== username || pass !== password) {
            socket.end(Buffer.from([1, 1]));
            return;
          }
          socket.write(Buffer.from([1, 0]));
          state = 'request';
        } else if (state === 'request') {
          if (buffer.length < 5) return;
          const kind = buffer[3],
            length = kind === 1 ? 4 : kind === 3 ? buffer[4] : -1,
            start = kind === 3 ? 5 : 4;
          if (length < 0) {
            socket.destroy();
            return;
          }
          if (buffer.length < start + length + 2) return;
          requests++;
          const host =
              kind === 1
                ? [...buffer.subarray(start, start + length)].join('.')
                : buffer.subarray(start, start + length).toString(),
            port = buffer.readUInt16BE(start + length),
            remaining = buffer.subarray(start + length + 2);
          socket.removeListener('data', receive);
          const upstream = net.connect(port, host, () => {
            socket.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]));
            if (remaining.length) upstream.write(remaining);
            upstream.pipe(socket);
            socket.pipe(upstream);
          });
          upstream.on('error', () => socket.destroy());
          socket.on('close', () => upstream.destroy());
          return;
        }
      }
    };
    socket.on('data', receive);
  });
  const close = track(server),
    port = await listen(server);
  return {
    url: `socks5h://127.0.0.1:${port}`,
    get requests() {
      return requests;
    },
    close,
  };
}
module.exports = { httpProxy, socksProxy, listen, track };
