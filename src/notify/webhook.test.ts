import http from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { postSlackWebhook } from './webhook.js';

// Spins up a real localhost server for each test — avoids mocking internals.
function makeServer(): { url: string; received: Array<{ method: string; body: string }>; close: () => Promise<void> } {
  const received: Array<{ method: string; body: string }> = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      received.push({ method: req.method ?? '', body });
      res.end('ok');
    });
  });

  return {
    received,
    url: '',  // set after listen
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    // @ts-expect-error — we attach url after listen
    _server: server,
  };
}

describe('postSlackWebhook', () => {
  let srv: ReturnType<typeof makeServer>;
  let url: string;

  beforeEach(async () => {
    srv = makeServer();
    // @ts-expect-error
    await new Promise<void>((r) => srv._server.listen(0, r));
    // @ts-expect-error
    const port = (srv._server.address() as { port: number }).port;
    url = `http://localhost:${port}`;
  });

  afterEach(async () => {
    await srv.close();
  });

  it('sends a POST with JSON body containing the text', async () => {
    await postSlackWebhook(url, 'hello world');
    expect(srv.received).toHaveLength(1);
    expect(srv.received[0].method).toBe('POST');
    expect(JSON.parse(srv.received[0].body)).toEqual({ text: 'hello world' });
  });

  it('can fire multiple sequential requests without hanging', async () => {
    await postSlackWebhook(url, 'msg one');
    await postSlackWebhook(url, 'msg two');
    expect(srv.received).toHaveLength(2);
    expect(JSON.parse(srv.received[0].body).text).toBe('msg one');
    expect(JSON.parse(srv.received[1].body).text).toBe('msg two');
  });

  it('propagates network-level errors when server is unreachable', async () => {
    await expect(postSlackWebhook('http://localhost:1', 'msg')).rejects.toThrow();
  });
});
