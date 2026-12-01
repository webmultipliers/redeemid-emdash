/**
 * Astro's `base`. EmDash 1.7 serves its admin and API under it (a site at
 * `/blog` answers `/blog/_emdash/api/content`), and Astro answers the same
 * routes without it too. The guard compares paths without the base, so both
 * spellings get the same checks.
 */

const TRAILING_SLASH = /\/$/;

/** Astro's base without its trailing slash: `""` at the root, `"/blog"` under a base. */
export function basePath(): string {
	// Written out in full so Vite replaces it; undefined where a module loads outside Vite.
	return (import.meta.env?.BASE_URL ?? "/").replace(TRAILING_SLASH, "");
}

function decode(segment: string): string | undefined {
	try {
		return decodeURIComponent(segment);
	} catch {
		return undefined;
	}
}

/**
 * `pathname` without the base. Astro serves a base such as `/über` at its
 * percent-encoded form, so leading segments are compared decoded. A pathname
 * that doesn't start with the base comes back unchanged.
 */
export function stripBase(pathname: string, base = basePath()): string {
	if (!base) return pathname;
	if (pathname === base) return "/";
	if (pathname.startsWith(`${base}/`)) return pathname.slice(base.length);
	if (!pathname.startsWith("/")) return pathname;
	const want = base.slice(1).split("/");
	const have = pathname.slice(1).split("/");
	if (have.length <= want.length) return pathname;
	for (const [i, segment] of want.entries()) {
		const got = decode(have[i] ?? "");
		if (got === undefined || got !== (decode(segment) ?? segment)) return pathname;
	}
	return `/${have.slice(want.length).join("/")}`;
}

/** A copy of `url` whose pathname has no base, for matching against base-free paths. */
export function withoutBase(url: URL, base = basePath()): URL {
	const path = stripBase(url.pathname, base);
	if (path === url.pathname) return url;
	const out = new URL(url.href);
	out.pathname = path;
	return out;
}
