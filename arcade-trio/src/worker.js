const GAMES = Object.freeze([
  {
    id: "tetris",
    title: "Tetris",
    route: "/play/tetris",
    genre: "Puzzle",
    summary: "Stack for score in Marathon, or race to 40 lines in Sprint."
  },
  {
    id: "alien-shooter",
    title: "Alien Shooter",
    route: "/play/alien-shooter",
    genre: "Action",
    summary: "Chain kills through escalating alien waves, charge the Nova, dodge diving hunters, and bring down the Mothership."
  },
  {
    id: "chess",
    title: "Chess",
    route: "/play/chess",
    genre: "Strategy",
    summary: "Classic 8×8 chess with full ruleset, castling, en passant, promotion, four AI levels, and a local 2-player mode."
  },
  {
    id: "tidewall",
    title: "Tidewall",
    route: "/play/tidewall",
    genre: "Runner",
    summary: "Run the sea wall ahead of the tide: change lanes, take the corners, jump, slide, and gather glass floats."
  },
  {
    id: "glide-hockey",
    title: "Glide Hockey",
    route: "/play/glide-hockey",
    genre: "Sports",
    summary: "Air hockey to seven against three AI levels or a friend, where long rallies make the next goal count double."
  },
  {
    id: "signwright",
    title: "Signwright",
    route: "/play/signwright",
    genre: "Puzzle",
    summary: "Push neon signs around to rewrite the rules of the room across ten levels."
  },
  {
    id: "quarter-turn",
    title: "Quarter Turn",
    route: "/play/quarter-turn",
    genre: "Puzzle",
    summary: "Turn impossible buildings until their paths join up, and light every lamp on the way to the door."
  }
]);

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin"
};

function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

function jsonResponse(payload, status = 200, method = "GET", extraHeaders = {}) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...SECURITY_HEADERS,
    ...extraHeaders
  });
  return new Response(method === "HEAD" ? null : JSON.stringify(payload), {
    status,
    headers
  });
}

function methodNotAllowed(method, allow = "GET, HEAD", isApi = false) {
  const headers = {
    Allow: allow,
    ...SECURITY_HEADERS
  };
  if (isApi) {
    return jsonResponse({ error: "Method Not Allowed" }, 405, method, { Allow: allow });
  }
  return new Response(method === "HEAD" ? null : "Method Not Allowed", {
    status: 405,
    headers: {
      ...headers,
      "Content-Type": "text/plain; charset=utf-8"
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();
    const isReadMethod = method === "GET" || method === "HEAD";

    // API routes
    if (pathname === "/api/health") {
      if (!isReadMethod) {
        return methodNotAllowed(method, "GET, HEAD", true);
      }
      return jsonResponse(
        {
          ok: true,
          service: "arcade-trio",
          games: GAMES.map((g) => g.id),
          timestamp: new Date().toISOString()
        },
        200,
        method
      );
    }

    if (pathname === "/api/games") {
      if (!isReadMethod) {
        return methodNotAllowed(method, "GET, HEAD", true);
      }
      return jsonResponse(GAMES, 200, method);
    }

    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return jsonResponse({ error: "Not Found" }, 404, method);
    }

    // Non-API routes only allow GET/HEAD
    if (!isReadMethod) {
      return methodNotAllowed(method, "GET, HEAD", false);
    }

    // The client router recognizes the hub and the game routes.
    // Do not answer broken asset URLs (or unrelated paths) with HTML and a 200.
    const isAppRoute = pathname === "/" || pathname === "/play" ||
      pathname === "/play/" || GAMES.some(({ route }) =>
        pathname === route || pathname === route + "/"
      );
    if (!isAppRoute) {
      return new Response(method === "HEAD" ? null : "Not Found", {
        status: 404,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          ...SECURITY_HEADERS
        }
      });
    }

    // SPA fallback to index.html via static assets binding
    const indexRequest = new Request(new URL("/index.html", request.url), {
      method: "GET",
      headers: request.headers
    });

    if (!env?.ASSETS?.fetch) {
      return new Response(method === "HEAD" ? null : "Assets binding unavailable", {
        status: 500,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          ...SECURITY_HEADERS
        }
      });
    }

    const assetResponse = await env.ASSETS.fetch(indexRequest);
    const wrapped = withSecurityHeaders(assetResponse);
    if (method === "HEAD") {
      return new Response(null, {
        status: wrapped.status,
        statusText: wrapped.statusText,
        headers: wrapped.headers
      });
    }
    return wrapped;
  }
};
