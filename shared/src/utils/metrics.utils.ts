import type { Application, NextFunction, Request, Response } from 'express';
import client from 'prom-client';

export interface AeroLinkMetricsRegistry {
    registry: client.Registry;
    httpRequestsTotal: client.Counter<'service' | 'method' | 'route' | 'status_code'>;
    httpRequestDurationSeconds: client.Histogram<'service' | 'method' | 'route' | 'status_code'>;
    httpRequestsInFlight: client.Gauge<'service'>;
    domainEventsTotal: client.Counter<'service' | 'channel' | 'event_type' | 'status'>;
}

const REGISTRY_SINGLETON: AeroLinkMetricsRegistry = (() => {
    const registry = new client.Registry();

    client.collectDefaultMetrics({
        register: registry,
        prefix: 'aerolink_nodejs_',
    });

    const httpRequestsTotal = new client.Counter({
        name: 'aerolink_http_requests_total',
        help: 'Total HTTP requests processed by AeroLink services',
        labelNames: ['service', 'method', 'route', 'status_code'] as const,
        registers: [registry],
    });

    const httpRequestDurationSeconds = new client.Histogram({
        name: 'aerolink_http_request_duration_seconds',
        help: 'HTTP request latency distribution in seconds',
        labelNames: ['service', 'method', 'route', 'status_code'] as const,
        buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
        registers: [registry],
    });

    const httpRequestsInFlight = new client.Gauge({
        name: 'aerolink_http_requests_in_flight',
        help: 'Current number of in-flight HTTP requests',
        labelNames: ['service'] as const,
        registers: [registry],
    });

    const domainEventsTotal = new client.Counter({
        name: 'aerolink_domain_events_total',
        help: 'Domain and messaging events processed or emitted across AeroLink services',
        labelNames: ['service', 'channel', 'event_type', 'status'] as const,
        registers: [registry],
    });

    return {
        registry,
        httpRequestsTotal,
        httpRequestDurationSeconds,
        httpRequestsInFlight,
        domainEventsTotal,
    };
})();

let defaultLabelsApplied = false;

function normalizeRouteLabel(req: Request): string {
    if (req.route?.path) {
        const base = req.baseUrl || '';
        return `${base}${String(req.route.path)}` || '/';
    }

    const rawPath = (req.originalUrl || req.path || '/').split('?')[0];
    return rawPath
        .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:uuid')
        .replace(/\/\d+/g, '/:id') || '/';
}

/**
 * Attaches Prometheus HTTP RED telemetry middleware and exposes `GET /metrics`
 * on an Express application instance.
 */
export function setupPrometheusMetrics(app: Application, serviceName: string): void {
    if (!defaultLabelsApplied) {
        REGISTRY_SINGLETON.registry.setDefaultLabels({ service: serviceName });
        defaultLabelsApplied = true;
    }

    app.get('/metrics', async (_req: Request, res: Response) => {
        try {
            res.set('Content-Type', REGISTRY_SINGLETON.registry.contentType);
            res.status(200).send(await REGISTRY_SINGLETON.registry.metrics());
        } catch (err) {
            res.status(500).send(err instanceof Error ? err.message : 'metrics error');
        }
    });

    app.use((req: Request, res: Response, next: NextFunction) => {
        if (req.path === '/metrics') {
            next();
            return;
        }

        const startNs = process.hrtime.bigint();
        REGISTRY_SINGLETON.httpRequestsInFlight.inc({ service: serviceName });

        res.on('finish', () => {
            REGISTRY_SINGLETON.httpRequestsInFlight.dec({ service: serviceName });
            const elapsedSeconds = Number(process.hrtime.bigint() - startNs) / 1e9;
            const labels = {
                service: serviceName,
                method: req.method,
                route: normalizeRouteLabel(req),
                status_code: String(res.statusCode),
            };
            REGISTRY_SINGLETON.httpRequestsTotal.inc(labels);
            REGISTRY_SINGLETON.httpRequestDurationSeconds.observe(labels, elapsedSeconds);
        });

        next();
    });
}

export function recordDomainMetric(
    serviceName: string,
    channel: 'booking' | 'payment' | 'flight' | 'auth' | 'notification' | 'kafka' | 'rabbitmq' | 'gateway',
    eventType: string,
    status: 'success' | 'error' | 'skipped' = 'success'
): void {
    REGISTRY_SINGLETON.domainEventsTotal.inc({
        service: serviceName,
        channel,
        event_type: eventType,
        status,
    });
}

export { client as promClient, REGISTRY_SINGLETON as metricsRegistry };
