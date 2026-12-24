import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBrowserInternalUrl, isSignInUrl, isOneOffUrl, isLowValueClosedUrl, isLocalOrFileUrl } from '../src/continue-filter.js';

test('browser and temporary pages are always hidden', () => {
  for (const url of [
    'about:debugging',
    'about:processes',
    'about:preferences#privacy',
    'moz-extension://abc/page.html',
    'view-source:https://example.com',
    'data:text/html,hi',
    'blob:https://example.com/123'
  ]) {
    assert.equal(isBrowserInternalUrl(url), true, url);
    assert.equal(isLowValueClosedUrl(url), true, url);
  }
  assert.equal(isBrowserInternalUrl('https://example.com/about:blank'), false);
});

test('localhost and file pages are always kept', () => {
  for (const url of [
    'http://localhost:3000/login',
    'http://127.0.0.1:8080/unsubscribe',
    'http://[::1]:5173/oauth/callback',
    'file:///Users/me/project/index.html',
    'file:///Users/me/login.html'
  ]) {
    assert.equal(isLocalOrFileUrl(url), true, url);
    assert.equal(isLowValueClosedUrl(url), false, url);
  }
});

test('sign-in hosts and exact path segments are hidden by URL only', () => {
  assert.equal(isSignInUrl('https://accounts.google.com/ServiceLogin?continue=x'), true);
  assert.equal(isSignInUrl('https://accounts.firefox.com/settings'), true);
  assert.equal(isSignInUrl('https://login.microsoftonline.com/common/oauth2'), true);
  assert.equal(isSignInUrl('https://github.com/login?return_to=x'), true);
  assert.equal(isSignInUrl('https://gitlab.com/users/sign_in'), true);
  assert.equal(isSignInUrl('https://example.com/signout'), true);
  assert.equal(isSignInUrl('https://example.com/auth/logout/'), true);
  // Articles and everyday pages stay visible even with sign-in-like words.
  assert.equal(isSignInUrl('https://example.com/blog/how-to-sign-in-safely'), false);
  assert.equal(isSignInUrl('https://example.com/login-help'), false);
  assert.equal(isSignInUrl('https://mail.google.com/mail/u/0/'), false);
  assert.equal(isSignInUrl('https://calendar.google.com/calendar/u/0/r'), false);
  assert.equal(isSignInUrl('https://github.com/user/repo'), false);
  assert.equal(isLowValueClosedUrl('https://example.com/blog/how-to-sign-in-safely'), false);
  // Host/path only: title text is not passed, so titles cannot trigger filtering.
});

test('search results and conservative one-off URLs are hidden', () => {
  assert.equal(isLowValueClosedUrl('https://www.google.com/search?q=firefox'), true);
  assert.equal(isLowValueClosedUrl('https://www.bing.com/search?q=x'), true);
  assert.equal(isLowValueClosedUrl('https://duckduckgo.com/?q=x'), true);
  assert.equal(isLowValueClosedUrl('https://www.youtube.com/results?search_query=x'), true);
  assert.equal(isLowValueClosedUrl('https://search.brave.com/search?q=x'), true);
  assert.equal(isOneOffUrl('https://shop.example.com/order-confirmation/123'), true);
  assert.equal(isOneOffUrl('https://example.com/account/unsubscribe?token=x'), true);
  assert.equal(isOneOffUrl('https://example.com/verify-email'), true);
  assert.equal(isOneOffUrl('https://example.com/articles/unsubscribe-is-hard'), false);
  assert.equal(isOneOffUrl('https://example.com/order-history'), false);
  assert.equal(isLowValueClosedUrl('https://example.com/article'), false);
});

test('unknown or malformed URLs are kept rather than hidden', () => {
  assert.equal(isLowValueClosedUrl(''), false);
  assert.equal(isLowValueClosedUrl(undefined), false);
  assert.equal(isLowValueClosedUrl('not a url'), false);
  assert.equal(isLowValueClosedUrl('ftp://example.com/file'), false);
});
