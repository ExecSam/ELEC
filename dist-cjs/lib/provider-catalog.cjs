const commonProviderCatalog = [
  {
    code: "cloudflare",
    name: "Cloudflare",
    recommended: true,
    tokenUrl: "https://developers.cloudflare.com/fundamentals/api/get-started/create-token/",
    docsUrl: "https://developers.cloudflare.com/fundamentals/api/reference/permissions/",
    tokenLabel: "Create Cloudflare API token",
    fields: [
      { name: "CF_DNS_API_TOKEN", label: "DNS API Token", secret: true, required: true },
      { name: "CF_ZONE_API_TOKEN", label: "Zone API Token", secret: true, required: false }
    ],
    notes: "Use a token with Zone DNS Edit and Zone Read on the domain you want to manage.",
    plainEnglish: "Best option for Cloudflare-managed zones. Usually you only need one API token."
  },
  {
    code: "route53",
    name: "Amazon Route 53",
    tokenUrl: "https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html",
    docsUrl: "https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/IAMRoute53.html",
    tokenLabel: "Create AWS access keys",
    fields: [
      { name: "AWS_ACCESS_KEY_ID", label: "Access Key ID", secret: false, required: false },
      { name: "AWS_SECRET_ACCESS_KEY", label: "Secret Access Key", secret: true, required: false },
      { name: "AWS_REGION", label: "Region", secret: false, required: false },
      { name: "AWS_HOSTED_ZONE_ID", label: "Hosted Zone ID", secret: false, required: false },
      { name: "AWS_PROFILE", label: "AWS Profile", secret: false, required: false }
    ],
    notes: "Use IAM credentials with permission to change Route 53 DNS records.",
    plainEnglish: "Use this if your DNS is hosted in AWS Route 53. Access keys or an AWS profile both work."
  },
  {
    code: "digitalocean",
    name: "DigitalOcean",
    tokenUrl: "https://docs.digitalocean.com/reference/api/create-personal-access-token/",
    tokenLabel: "Create DigitalOcean token",
    fields: [{ name: "DO_AUTH_TOKEN", label: "API Token", secret: true, required: true }],
    notes: "Create a personal access token with DNS update capability.",
    plainEnglish: "Use a DigitalOcean personal access token for zones hosted in DO DNS."
  },
  {
    code: "porkbun",
    name: "Porkbun",
    tokenUrl: "https://kb.porkbun.com/article/190-getting-started-with-the-porkbun-api",
    docsUrl: "https://porkbun.com/api/json/v3/documentation",
    tokenLabel: "Create Porkbun API keys",
    fields: [
      { name: "PORKBUN_API_KEY", label: "API Key", secret: false, required: true },
      { name: "PORKBUN_SECRET_API_KEY", label: "Secret API Key", secret: true, required: true }
    ],
    notes: "Enable API access on each Porkbun domain after creating the key pair.",
    plainEnglish: "Good for Porkbun-managed DNS. You need both the API key and the secret key."
  },
  {
    code: "namecheap",
    name: "Namecheap",
    tokenUrl: "https://www.namecheap.com/support/api/intro/",
    docsUrl: "https://www.namecheap.com/support/api/global-parameters/",
    tokenLabel: "Enable Namecheap API access",
    fields: [
      { name: "NAMECHEAP_API_USER", label: "API User", secret: false, required: true },
      { name: "NAMECHEAP_API_KEY", label: "API Key", secret: true, required: true }
    ],
    notes: "Namecheap production API access has account requirements and requires IP allow-listing.",
    plainEnglish: "Use this only if your domain is on Namecheap and API access is already enabled for your account."
  },
  {
    code: "rfc2136",
    name: "RFC2136 / Internal DNS",
    fields: [
      { name: "DNSUPDATE_NAMESERVER", label: "Nameserver", secret: false, required: true },
      { name: "DNSUPDATE_TSIG_KEY", label: "TSIG Key Name", secret: false, required: false },
      { name: "DNSUPDATE_TSIG_ALGORITHM", label: "TSIG Algorithm", secret: false, required: false },
      { name: "DNSUPDATE_TSIG_SECRET", label: "TSIG Secret", secret: true, required: false }
    ],
    notes: "Useful for self-hosted authoritative DNS where you control RFC2136 updates.",
    plainEnglish: "Advanced option for internal or self-hosted DNS servers rather than public DNS providers."
  },
  {
    code: "manual",
    name: "Manual DNS",
    fields: [],
    notes: "Manual DNS is useful for testing, but it is not one-click automation.",
    plainEnglish: "Only use this if you want to create TXT records yourself each time."
  }
];

function findProviderTemplate(code) {
  return commonProviderCatalog.find((provider) => provider.code === code) ?? null;
}

module.exports = { commonProviderCatalog, findProviderTemplate };
