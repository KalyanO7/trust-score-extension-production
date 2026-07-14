const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, x-trust-score-token'
};

const GUARD_HEADER = 'x-trust-score-token';

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...corsHeaders
    }
  });
}

function scoreFromLabel(label) {
  switch (label) {
    case 'value_delivered':
      return 1;
    case 'redirect_to_promo':
      return -1;
    default:
      return 0;
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function buildPlaceholderResult(videoId, reason) {
  return {
    videoId,
    label: 'neutral',
    confidence: 0.2,
    reason,
    evidence: [],
    score: 0,
    trustScore: 0,
    commentCount: 0,
    source: 'placeholder'
  };
}

function classifyComments(comments) {
  const normalizedComments = comments.map((comment) => {
    const text = `${comment.text || comment.content || ''}`.trim();
    const likes = Number(comment.likes || 0);
    const weight = Math.max(1, Math.min(6, Math.floor(likes / 25) + 1));
    return {
      text,
      lower: text.toLowerCase(),
      likes,
      weight
    };
  });

  const valueSignals = ['helped', 'useful', 'clear', 'solved', 'worked', 'explained', 'learned', 'thank', 'great', 'fixed', 'easy', 'practical', 'saved me', 'actually helped', 'made sense', 'awesome', 'good tutorial', 'excellent', 'very helpful', 'best tutorial'];
  const promoSignals = ['course', 'buy', 'paid', 'affiliate', 'discount', 'promo', 'check my', 'join my', 'full course', 'masterclass', 'program', 'product', 'subscribe to my', 'support me', 'patreon', 'buy the course', 'my course'];
  const weakSignals = ['watch', 'video', 'channel', 'thanks', 'nice', 'love this'];

  let valueScore = 0;
  let promoScore = 0;
  let weakScore = 0;

  normalizedComments.forEach((comment) => {
    valueSignals.forEach((signal) => {
      if (comment.lower.includes(signal)) valueScore += comment.weight;
    });

    promoSignals.forEach((signal) => {
      if (comment.lower.includes(signal)) promoScore += comment.weight;
    });

    weakSignals.forEach((signal) => {
      if (comment.lower.includes(signal)) weakScore += comment.weight;
    });
  });

  let label = 'neutral';
  let confidence = 0.5;
  let reason = 'The comment evidence was too mixed to reach a strong conclusion.';
  const signalTotal = valueScore + promoScore;
  const signalGap = Math.abs(valueScore - promoScore);
  const trustScore = Math.round((valueScore - promoScore) / Math.max(1, signalTotal + 2) * 100);

  if (promoScore > valueScore + 2 && promoScore > 4) {
    label = 'redirect_to_promo';
    confidence = clamp(0.58 + (signalGap / Math.max(1, signalTotal + 6)) * 0.3, 0.58, 0.92);
    reason = 'The comments leaned toward promotion, sales pressure, or redirects to paid products.';
  } else if (valueScore > promoScore + 2 && valueScore > 4) {
    label = 'value_delivered';
    confidence = clamp(0.58 + (signalGap / Math.max(1, signalTotal + 6)) * 0.3, 0.58, 0.92);
    reason = 'The comments strongly suggest the video delivered practical value and helped viewers.';
  } else if (valueScore > 0 && promoScore === 0) {
    label = 'value_delivered';
    confidence = clamp(0.56 + (signalTotal / Math.max(1, signalTotal + 10)) * 0.18, 0.56, 0.8);
    reason = 'The comments were mostly positive and practical, with no strong promotional signals.';
  } else if (promoScore > 0 && valueScore === 0) {
    label = 'redirect_to_promo';
    confidence = clamp(0.56 + (signalTotal / Math.max(1, signalTotal + 10)) * 0.18, 0.56, 0.8);
    reason = 'The comments were mostly promotional or sales-oriented.';
  } else if (weakScore > 0 && valueScore === 0 && promoScore === 0) {
    label = 'neutral';
    confidence = clamp(0.5 + (weakScore / Math.max(1, weakScore + 8)) * 0.08, 0.5, 0.65);
    reason = 'The comments were too vague to classify confidently.';
  }

  return {
    label,
    confidence,
    reason,
    evidence: normalizedComments.slice(0, 5).map((comment) => comment.text).filter(Boolean),
    score: trustScore > 0 ? 1 : trustScore < 0 ? -1 : 0,
    trustScore,
    commentCount: normalizedComments.length
  };
}

async function fetchCommentsFromYouTube(videoId, apiKey) {
  if (!apiKey) return [];

  const allComments = [];
  let pageToken = '';

  for (let page = 0; page < 5; page += 1) {
    const endpoint = new URL('https://www.googleapis.com/youtube/v3/commentThreads');
    endpoint.searchParams.set('part', 'snippet,replies');
    endpoint.searchParams.set('videoId', videoId);
    endpoint.searchParams.set('maxResults', '100');
    endpoint.searchParams.set('order', 'relevance');
    endpoint.searchParams.set('textFormat', 'plainText');
    endpoint.searchParams.set('key', apiKey);
    if (pageToken) {
      endpoint.searchParams.set('pageToken', pageToken);
    }

    const response = await fetch(endpoint.toString());
    if (!response.ok) break;

    const data = await response.json();
    const items = data.items || [];
    items.forEach((item) => {
      const topLevel = item.snippet?.topLevelComment?.snippet;
      const text = topLevel?.textOriginal;
      const likes = Number(topLevel?.likeCount || 0);
      if (text) {
        allComments.push({ text, likes });
      }
    });

    if (!data.nextPageToken || allComments.length >= 400) break;
    pageToken = data.nextPageToken;
  }

  return allComments.slice(0, 400);
}

async function classifyWithAnthropic(comments, apiKey) {
  if (!apiKey) return classifyComments(comments);

  const prompt = `You are evaluating YouTube comments for a tutorial-style video.\n\nClassify the overall evidence into exactly one label: value_delivered, redirect_to_promo, or neutral.\n\nUse the comments below.\n\nComments:\n${comments.map((comment) => `- ${comment.text}`).join('\n')}\n\nReturn JSON only with this schema:\n{\n  "label": "value_delivered | redirect_to_promo | neutral",\n  "confidence": 0.0,\n  "reason": "short explanation",\n  "evidence": ["short snippet 1"]\n}`;

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: 'claude-3-haiku-20240307',
      max_tokens: 250,
      messages: [{ role: 'user', content: prompt }]
    })
  });

  if (!response.ok) return classifyComments(comments);

  const data = await response.json();
  const rawText = data?.content?.[0]?.text || '{}';
  try {
    const parsed = JSON.parse(rawText);
    return {
      label: parsed.label || 'neutral',
      confidence: parsed.confidence || 0.5,
      reason: parsed.reason || 'No explanation returned.',
      evidence: parsed.evidence || [],
      score: scoreFromLabel(parsed.label),
      commentCount: comments.length
    };
  } catch (error) {
    return classifyComments(comments);
  }
}

function isAuthorized(request, env) {
  const requiredToken = env.TRUST_SCORE_GUARD_TOKEN || '';
  if (!requiredToken) return true;

  const providedToken = request.headers.get(GUARD_HEADER) || '';
  return providedToken === requiredToken;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return jsonResponse({ ok: true });
    }

    if (!isAuthorized(request, env)) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405);
    }

    let payload = {};
    try {
      payload = await request.json();
    } catch (error) {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    const videoId = payload.videoId || '';
    if (!videoId) {
      return jsonResponse({ error: 'Missing videoId' }, 400);
    }

    const shouldBypassCache = Boolean(payload.bypassCache);
    const cacheKey = `video:${videoId}`;
    if (!shouldBypassCache && env.TRUST_SCORE_CACHE) {
      const cached = await env.TRUST_SCORE_CACHE.get(cacheKey);
      if (cached) {
        try {
          return jsonResponse(JSON.parse(cached));
        } catch (error) {
          // fall through if cache is malformed
        }
      }
    }

    let comments = Array.isArray(payload.comments) ? payload.comments : [];
    let result;

    if (comments.length > 0) {
      result = classifyComments(comments);
    } else {
      const youtubeApiKey = env.YOUTUBE_API_KEY || '';
      const anthropicApiKey = env.ANTHROPIC_API_KEY || '';
      comments = await fetchCommentsFromYouTube(videoId, youtubeApiKey);
      if (comments.length > 0) {
        result = await classifyWithAnthropic(comments, anthropicApiKey);
      } else {
        result = buildPlaceholderResult(
          videoId,
          'No real comments were fetched. Add a YouTube Data API key to get a meaningful score.'
        );
      }
    }

    const finalResult = {
      videoId,
      ...result,
      source: result.source || (comments.length > 0 ? 'worker' : 'placeholder')
    };

    if (!shouldBypassCache && env.TRUST_SCORE_CACHE) {
      await env.TRUST_SCORE_CACHE.put(cacheKey, JSON.stringify(finalResult), { expirationTtl: 86400 });
    }

    return jsonResponse(finalResult);
  }
};
