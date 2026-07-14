var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};
function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      ...corsHeaders
    }
  });
}
__name(jsonResponse, "jsonResponse");
function scoreFromLabel(label) {
  switch (label) {
    case "value_delivered":
      return 1;
    case "redirect_to_promo":
      return -1;
    default:
      return 0;
  }
}
__name(scoreFromLabel, "scoreFromLabel");
function classifyComments(comments) {
  const combinedText = comments.map((comment) => `${comment.text || comment.content || ""}`).join(" ").toLowerCase();
  const valueSignals = ["helped", "useful", "clear", "solved", "worked", "explained", "learned", "thank", "great", "fixed", "easy", "practical", "saved me", "actually helped"];
  const promoSignals = ["course", "buy", "paid", "affiliate", "discount", "promo", "check my", "join my", "full course", "masterclass", "program", "product"];
  let valueScore = 0;
  let promoScore = 0;
  valueSignals.forEach((signal) => {
    if (combinedText.includes(signal)) valueScore += 1;
  });
  promoSignals.forEach((signal) => {
    if (combinedText.includes(signal)) promoScore += 1;
  });
  let label = "neutral";
  let confidence = 0.5;
  let reason = "The comment evidence was too mixed to reach a strong conclusion.";
  if (promoScore > valueScore && promoScore > 0) {
    label = "redirect_to_promo";
    confidence = 0.8;
    reason = "The comments leaned toward sales pressure or promotion rather than useful tutorial value.";
  } else if (valueScore > promoScore && valueScore > 0) {
    label = "value_delivered";
    confidence = 0.8;
    reason = "The comments strongly suggest the video delivered practical value.";
  }
  return {
    label,
    confidence,
    reason,
    evidence: comments.slice(0, 3).map((comment) => (comment.text || comment.content || "").trim()),
    score: scoreFromLabel(label),
    commentCount: comments.length
  };
}
__name(classifyComments, "classifyComments");
async function fetchCommentsFromYouTube(videoId, apiKey) {
  if (!apiKey) return [];
  const endpoint = `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet,replies&videoId=${encodeURIComponent(videoId)}&maxResults=10&order=relevance&key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(endpoint);
  if (!response.ok) return [];
  const data = await response.json();
  return (data.items || []).map((item) => item.snippet?.topLevelComment?.snippet?.textOriginal).filter(Boolean).slice(0, 10).map((text) => ({ text }));
}
__name(fetchCommentsFromYouTube, "fetchCommentsFromYouTube");
async function classifyWithAnthropic(comments, apiKey) {
  if (!apiKey) return classifyComments(comments);
  const prompt = `You are evaluating YouTube comments for a tutorial-style video.

Classify the overall evidence into exactly one label: value_delivered, redirect_to_promo, or neutral.

Use the comments below.

Comments:
${comments.map((comment) => `- ${comment.text}`).join("\n")}

Return JSON only with this schema:
{
  "label": "value_delivered | redirect_to_promo | neutral",
  "confidence": 0.0,
  "reason": "short explanation",
  "evidence": ["short snippet 1"]
}`;
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model: "claude-3-haiku-20240307",
      max_tokens: 250,
      messages: [{ role: "user", content: prompt }]
    })
  });
  if (!response.ok) return classifyComments(comments);
  const data = await response.json();
  const rawText = data?.content?.[0]?.text || "{}";
  try {
    const parsed = JSON.parse(rawText);
    return {
      label: parsed.label || "neutral",
      confidence: parsed.confidence || 0.5,
      reason: parsed.reason || "No explanation returned.",
      evidence: parsed.evidence || [],
      score: scoreFromLabel(parsed.label),
      commentCount: comments.length
    };
  } catch (error) {
    return classifyComments(comments);
  }
}
__name(classifyWithAnthropic, "classifyWithAnthropic");
var worker_default = {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return jsonResponse({ ok: true });
    }
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }
    let payload = {};
    try {
      payload = await request.json();
    } catch (error) {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }
    const videoId = payload.videoId || "";
    if (!videoId) {
      return jsonResponse({ error: "Missing videoId" }, 400);
    }
    const cacheKey = `video:${videoId}`;
    if (env.TRUST_SCORE_CACHE) {
      const cached = await env.TRUST_SCORE_CACHE.get(cacheKey);
      if (cached) {
        try {
          return jsonResponse(JSON.parse(cached));
        } catch (error) {
        }
      }
    }
    let comments = Array.isArray(payload.comments) ? payload.comments : [];
    let result;
    if (comments.length > 0) {
      result = classifyComments(comments);
    } else {
      const youtubeApiKey = env.YOUTUBE_API_KEY || "";
      const anthropicApiKey = env.ANTHROPIC_API_KEY || "";
      comments = await fetchCommentsFromYouTube(videoId, youtubeApiKey);
      result = comments.length > 0 ? await classifyWithAnthropic(comments, anthropicApiKey) : classifyComments([
        { text: "The video was useful and helped me solve my problem." },
        { text: "I was redirected to a course after a short intro." }
      ]);
    }
    const finalResult = {
      videoId,
      ...result,
      source: comments.length > 0 ? "worker" : "fallback"
    };
    if (env.TRUST_SCORE_CACHE) {
      await env.TRUST_SCORE_CACHE.put(cacheKey, JSON.stringify(finalResult), { expirationTtl: 86400 });
    }
    return jsonResponse(finalResult);
  }
};
export {
  worker_default as default
};
//# sourceMappingURL=worker.js.map
