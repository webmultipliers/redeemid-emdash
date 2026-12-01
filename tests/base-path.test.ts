import { describe, expect, it } from "vitest";

import { stripBase, withoutBase } from "../src/base-path.js";

describe("Astro base", () => {
	it("takes the base off, encoded or not, and leaves other paths alone", () => {
		expect(stripBase("/_emdash/api/content", "")).toBe("/_emdash/api/content");
		expect(stripBase("/blog/_emdash/api/content", "/blog")).toBe("/_emdash/api/content");
		expect(stripBase("/blog", "/blog")).toBe("/");
		expect(stripBase("/_emdash/api/content", "/blog")).toBe("/_emdash/api/content");
		expect(stripBase("/blogs/_emdash", "/blog")).toBe("/blogs/_emdash");
		expect(stripBase("/%C3%BCber/_emdash/api/search", "/über")).toBe("/_emdash/api/search");
		expect(stripBase("/bl%6Fg/_emdash/api/content", "/blog")).toBe("/_emdash/api/content");
		expect(stripBase("/%E0/_emdash", "/blog")).toBe("/%E0/_emdash");
	});

	it("keeps the query on a URL", () => {
		const url = withoutBase(new URL("https://site.test/blog/_image?href=%2Fblog%2Fx"), "/blog");
		expect(url.pathname).toBe("/_image");
		expect(url.searchParams.get("href")).toBe("/blog/x");
	});
});
