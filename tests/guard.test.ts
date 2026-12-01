import { describe, expect, it, vi } from "vitest";

vi.mock("astro:middleware", () => ({ defineMiddleware: (f: unknown) => f }));
vi.mock("virtual:emdash/config", () => ({ default: {} }));

import { memberMayUse } from "../src/guard.js";

describe("member guard", () => {
	it("refuses EmDash's content API and admin to members", () => {
		for (const p of ["/_emdash/api/content/posts", "/_emdash/api/search/stats", "/_emdash/api/searchx", "/_emdash/admin", "/_emdash/api/mcp", "/_emdash/api/plugins/other/read", "/_emdash/api/plugins/redeemid/list-levels"]) {
			expect(memberMayUse(p)).toBe(false);
		}
	});

	it("keeps site pages, sign-in, media and extra paths open", () => {
		for (const p of ["/", "/posts/a", "/_emdash/api/search", "/_emdash/api/search/suggest", "/_emdash/api/auth/redeemid/logout", "/_emdash/api/media/file/x.jpg", "/_emdash/api/comments/posts/1"]) {
			expect(memberMayUse(p)).toBe(true);
		}
		expect(memberMayUse("/_emdash/api/sections", ["/_emdash/api/sections"])).toBe(true);
		expect(memberMayUse("/_emdash/api/plugins/forms/submit", ["/_emdash/api/plugins/forms/"])).toBe(true);
		expect(memberMayUse("/_emdash/api/contentx")).toBe(false);
	});
});

describe("private pages", () => {
	function page(opts: { user?: object | null; cart?: object | null; path?: string }) {
		const calls: unknown[] = [];
		const session = { get: async (k: string) => (k === "redeemid:cart" ? (opts.cart ?? undefined) : undefined), set() {} };
		const context = {
			url: new URL(`https://site.test${opts.path ?? "/posts/a"}`),
			locals: { user: opts.user ?? null, emdash: { config: {} } },
			session,
			cache: { set: (o: unknown) => calls.push(o) },
		};
		return { context, calls };
	}
	// The page sets its cache hint while it renders, after the middleware starts.
	const render = (ctx: { cache: { set(o: unknown): void } }) => async () => {
		ctx.cache.set({ maxAge: 300, tags: ["posts"] });
		return new Response("<p>body</p>", { headers: { "content-type": "text/html" } });
	};

	it("a signed-in visitor's page is private and leaves the route cache after it renders", async () => {
		const { onRequest } = await import("../src/guard.js");
		const { context, calls } = page({ user: { id: "u1", role: 10 } });
		const res = (await (onRequest as unknown as (c: unknown, n: () => Promise<Response>) => Promise<Response>)(context, render(context))) as Response;
		expect(res.headers.get("cache-control")).toBe("private, no-store");
		expect(calls.at(-1)).toBe(false);
	});

	it("a visitor with a cart is private too", async () => {
		const { onRequest } = await import("../src/guard.js");
		const { context, calls } = page({ cart: { id: "gid://shopify/Cart/1", checkoutUrl: "x", count: 2 } });
		const res = (await (onRequest as unknown as (c: unknown, n: () => Promise<Response>) => Promise<Response>)(context, render(context))) as Response;
		expect(res.headers.get("cache-control")).toBe("private, no-store");
		expect(calls.at(-1)).toBe(false);
	});

	it("an anonymous visitor's page keeps its cache hint", async () => {
		const { onRequest } = await import("../src/guard.js");
		const { context, calls } = page({});
		const res = (await (onRequest as unknown as (c: unknown, n: () => Promise<Response>) => Promise<Response>)(context, render(context))) as Response;
		expect(res.headers.get("cache-control")).toBeNull();
		expect(calls).not.toContain(false);
	});

	it("works on a redirect's immutable headers", async () => {
		const { keepPrivate } = await import("../src/guard.js");
		const out = keepPrivate({}, Response.redirect("https://site.test/", 302));
		expect(out.status).toBe(302);
		expect(out.headers.get("cache-control")).toBe("private, no-store");
	});
});

describe("media and the route cache", () => {
	// Any Kysely chain: every call returns the chain, and no row is found.
	const db: unknown = new Proxy(() => {}, {
		get: (_t, p) => (p === "then" ? undefined : p === "executeTakeFirst" ? async () => undefined : p === "execute" ? async () => [] : db),
		apply: () => db,
	});
	function request(path: string, files: boolean) {
		const calls: unknown[] = [];
		const config = { authProviders: [{ id: "redeemid", config: { shop: "x.myshopify.com", ...(files ? { files: [{ folder: "Gold", levels: ["gold"] }] } : {}) } }] };
		const context = {
			url: new URL(`https://site.test${path}`),
			locals: { user: null, emdash: { config, db } },
			session: { get: async () => undefined, set() {} },
			cookies: { get: () => undefined },
			cache: { set: (o: unknown) => calls.push(o) },
		};
		// EmDash 1.6's file and image routes store media in the route cache for a year.
		const route = async () => {
			context.cache.set({ maxAge: 31_536_000, tags: ["emdash:media:abc.png"] });
			return new Response("bytes", { headers: { "content-type": "image/png" } });
		};
		return { context, calls, route };
	}
	const run = async (path: string, files: boolean) => {
		const { onRequest } = await import("../src/guard.js");
		const { context, calls, route } = request(path, files);
		const res = await (onRequest as unknown as (c: unknown, n: () => Promise<Response>) => Promise<Response>)(context, route);
		return { res, calls };
	};

	it("keeps files out of the route cache while a folder is protected", async () => {
		for (const path of ["/_emdash/api/media/file/abc.png", "/_image?href=%2F_emdash%2Fapi%2Fmedia%2Ffile%2Fabc.png&w=200"]) {
			const { res, calls } = await run(path, true);
			expect(res.status).toBe(200);
			expect(calls.at(-1)).toBe(false);
		}
	});

	it("leaves EmDash's media caching alone when no folder is protected", async () => {
		const { calls } = await run("/_emdash/api/media/file/abc.png", false);
		expect(calls.at(-1)).toEqual({ maxAge: 31_536_000, tags: ["emdash:media:abc.png"] });
	});
});

describe("under Astro's base", () => {
	it("refuses members EmDash's API with and without the base", async () => {
		vi.stubEnv("BASE_URL", "/blog/");
		try {
			const { onRequest } = await import("../src/guard.js");
			for (const path of ["/blog/_emdash/api/content/posts", "/_emdash/api/content/posts", "/bl%6Fg/_emdash/api/content/posts"]) {
				const context = {
					url: new URL(`https://site.test${path}`),
					locals: { user: { id: "u1", role: 10 }, emdash: { config: {} } },
					session: { get: async () => undefined, set() {} },
					cache: { set() {} },
				};
				const res = await (onRequest as unknown as (c: unknown, n: () => Promise<Response>) => Promise<Response>)(context, async () => new Response("body"));
				expect(res.status, path).toBe(403);
			}
		} finally {
			vi.unstubAllEnvs();
		}
	});
});
