/** Provider catalog seeded from the integration compatibility matrix (checked 15 Dec 2026). */
export interface ProviderSeed {
  slug: string;
  name: string;
  category: 'vps' | 'cloud' | 'cdn_dns' | 'deployment' | 'database' | 'monitoring' | 'communication' | 'other';
  capabilities: { inventory: boolean; billing: boolean; usage: boolean; metrics: boolean; bandwidth: boolean; pricing: boolean };
  docsUrl: string;
}

const c = (inventory: boolean, billing: boolean, usage: boolean, metrics: boolean, bandwidth: boolean, pricing: boolean) => ({ inventory, billing, usage, metrics, bandwidth, pricing });

export const PROVIDERS: ProviderSeed[] = [
  { slug: 'contabo', name: 'Contabo', category: 'vps', capabilities: c(true, false, false, false, false, false), docsUrl: 'https://api.contabo.com/' },
  { slug: 'hostinger', name: 'Hostinger', category: 'vps', capabilities: c(true, true, false, false, false, true), docsUrl: 'https://docs.hostinger.com/api-reference/overview' },
  { slug: 'hetzner-cloud', name: 'Hetzner Cloud', category: 'vps', capabilities: c(true, false, true, true, true, true), docsUrl: 'https://docs.hetzner.cloud/reference/cloud' },
  { slug: 'hetzner-robot', name: 'Hetzner Robot (dedicated)', category: 'vps', capabilities: c(true, false, false, false, true, false), docsUrl: 'https://robot.hetzner.com/doc/webservice/en.html' },
  { slug: 'digitalocean', name: 'DigitalOcean', category: 'vps', capabilities: c(true, true, true, true, true, false), docsUrl: 'https://docs.digitalocean.com/platform/billing/reference/api/' },
  { slug: 'vultr', name: 'Vultr', category: 'vps', capabilities: c(true, true, true, false, true, false), docsUrl: 'https://www.vultr.com/api/' },
  { slug: 'linode', name: 'Linode (Akamai)', category: 'vps', capabilities: c(true, true, true, true, true, false), docsUrl: 'https://techdocs.akamai.com/linode-api/reference/api' },
  { slug: 'aws', name: 'Amazon Web Services', category: 'cloud', capabilities: c(true, true, true, true, true, true), docsUrl: 'https://aws.amazon.com/aws-cost-management/aws-cost-explorer/pricing/' },
  { slug: 'gcp', name: 'Google Cloud', category: 'cloud', capabilities: c(true, true, true, true, true, true), docsUrl: 'https://docs.cloud.google.com/billing/docs/how-to/export-data-bigquery' },
  { slug: 'azure', name: 'Microsoft Azure', category: 'cloud', capabilities: c(true, true, true, true, true, true), docsUrl: 'https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/manage-automation' },
  { slug: 'cloudflare', name: 'Cloudflare', category: 'cdn_dns', capabilities: c(true, false, true, false, true, false), docsUrl: 'https://developers.cloudflare.com/analytics/graphql-api/' },
  { slug: 'vercel', name: 'Vercel', category: 'deployment', capabilities: c(true, true, true, false, true, false), docsUrl: 'https://vercel.com/docs/rest-api/billing/list-focus-billing-charges' },
  { slug: 'railway', name: 'Railway', category: 'deployment', capabilities: c(true, false, true, true, true, false), docsUrl: 'https://docs.railway.com/reference/public-api' },
  { slug: 'supabase', name: 'Supabase', category: 'database', capabilities: c(true, false, true, true, false, false), docsUrl: 'https://supabase.com/docs/reference/api/introduction' },
  { slug: 'neon', name: 'Neon', category: 'database', capabilities: c(true, false, true, false, true, false), docsUrl: 'https://neon.com/docs/guides/consumption-metrics' },
  { slug: 'mongodb-atlas', name: 'MongoDB Atlas', category: 'database', capabilities: c(true, true, true, true, true, false), docsUrl: 'https://www.mongodb.com/docs/atlas/api/' },
  { slug: 'managed-postgres', name: 'Managed PostgreSQL (other)', category: 'database', capabilities: c(false, false, false, true, false, false), docsUrl: 'https://www.postgresql.org/' },
  { slug: 'prometheus', name: 'Prometheus', category: 'monitoring', capabilities: c(false, false, false, true, true, false), docsUrl: 'https://prometheus.io/docs/prometheus/latest/querying/api/' },
  { slug: 'grafana', name: 'Grafana', category: 'monitoring', capabilities: c(false, false, false, false, false, false), docsUrl: 'https://grafana.com/docs/grafana/latest/developers/http_api/' },
  { slug: 'uptime-kuma', name: 'Uptime Kuma', category: 'monitoring', capabilities: c(false, false, false, true, false, false), docsUrl: 'https://github.com/louislam/uptime-kuma/wiki/Prometheus-Integration' },
  { slug: 'twilio', name: 'Twilio', category: 'communication', capabilities: c(false, true, true, false, false, false), docsUrl: 'https://www.twilio.com/docs/usage/api/usage-record' },
  { slug: 'meta-whatsapp', name: 'Meta WhatsApp Business', category: 'communication', capabilities: c(false, false, true, false, false, true), docsUrl: 'https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing' },
  { slug: 'sendgrid', name: 'SendGrid', category: 'communication', capabilities: c(false, false, true, false, false, false), docsUrl: 'https://www.twilio.com/docs/sendgrid/api-reference' },
  { slug: 'other', name: 'Other (manual)', category: 'other', capabilities: c(false, false, false, false, false, false), docsUrl: '' },
];
