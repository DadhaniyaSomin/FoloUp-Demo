import { createClientComponentClient } from "@supabase/auth-helpers-nextjs";

// Chrome extensions (e.g. frame_ant) override window.fetch and break requests.
// This XHR-based polyfill bypasses the override since extensions rarely touch XHR.
function xhrFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  return new Promise((resolve, reject) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
        ? input.toString()
        : (input as Request).url;

    const method =
      init.method || (input instanceof Request ? input.method : "GET");

    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.responseType = "text";

    const headers: Record<string, string> =
      init.headers instanceof Headers
        ? Object.fromEntries((init.headers as Headers).entries())
        : Array.isArray(init.headers)
        ? Object.fromEntries(init.headers as [string, string][])
        : (init.headers as Record<string, string>) || {};

    Object.entries(headers).forEach(([key, value]) =>
      xhr.setRequestHeader(key, value),
    );

    xhr.onload = () => {
      const responseHeaders = new Headers();
      xhr
        .getAllResponseHeaders()
        .split("\r\n")
        .forEach((line) => {
          const idx = line.indexOf(": ");
          if (idx > 0) {
            responseHeaders.set(line.slice(0, idx), line.slice(idx + 2));
          }
        });

      const nullBodyStatuses = new Set([101, 204, 205, 304]);
      const body = nullBodyStatuses.has(xhr.status) ? null : xhr.responseText;

      resolve(
        new Response(body, {
          status: xhr.status,
          statusText: xhr.statusText,
          headers: responseHeaders,
        }),
      );
    };

    xhr.onerror = () => reject(new TypeError("Network request failed"));
    xhr.ontimeout = () => reject(new TypeError("Network request timed out"));

    xhr.send((init.body as any) ?? null);
  });
}

const customFetch =
  typeof window !== "undefined"
    ? (xhrFetch as unknown as typeof fetch)
    : undefined;

export const supabase = createClientComponentClient({
  options: {
    global: {
      fetch: customFetch,
    },
  },
});
