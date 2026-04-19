const domainPattern =
  /^(?:\*\.)?(?=.{1,253}$)(?!-)(?:[a-zA-Z0-9-]{1,63}\.)+[a-zA-Z]{2,63}$/;

export function requireNonEmptyString(value, label) {
  if (!value || !String(value).trim()) {
    throw new Error(`${label} is required.`);
  }

  return String(value).trim();
}

export function normalizeDomain(value, label = "Domain") {
  const normalized = requireNonEmptyString(value, label).toLowerCase();
  if (!domainPattern.test(normalized)) {
    throw new Error(`${label} is not a valid public domain or wildcard domain.`);
  }

  return normalized;
}

export function normalizeDomainList(values) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error("At least one domain is required.");
  }

  return [...new Set(values.map((domain) => normalizeDomain(domain, "Certificate domain")))];
}

export function normalizeNameserverList(value) {
  if (!value) {
    return [];
  }

  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }

  return String(value)
    .split(/[\r\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function normalizeTextList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }

  return String(value ?? "")
    .split(/[\r\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}
