// URL-only rules for automatically captured recently-closed entries in
// Continue. Deliberately saved records (named/swept/snoozed) never pass
// through these filters. Titles are never inspected.

import { isSearchResultUrl } from './parse.js';

const HIDDEN_SCHEMES = ['about:', 'moz-extension:', 'view-source:', 'data:', 'blob:'];

const SIGNIN_HOSTS = new Set([
  'accounts.google.com',
  'accounts.firefox.com',
  'login.microsoftonline.com',
  'login.live.com',
  'appleid.apple.com'
]);

// Exact path segments, compared lowercase. Long segments such as
// "how-to-sign-in-safely" do not match.
const SIGNIN_SEGMENTS = new Set([
  'login',
  'signin',
  'sign-in',
  'sign_in',
  'logout',
  'signout',
  'sign-out',
  'sign_out',
  'oauth',
  'oauth2'
]);

// Conservative one-off patterns: clear terminal signals only.
const ONE_OFF_SEGMENTS = new Set([
  'unsubscribe',
  'opt-out',
  'verify-email',
  'verify_email',
  'email-verification',
  'email-verify',
  'confirm-email',
  'email-confirmation',
  'order-confirmation',
  'order-confirmed',
  'payment-confirmation',
  'payment-success',
  'checkout-success'
]);

const ONE_OFF_QUERY_KEYS = new Set(['unsubscribe']);

function parse(url) {
  if (typeof url !== 'string' || !url.trim()) return null;
  try {
    return new URL(url.trim());
  } catch {
    return null;
  }
}

export function isBrowserInternalUrl(url) {
  if (typeof url !== 'string') return false;
  const lower = url.trim().toLowerCase();
  if (!lower) return false;
  return HIDDEN_SCHEMES.some((scheme) => lower.startsWith(scheme));
}

export function isLocalOrFileUrl(url) {
  const u = parse(url);
  if (!u) return false;
  if (u.protocol === 'file:') return true;
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  return host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}

export function isSignInUrl(url) {
  if (isLocalOrFileUrl(url)) return false;
  const u = parse(url);
  if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:')) return false;
  if (SIGNIN_HOSTS.has(u.hostname.toLowerCase())) return true;
  const segments = u.pathname.split('/').filter(Boolean).map((s) => s.toLowerCase());
  return segments.some((s) => SIGNIN_SEGMENTS.has(s));
}

export function isOneOffUrl(url) {
  if (isLocalOrFileUrl(url)) return false;
  const u = parse(url);
  if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:')) return false;
  const segments = u.pathname.split('/').filter(Boolean).map((s) => s.toLowerCase());
  if (segments.some((s) => ONE_OFF_SEGMENTS.has(s))) return true;
  for (const key of u.searchParams.keys()) {
    if (ONE_OFF_QUERY_KEYS.has(key.toLowerCase())) return true;
  }
  return false;
}

export function isLowValueClosedUrl(url) {
  if (isBrowserInternalUrl(url)) return true;
  const u = parse(url);
  if (!u) return false; // uncertain/missing URL: keep rather than over-filter
  if (u.protocol === 'file:') return false;
  if (isLocalOrFileUrl(url)) return false;
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (isSearchResultUrl(url)) return true;
  if (isSignInUrl(url)) return true;
  if (isOneOffUrl(url)) return true;
  return false;
}
