/**
 * Keeps members out of EmDash's own APIs and admin, and keeps their pages out
 * of shared caches.
 *
 * EmDash's Subscriber role may read every published entry through
 * /_emdash/api/content. With RedeemID, access comes from Shopify tags only, so
 * a member with one level could otherwise read another level's posts there.
 * This middleware runs after EmDash's auth and refuses Subscribers on every
 * /_emdash path except the few public pages need.
 *
 * Site pages for a signed-in visitor, or a visitor with a cart, are private:
 * `Cache-Control: private, no-store` and out of Astro's route cache. The route
 * cache ignores Cache-Control and takes its options from `cache.set()`, which
 * EmDash templates call on every page with the content's cache hint, and it
 * serves a stored page to the next visitor without running any code. EmDash
 * opts editors out, not Subscribers, so without this a member's page (locked
 * text included) could be stored and served to anyone. A later
 * `Astro.cache.set(hint)` turns caching back on, and the route cache reads its
 * options only after the page has rendered, so the opt-out runs after `next()`.
 * Pages that called noRouteCache() or cacheEntry() for a gated entry get the
 * same opt-out, for every visitor.
 *
 * A request that saves access settings (the Access page, an entry's Access
 * panel) purges the pages cacheEntry() and cachePage() let in, by their
 * `redeemid` tag, so they follow the new rules, and the stored copies of
 * files in protected folders.
 *
 * While any folder is protected, file and image responses stay out of the
 * route cache, which EmDash 1.6 otherwise fills with media for a year.
 */

import { defineMiddleware } from "astro:middleware";

import { signInUrl } from "./access.js";
import { arrival } from "./arrivals.js";
import { basePath, withoutBase } from "./base-path.js";
import { readCart } from "./cart.js";
import { keysFromUrl, pathAccess, purgeProtectedFiles, refusal } from "./files.js";
import { keptOut, noRouteCache, purgeRouteCache } from "./route-cache.js";
import { guardSearch, SEARCH_PATH, SUGGEST_PATH } from "./search-guard.js";
import { accessWrites, withSaved } from "./settings.js";
import { AFTER_LOGOUT_COOKIE, readAfterLogout } from "./routes/shared.js";
import { codeConfig, shareConfig, siteConfig } from "./site-config.js";
import { refreshProductOptions } from "./products.js";

/** EmDash's admin manifest, which carries the editor's block fields. */
const MANIFEST_PATH = "/_emdash/api/manifest";

const SUBSCRIBER = 10;

/**
 * Paths signed-in members still need. Everything else under /_emdash is
 * refused, other plugins' routes included: a plugin route that lets the
 * Subscriber role in could hand a member any entry's body. Add one with
 * config `memberPaths` (e.g. "/_emdash/api/plugins/forms/submit").
 */
export const MEMBER_PATHS = [
	"/_emdash/api/auth/redeemid/",
	"/_emdash/api/auth/logout",
	"/_emdash/api/media/file/",
	"/_emdash/api/comments",
];

/** Exact paths members may use: site search (results filtered by the guard) and its title suggestions. */
export const MEMBER_EXACT = [SEARCH_PATH, SUGGEST_PATH];

export function memberMayUse(path: string, extra: string[] = []): boolean {
	if (!path.startsWith("/_emdash")) return true;
	if (MEMBER_EXACT.includes(path)) return true;
	return [...MEMBER_PATHS, ...extra].some((p) => path === p.replace(/\/$/, "") || path.startsWith(p));
}

/**
 * EmDash skips the session on its public file route, so resolve the signed-in
 * user here: the access check needs it.
 */
async function withUser(context: { locals: unknown; session?: { get(k: string): Promise<unknown> } }) {
	const locals = context.locals as { user?: { id: string; role?: number } | null; emdash?: { db?: unknown } | null };
	if (!locals.emdash?.db) {
		// EmDash leaves the database off some public requests: fetch it, so the check can run.
		const { getDb } = await import("emdash/runtime");
		const next = { ...locals, emdash: { ...(locals.emdash ?? {}), db: await getDb() } };
		shareConfig(locals, next);
		return withUser({ ...context, locals: next });
	}
	if (locals.user) return context;
	const sessionUser = (await context.session?.get("user")) as { id?: string } | undefined;
	if (!sessionUser?.id) return context;
	const { createKyselyAdapter } = await import("@emdash-cms/auth/adapters/kysely");
	const user = await createKyselyAdapter(locals.emdash.db as never).getUserById(sessionUser.id);
	if (!user || user.disabled) return context;
	const next = { ...locals, user: { id: user.id, role: user.role, disabled: user.disabled } };
	shareConfig(locals, next);
	return { ...context, locals: next };
}

/** Keep one visitor's response out of every shared cache, the route cache included. */
export function keepPrivate(context: { cache?: { set(options: false): void } }, res: Response): Response {
	context.cache?.set(false);
	try {
		res.headers.set("cache-control", "private, no-store");
		return res;
	} catch {
		// Immutable headers (a redirect made with Response.redirect).
		const out = new Response(res.body, res);
		out.headers.set("cache-control", "private, no-store");
		return out;
	}
}

type Next = Parameters<Parameters<typeof defineMiddleware>[0]>[1];
type Context = Parameters<Parameters<typeof defineMiddleware>[0]>[0];

export const onRequest = defineMiddleware(async (context, next) => {
	const writes = accessWrites();
	const res = await guard(context, next);
	// Files, pages and code that asked to stay out of the route cache (set after the route set its own hint).
	if (keptOut(context.locals)) context.cache?.set(false);
	if (accessWrites() !== writes) {
		await purgeRouteCache(context.cache);
		const db = (context.locals as { emdash?: { db?: unknown } }).emdash?.db;
		if (db) await purgeProtectedFiles(context.cache, db, await withSaved(codeConfig(context.locals), db).catch(() => null));
	}
	return res;
});

async function guard(context: Context, next: Next): Promise<Response> {
	const { locals } = context;
	// Paths are matched without Astro's base: EmDash 1.7 serves its API under it, and Astro answers both spellings.
	const url = withoutBase(context.url);
	const user = (locals as { user?: { role?: number } | null }).user;
	const config = await siteConfig(locals);

	// Protected files: checked for everyone, on every download.
	const keys = config?.files?.length || config?.unavailable ? keysFromUrl(url) : null;
	if (keys) {
		// A stored copy would reach the next reader unchecked (EmDash 1.6 caches media for a year).
		noRouteCache(context);
		let verdict;
		try {
			verdict = await pathAccess(await withUser(context), config, keys);
		} catch (e) {
			// Fail closed: a file we can't check isn't served.
			console.error("[redeemid] file check failed:", (e as Error).message);
			return refusal("denied", signInUrl(context.url.pathname), config);
		}
		if (verdict.protected) {
			if (!verdict.allowed) return refusal(verdict.reason, signInUrl(context.url.pathname), config);
			const res = await next();
			const out = new Response(res.body, res);
			out.headers.set("cache-control", "private, no-store");
			out.headers.set("vary", "Cookie");
			out.headers.set("x-robots-tag", "noindex");
			return out;
		}
	}

	// Back from ending the store session after a refused sign-in.
	if (url.pathname === "/" && !url.searchParams.has("redeemid_notice")) {
		const after = readAfterLogout(context.cookies.get(AFTER_LOGOUT_COOKIE)?.value);
		if (after) {
			const sep = after.returnTo.includes("?") ? "&" : "?";
			const location = `${after.returnTo}${sep}redeemid_notice=${encodeURIComponent(after.code)}`;
			return new Response(null, { status: 302, headers: { location, "cache-control": "private, no-store", "set-cookie": `${AFTER_LOGOUT_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` } });
		}
	}

	if (!url.pathname.startsWith("/_emdash")) {
		// Sent over from the store's own pages, with a discount code or a store sign-in.
		const arrived = await arrival(context, config, user);
		if (arrived) return arrived;
		const own = Boolean(user) || Boolean(await readCart(context.session as never).catch(() => null));
		if (own) return keepPrivate(context, await next());
		const res = await next();
		if (keptOut(locals)) context.cache?.set(false);
		return res;
	}

	// Site search answers visitors and members only with what they may read.
	if (url.pathname === SEARCH_PATH && config && (!user || (user.role ?? 0) <= SUBSCRIBER)) {
		try {
			return await guardSearch(context, url, await next());
		} catch (e) {
			console.error("[redeemid] search check failed:", (e as Error).message);
			return new Response(JSON.stringify({ error: { code: "SEARCH_ERROR", message: "Search failed" } }), { status: 500, headers: { "content-type": "application/json", "cache-control": "private, no-store" } });
		}
	}

	// Staff loading the admin: fill the Product block's catalog picker first.
	if (url.pathname === MANIFEST_PATH && user && (user.role ?? 0) > SUBSCRIBER) {
		const db = (locals as { emdash?: { db?: unknown } }).emdash?.db;
		if (db) await refreshProductOptions(db, config).catch((e) => console.error("[redeemid] product picker:", (e as Error).message));
	}

	if (!user || user.role !== SUBSCRIBER) return next();

	if (memberMayUse(url.pathname, config?.memberPaths)) return next();

	if (url.pathname.startsWith("/_emdash/admin")) {
		return new Response(null, { status: 302, headers: { location: `${basePath()}/`, "cache-control": "private, no-store" } });
	}
	return new Response(JSON.stringify({ error: { code: "FORBIDDEN", message: "Members can't use this API." } }), {
		status: 403,
		headers: { "content-type": "application/json", "cache-control": "private, no-store" },
	});
}
