import http from 'node:http';
http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<!doctype html><title>Local Target ${req.url}</title><h1>local ${req.url}</h1>`);
}).listen(8791, '127.0.0.1', () => console.log('listening 8791'));
