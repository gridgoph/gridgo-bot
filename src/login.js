import { Clerk } from '@clerk/clerk-js';
import { ui } from '@clerk/ui';

const PUBLISHABLE_KEY = String(import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || '').trim();

const loadingEl = document.getElementById('auth-loading');
const deniedBannerEl = document.getElementById('denied-banner');
const signInEl = document.getElementById('clerk-sign-in');
const deniedEl = document.getElementById('access-denied');
const deniedEmailEl = document.getElementById('denied-email');
const deniedSignOutBtn = document.getElementById('denied-sign-out');
const errorEl = document.getElementById('auth-error');
const errorMsgEl = document.getElementById('auth-error-message');

let signInMounted = false;
let syncInFlight = null;

function showPanel(panel) {
  loadingEl.hidden = panel !== 'loading';
  signInEl.hidden = panel !== 'sign-in';
  deniedEl.hidden = panel !== 'denied';
  errorEl.hidden = panel !== 'error';
}

function showError(message) {
  errorMsgEl.textContent = message;
  showPanel('error');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForCookieSession(clerk) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const cookieRes = await fetch('/api/auth/me', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const cookiePayload = await cookieRes.json().catch(() => null);
    if (cookieRes.ok && cookiePayload?.ok === true) return true;
    await clerk.session?.getToken();
    await sleep(120);
  }
  return false;
}

async function verifySessionWithServer(clerk) {
  if (!clerk.user || !clerk.session) {
    return { status: 'signed_out' };
  }
  const token = await clerk.session.getToken();
  if (!token) {
    return { status: 'signed_out' };
  }
  const response = await fetch('/api/auth/me', {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (response.ok) {
    if (payload?.ok !== true) {
      return {
        status: 'error',
        message: 'Authentication service returned an unexpected response.',
      };
    }
    const cookieReady = await waitForCookieSession(clerk);
    if (!cookieReady) {
      return {
        status: 'error',
        message: 'Session cookie could not be established. Enable cookies and try again.',
      };
    }
    return { status: 'allowed', email: payload.email || '' };
  }
  if (response.status === 403) {
    const email =
      payload.email ||
      clerk.user.primaryEmailAddress?.emailAddress ||
      clerk.user.emailAddresses?.[0]?.emailAddress ||
      'unknown account';
    return { status: 'denied', email };
  }
  if (response.status === 401) {
    return { status: 'signed_out' };
  }
  return {
    status: 'error',
    message: payload.message || 'Unable to verify your Clerk session.',
  };
}

function mountSignIn(clerk) {
  if (signInMounted) return;
  signInMounted = true;
  clerk.mountSignIn(signInEl, {
    routing: 'hash',
    withSignUp: false,
    transferable: false,
    fallbackRedirectUrl: '/login',
    forceRedirectUrl: '/login',
    appearance: {
      elements: {
        rootBox: 'w-full',
        cardBox: 'w-full',
        card: 'w-full bg-[#101010] text-[#f4f4f4] border border-[#262626] shadow-none rounded-none',
        headerTitle: 'text-[#f4f4f4]',
        headerSubtitle: 'text-[#8a8a8a]',
        socialButtonsBlockButton: 'bg-[#070707] text-[#f4f4f4] border border-[#262626] rounded-none shadow-none',
        socialButtonsBlockButtonText: 'text-[#f4f4f4]',
        dividerLine: 'bg-[#262626]',
        dividerText: 'text-[#8a8a8a]',
        formFieldLabel: 'text-[#f4f4f4]',
        formFieldInput: 'bg-[#070707] text-[#f4f4f4] border border-[#262626] rounded-none shadow-none',
        formButtonPrimary: 'bg-[#FFDE58] text-black rounded-none shadow-none hover:bg-[#FFDE58]',
        footer: 'bg-transparent',
        footerActionText: 'text-[#8a8a8a]',
        footerActionLink: 'text-[#FFDE58]',
      },
    },
  });
}

function unmountSignIn(clerk) {
  if (!signInMounted) return;
  signInMounted = false;
  try {
    clerk.unmountSignIn(signInEl);
  } catch {
    /* already unmounted */
  }
}

async function syncAuthState(clerk) {
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    try {
      const verdict = await verifySessionWithServer(clerk);
      if (verdict.status === 'allowed') {
        unmountSignIn(clerk);
        window.location.replace('/');
        return;
      }
      if (verdict.status === 'denied') {
        unmountSignIn(clerk);
        deniedBannerEl.hidden = true;
        deniedEmailEl.textContent = verdict.email;
        showPanel('denied');
        return;
      }
      if (verdict.status === 'error') {
        unmountSignIn(clerk);
        showError(verdict.message);
        return;
      }
      const params = new URLSearchParams(window.location.search);
      deniedBannerEl.hidden = params.get('denied') !== '1';
      showPanel('sign-in');
      mountSignIn(clerk);
    } catch (error) {
      unmountSignIn(clerk);
      showError(error instanceof Error ? error.message : 'Unable to check sign-in state.');
    } finally {
      syncInFlight = null;
    }
  })();
  return syncInFlight;
}

async function init() {
  if (!PUBLISHABLE_KEY) {
    showError('VITE_CLERK_PUBLISHABLE_KEY is not configured.');
    return;
  }

  const clerk = new Clerk(PUBLISHABLE_KEY);
  try {
    await clerk.load({ ui, afterSignOutUrl: '/login' });
  } catch (error) {
    showError(error instanceof Error ? error.message : 'Failed to load Clerk.');
    return;
  }

  deniedSignOutBtn.addEventListener('click', async () => {
    deniedSignOutBtn.disabled = true;
    try {
      await clerk.signOut({ redirectUrl: '/login' });
    } finally {
      deniedSignOutBtn.disabled = false;
    }
    await syncAuthState(clerk);
  });

  await syncAuthState(clerk);

  clerk.addListener(() => {
    void syncAuthState(clerk);
  });
}

void init();
