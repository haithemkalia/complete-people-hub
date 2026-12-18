// Mini-routeur compatible avec les gestionnaires Express du serveur d'origine (req, res, next).
type Handler = (req: CrmRequest, res: CrmResponse, next: () => void) => unknown;
type Route = { method: string; pattern: RegExp; keys: string[]; handlers: Handler[] };

export type CrmRequest = {
  method: string;
  path: string;
  originalUrl: string;
  params: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
  headers: Record<string, string>;
  user?: unknown;
};

export class CrmResponse {
  statusCode = 200;
  headers = new Headers();
  req: CrmRequest;
  private done: (response: Response) => void;
  finished = false;

  constructor(req: CrmRequest, done: (response: Response) => void) {
    this.req = req;
    this.done = done;
  }
  status(code: number): this {
    this.statusCode = code;
    return this;
  }
  set(name: string, value: string): this {
    this.headers.set(name, value);
    return this;
  }
  setHeader(name: string, value: string): this {
    return this.set(name, value);
  }
  type(value: string): this {
    const map: Record<string, string> = {
      "application/json": "application/json; charset=utf-8",
      "application/javascript": "application/javascript; charset=utf-8",
      "text/plain": "text/plain; charset=utf-8",
    };
    this.headers.set("Content-Type", map[value] ?? value);
    return this;
  }
  private finish(body: BodyInit | null): void {
    if (this.finished) return;
    this.finished = true;
    if (!this.headers.has("Cache-Control")) this.headers.set("Cache-Control", "no-store");
    this.done(new Response(body, { status: this.statusCode, headers: this.headers }));
  }
  json(value: unknown): this {
    if (!this.headers.has("Content-Type")) this.headers.set("Content-Type", "application/json; charset=utf-8");
    this.finish(JSON.stringify(value));
    return this;
  }
  send(value: string): this {
    if (!this.headers.has("Content-Type")) this.headers.set("Content-Type", "text/html; charset=utf-8");
    this.finish(value);
    return this;
  }
  end(): this {
    this.finish(null);
    return this;
  }
  redirect(location: string): this {
    this.statusCode = 302;
    this.headers.set("Location", location);
    this.finish(null);
    return this;
  }
}

function compile(path: string): { pattern: RegExp; keys: string[] } {
  const keys: string[] = [];
  const source = path
    .split("/")
    .map((part) => {
      if (part.startsWith(":")) {
        keys.push(part.slice(1));
        return "([^/]+)";
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  return { pattern: new RegExp(`^${source}/?$`), keys };
}

export class CrmApp {
  private routes: Route[] = [];

  private add(method: string, path: string | string[], handlers: Handler[]): void {
    for (const item of Array.isArray(path) ? path : [path]) {
      const { pattern, keys } = compile(item);
      this.routes.push({ method, pattern, keys, handlers });
    }
  }
  get(path: string | string[], ...handlers: Handler[]): void {
    this.add("GET", path, handlers);
  }
  post(path: string | string[], ...handlers: Handler[]): void {
    this.add("POST", path, handlers);
  }
  put(path: string | string[], ...handlers: Handler[]): void {
    this.add("PUT", path, handlers);
  }
  delete(path: string | string[], ...handlers: Handler[]): void {
    this.add("DELETE", path, handlers);
  }

  async handle(request: Request): Promise<Response | null> {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const lookup = method === "HEAD" ? "GET" : method;
    let path = url.pathname;
    try {
      path = decodeURI(url.pathname);
    } catch {
      /* chemin laissé tel quel */
    }
    for (const route of this.routes) {
      if (route.method !== lookup) continue;
      const match = route.pattern.exec(url.pathname);
      if (!match) continue;
      const params: Record<string, string> = {};
      route.keys.forEach((key, i) => {
        const raw = match[i + 1] ?? "";
        try {
          params[key] = decodeURIComponent(raw);
        } catch {
          params[key] = raw;
        }
      });
      const query: Record<string, string> = {};
      url.searchParams.forEach((value, key) => {
        if (!(key in query)) query[key] = value;
      });
      const headers: Record<string, string> = {};
      request.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });
      let body: unknown = {};
      if (method !== "GET" && method !== "HEAD") {
        const text = await request.text();
        if (text) {
          try {
            body = JSON.parse(text);
          } catch {
            return Response.json({ error: "invalid_json" }, { status: 400 });
          }
        }
      }
      const req: CrmRequest = { method, path, originalUrl: url.pathname + url.search, params, query, body, headers };
      return new Promise<Response>((resolve) => {
        const res = new CrmResponse(req, resolve);
        const fail = (error: unknown) => {
          console.error("crm route", method, path, error instanceof Error ? error.message : error);
          if (!res.finished) res.status(500).json({ error: "internal_error" });
        };
        const step = (i: number) => {
          const handler = route.handlers[i];
          if (!handler) {
            if (!res.finished) res.status(404).json({ error: "not_found", path });
            return;
          }
          try {
            Promise.resolve(handler(req, res, () => step(i + 1))).catch(fail);
          } catch (error) {
            fail(error);
          }
        };
        step(0);
      });
    }
    return null;
  }
}
