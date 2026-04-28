import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { URL } from 'node:url';

export async function postSlackWebhook(url: string, text: string): Promise<void> {
  const body = JSON.stringify({ text });
  const parsed = new URL(url);
  const requester = parsed.protocol === 'https:' ? httpsRequest : httpRequest;

  await new Promise<void>((resolve, reject) => {
    const req = requester(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? '443' : '80'),
        path: parsed.pathname + parsed.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          Connection: 'close',
        },
      },
      (res) => {
        // Resolve as soon as the response arrives — we don't need the body.
        // Destroy the socket immediately to prevent keep-alive lingering.
        res.destroy();
        resolve();
      },
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}
