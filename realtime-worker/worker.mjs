const METER_ENDPOINT = "https://api.zhihuifangdong.net/core/device/deviceIndexMoreMixedTwo";

function numericValue(value) {
    if (typeof value === "string" && value.trim()) value = Number(value);
    return Number.isFinite(value) ? value : null;
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (url.pathname !== "/api/realtime") return new Response(null, { status: 404 });

        const origin = request.headers.get("Origin");
        if (!origin || origin !== env.DASHBOARD_ORIGIN) return new Response(null, { status: 403 });

        const headers = {
            "Access-Control-Allow-Origin": origin,
            "Cache-Control": "no-store",
            "Vary": "Origin",
        };
        const json = (body, status = 200) => Response.json(body, { status, headers });
        if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);

        const devices = env.METER_IDS?.split(",").map((id) => id.trim());
        if (!devices?.length || !devices.every((id) => /^\d+$/.test(id))) {
            return json({ error: "meter_config_missing" }, 503);
        }
        const slot = url.searchParams.get("device");
        const meterId = /^[1-9]\d*$/.test(slot || "") ? devices[Number(slot) - 1] : undefined;
        if (!meterId) return json({ error: "unknown_device" }, 400);

        const upstream = new URL(METER_ENDPOINT);
        upstream.searchParams.set("keywords", meterId);
        upstream.searchParams.set("type", "METER");

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);
        try {
            const response = await fetch(upstream, {
                headers: { "Accept": "application/json", "User-Agent": "Mozilla/5.0" },
                redirect: "error",
                signal: controller.signal,
            });
            if (!response.ok) return json({ error: "upstream_http_error" }, 502);
            const payload = await response.json();
            const item = payload?.data?.pmeterDetailFormList?.[0];
            if (!payload?.success || !item || !item.gmtResidualElectricity
                || numericValue(item.residualElectricity) === null || numericValue(item.electricEnergy) === null) {
                return json({ error: "upstream_missing_reading" }, 502);
            }

            return json({
                residual: numericValue(item.residualElectricity),
                used: numericValue(item.electricEnergy),
                voltage: numericValue(item.voltage),
                current: numericValue(item.electricity),
                power: numericValue(item.capacity),
                reportedAt: item.gmtResidualElectricity,
            });
        } catch {
            return controller.signal.aborted
                ? json({ error: "upstream_timeout" }, 504)
                : json({ error: "upstream_unavailable" }, 502);
        } finally {
            clearTimeout(timeout);
        }
    },
};
