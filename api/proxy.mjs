/**
 * Vercel Serverless Function: API Proxy ke Google Apps Script Web App
 * Menyembunyikan GAS_WEBAPP_URL, menangani CORS, dan mengikuti redirect 302 Google.
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function setCorsHeaders(res) {
  Object.entries(CORS_HEADERS).forEach(([key, value]) => {
    res.setHeader(key, value);
  });
}

export default async function handler(req, res) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const gasUrl = process.env.GAS_WEBAPP_URL;
  if (!gasUrl) {
    return res.status(500).json({
      status: 'error',
      message: 'Environment variable GAS_WEBAPP_URL belum dikonfigurasi di Vercel.',
    });
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({
      status: 'error',
      message: `Method ${req.method} tidak didukung. Gunakan GET atau POST.`,
    });
  }

  try {
    let targetUrl = gasUrl;
    const fetchOptions = {
      method: req.method,
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
    };

    if (req.method === 'GET') {
      const urlObj = new URL(gasUrl);
      if (req.query && typeof req.query === 'object') {
        Object.entries(req.query).forEach(([key, val]) => {
          if (val !== undefined && val !== null) {
            urlObj.searchParams.set(key, Array.isArray(val) ? val[0] : String(val));
          }
        });
      }
      targetUrl = urlObj.toString();
    } else {
      const bodyPayload =
        typeof req.body === 'string'
          ? req.body
          : JSON.stringify(req.body ?? {});
      fetchOptions.body = bodyPayload;
    }

    const upstreamRes = await fetch(targetUrl, fetchOptions);
    const rawText = await upstreamRes.text();

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return res.status(502).json({
        status: 'error',
        message: 'Response dari Google Apps Script bukan JSON valid.',
        httpStatus: upstreamRes.status,
        detail: rawText.slice(0, 300),
      });
    }

    if (!upstreamRes.ok) {
      return res.status(upstreamRes.status).json({
        status: 'error',
        message: parsed?.message || `Upstream GAS mengembalikan status ${upstreamRes.status}.`,
        data: parsed,
      });
    }

    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({
      status: 'error',
      message: err?.message || 'Gagal menghubungi Google Apps Script Web App.',
    });
  }
}
